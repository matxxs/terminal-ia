// A conversa aberta do Chat: as mensagens, a rolagem que acompanha a resposta e o campo da pergunta.
import { avisar } from '../componentes/avisos.ts';
import { botaoCopiar } from '../componentes/copiar.ts';
import { el, icone } from '../componentes/dom.ts';
import { criarTextoFormatado } from '../componentes/markdown-dom.ts';
import { botao } from '../componentes/pecas.ts';
import { NOME_IA, PROGRAMA_IA } from '../../shared/chat.ts';
import type { ConversaTela, EstadoChat, MensagemTela } from './chat-estado.ts';
import {
  ERRO_PADRAO, acaoDaTecla, acentoDepoisDaTecla, avisoDoEnvio, estaNoFim, seguirDepoisDeRolar, textoDaAtividade, textoDaParada, type MedidaRolagem,
} from './chat-logica.ts';

export interface PainelConversa {
  el: HTMLElement;
  pintar(): void;
  /** No campo da pergunta ou, se ele está desligado, em "Verificar de novo". false: nenhum dos dois está à vista. */
  focar(): boolean;
  destruir(): void;
}

const ICONE_PARAR = 'M7 7h10v10H7z';
const ICONE_REFAZER = 'M19 12a7 7 0 11-2.1-5M19 4v4h-4';
const ICONE_DESCER = 'M12 5v13M6.5 12.5L12 18l5.5-5.5';
const ICONE_ERRO = 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 8v4.6M12 15.8h.01';
/** Parar virou Enviar agora há pouco: o clique que ia parar não pode enviar o rascunho. */
const GUARDA_TROCA_MS = 500;

interface Item { el: HTMLLIElement; pintar(m: MensagemTela, ultima: boolean): void }

export function montarConversa(estado: EstadoChat, falar: (texto: string) => void): PainelConversa {
  const ganchosTexto = {
    aoAbrirLink: (url: string): void => {
      void window.api.chat.abrirLink(url).catch(() => ({ ok: false as const, erro: 'Não foi possível abrir o link.' }))
        .then((r) => { if (!r.ok) avisar(r.erro, 'erro'); });
    },
    aoCopiar: (): void => falar('Copiado.'),
  };

  // ---- Claude ausente ou antigo ----
  const verificar: HTMLButtonElement[] = [];
  let verificando = false;
  /** Depois de instalar ou atualizar o Claude Code, sem reabrir o app. */
  function criarVerificar(): HTMLButtonElement {
    const b = botao('btn ch-verificar', 'Verificar de novo');
    b.addEventListener('click', async () => {
      if (verificando) return;
      const pintarBotoes = (sim: boolean): void => {
        verificando = sim;
        for (const x of verificar) { x.textContent = sim ? 'Verificando…' : 'Verificar de novo'; x.setAttribute('aria-disabled', String(sim)); }
      };
      pintarBotoes(true);
      await estado.conferir();
      pintarBotoes(false);
      falar(estado.indisponivel() ?? 'O Chat já pode ser usado.');
    });
    verificar.push(b);
    return b;
  }
  // A IA escolhida sumiu e a outra está pronta: troca sem passar por Configurações.
  const trocar: HTMLButtonElement[] = [];
  let trocando = false;
  function criarTrocar(): HTMLButtonElement {
    const b = botao('btn ch-trocar', '');
    b.addEventListener('click', async () => {
      const outra = estado.alternativa();
      if (trocando || outra === null) return;
      trocando = true;
      const erro = await estado.escolher(outra);
      trocando = false;
      if (erro !== null) avisar(erro, 'erro');
      else { falar(`Agora responde: ${NOME_IA[outra]}.`); focarCampo(); }
    });
    trocar.push(b);
    return b;
  }
  /** Depois de trocar (a tela já foi repintada), a pergunta vai para a outra IA. */
  function focarCampo(): void {
    if (!campo.disabled && campo.isConnected) campo.focus();
  }

  // ---- Mensagens ----
  function itemDaPessoa(m: MensagemTela): Item {
    const li = el('li', 'ch-msg ch-pessoa');
    const balao = el('div', 'ch-balao', m.texto);
    balao.dir = 'auto';
    li.append(el('h2', 'ch-autor', 'Você'), balao);
    return { el: li, pintar() {} };
  }

  function itemDoClaude(): Item {
    const li = el('li', 'ch-msg ch-claude');
    const texto = criarTextoFormatado(ganchosTexto);
    let atual = '';
    const erro = el('div', 'ch-erro');
    const erroTexto = el('p');
    erro.append(icone(ICONE_ERRO), erroTexto);
    const naoSalva = el('p', 'ch-nota', 'Esta resposta não foi salva no histórico. Copie o que precisar antes de fechar o app.');
    // No pé da resposta, sempre da mesma altura: a atividade enquanto ela chega, as ações depois.
    const atividade = el('p', 'ch-atividade');
    const atividadeTexto = el('span', 'ch-atividade-texto');
    atividade.append(el('span', 'ch-ponto'), atividadeTexto);
    const interrompida = el('p', 'ch-interrompida');
    interrompida.append(icone(ICONE_PARAR), 'Resposta interrompida');
    // O Codex não entrega pedaços: parar perde a resposta, e isso fica dito.
    const perdida = el('p', 'ch-perdida');
    const copiar = botaoCopiar('resposta', () => atual, ganchosTexto.aoCopiar);
    const refazer = botao('copiar ch-refazer', 'Tentar de novo', ICONE_REFAZER);
    refazer.addEventListener('click', () => { campo.focus(); voltarAoFim(); estado.tentarDeNovo(); });
    const pe = el('div', 'ch-pe');
    pe.append(atividade, interrompida, copiar, refazer);
    const autor = el('h2', 'ch-autor', NOME_IA.claude);
    li.append(autor, texto.el, erro, naoSalva, perdida, pe);
    return {
      el: li,
      pintar(m, ultima) {
        const escrevendo = m.estado === 'escrevendo';
        if (autor.textContent !== NOME_IA[m.ia]) autor.textContent = NOME_IA[m.ia];
        li.dataset.ia = m.ia;
        const parada = m.estado === 'parada' ? textoDaParada(m.ia) : null;
        perdida.hidden = parada === null;
        perdida.textContent = parada ?? '';
        atual = m.texto;
        texto.atualizar(m.texto, escrevendo);
        li.classList.toggle('ch-ultima', ultima);
        if (escrevendo) li.setAttribute('aria-busy', 'true'); else li.removeAttribute('aria-busy');
        erro.hidden = m.estado !== 'erro';
        erroTexto.textContent = m.estado === 'erro' ? m.erro ?? ERRO_PADRAO : '';
        naoSalva.hidden = m.salva;
        const fazendo = !escrevendo ? null : m.atividade ?? (m.texto === '' ? { tipo: 'pensando' as const } : null);
        atividade.hidden = fazendo === null;
        if (fazendo) atividadeTexto.textContent = textoDaAtividade(fazendo, m.ia);
        interrompida.hidden = m.estado !== 'parada';
        copiar.hidden = escrevendo || m.texto.trim() === '';
        refazer.hidden = !ultima || (m.estado !== 'erro' && m.estado !== 'parada') || estado.indisponivel() !== null;
      },
    };
  }

  const convite = el('div', 'ch-convite');
  const conviteTitulo = el('h2');
  const conviteTexto = el('p');
  const conviteAcoes = el('div', 'ch-convite-acoes');
  conviteAcoes.append(criarVerificar(), criarTrocar());
  convite.append(conviteTitulo, conviteTexto, conviteAcoes);
  const mensagens = el('ol', 'ch-mensagens');
  const falha = el('div', 'ch-falha');
  const falhaTexto = el('p');
  const reabrir = botao('btn', 'Tentar de novo');
  reabrir.addEventListener('click', () => { const { id } = estado.aberta(); campo.focus(); if (id !== null) estado.abrir(id); });
  falha.append(falhaTexto, reabrir);
  const coluna = el('div', 'ch-coluna');
  coluna.append(convite, mensagens, falha);
  const rolagem = el('div', 'ch-rolagem');
  rolagem.tabIndex = 0; // rolar pelo teclado
  rolagem.setAttribute('role', 'region');
  rolagem.setAttribute('aria-label', 'Mensagens');
  rolagem.append(coluna);

  // ---- Campo ----
  const rotulo = el('label', 'so-leitor', `Pergunta para o ${NOME_IA.claude}`);
  rotulo.htmlFor = 'ch-campo';
  const campo = el('textarea', 'ch-campo');
  campo.id = 'ch-campo';
  campo.rows = 1;
  const dica = el('span', 'so-leitor', 'Enter envia. Shift+Enter pula linha.');
  dica.id = 'ch-dica';
  const aviso = el('p', 'ch-aviso');
  aviso.id = 'ch-aviso';
  aviso.setAttribute('role', 'status');
  const verificarNoRodape = criarVerificar();
  const trocarNoRodape = criarTrocar();
  const linhaDoAviso = el('div', 'ch-linha-aviso');
  linhaDoAviso.append(aviso, verificarNoRodape, trocarNoRodape);
  // Quem vai responder, ao lado do campo: a escolha de Configurações vale para a próxima pergunta.
  const responde = el('span', 'ch-responde');
  responde.id = 'ch-responde';
  campo.setAttribute('aria-describedby', `${aviso.id} ${responde.id} ${dica.id}`);
  const btnEnviar = botao('btn btn-primario ch-enviar', 'Enviar');
  const btnParar = botao('btn ch-parar', '', ICONE_PARAR);
  const pararTexto = el('span', undefined, 'Parar');
  btnParar.append(pararTexto);
  btnParar.hidden = true;
  const caixa = el('div', 'ch-caixa');
  caixa.append(rotulo, campo, responde, btnEnviar, btnParar);
  const btnFim = botao('btn ch-fim', 'Ir para o fim', ICONE_DESCER);
  btnFim.hidden = true;
  const colunaCampo = el('div', 'ch-coluna');
  colunaCampo.append(linhaDoAviso, caixa, dica);
  const rodape = el('div', 'ch-rodape');
  rodape.append(colunaCampo);
  const raiz = el('div', 'ch-painel');
  const lugarDoFim = el('div', 'ch-fim-lugar'); // por cima das mensagens, sem tomar altura delas
  lugarDoFim.append(btnFim);
  raiz.append(rolagem, lugarDoFim, rodape);

  let vista: ConversaTela | null = null;
  const itens = new Map<string, Item>();
  let posicionar = false; // conversa recém-aberta: a rolagem ainda vai para o lugar dela
  let seguindo = true;
  let rolagemAntes = 0;
  let tentou = false;
  let acento = false;
  let segurarLinha = false;
  let trocouEm = -Infinity;

  // ---- Rolagem ----
  const medir = (): MedidaRolagem => ({ rolagem: rolagem.scrollTop, altura: rolagem.clientHeight, total: rolagem.scrollHeight });
  function rolarPara(y: number): void {
    rolagem.scrollTop = y;
    rolagemAntes = rolagem.scrollTop;
  }
  function selecionando(): boolean {
    const s = document.getSelection();
    return s !== null && !s.isCollapsed && s.getRangeAt(0).intersectsNode(mensagens);
  }
  /** Passa a acompanhar o texto, mesmo com um trecho selecionado: foi a pessoa que pediu. */
  function voltarAoFim(): void {
    if (selecionando()) document.getSelection()!.removeAllRanges();
    seguindo = true;
  }
  function acompanhar(): void {
    const segura = seguindo && selecionando(); // quem seleciona vai copiar: o trecho não sai do lugar
    if (segura && !estaNoFim(medir())) {
      seguindo = false;
      if (vista) estado.guardarRolagem(vista, rolagem.scrollTop);
    }
    if (seguindo && !segura) rolarPara(rolagem.scrollHeight); else rolagemAntes = rolagem.scrollTop; // o texto pode ter encurtado
    btnFim.hidden = seguindo || estaNoFim(medir());
  }
  function aoRolar(): void {
    const m = medir();
    seguindo = seguirDepoisDeRolar(seguindo, rolagemAntes, m);
    rolagemAntes = m.rolagem;
    btnFim.hidden = seguindo || estaNoFim(m);
    if (vista && !posicionar) estado.guardarRolagem(vista, seguindo ? null : m.rolagem);
  }
  rolagem.addEventListener('scroll', aoRolar, { passive: true });
  btnFim.addEventListener('click', () => {
    voltarAoFim();
    if (vista) estado.guardarRolagem(vista, null);
    campo.focus();
    acompanhar();
  });
  // A janela, o campo ou o texto mudou de tamanho: quem estava no fim continua no fim.
  const observador = new ResizeObserver(acompanhar);
  observador.observe(rolagem);
  observador.observe(coluna);

  // ---- Enviar ----
  function enviar(): void {
    const s = estado.situacao();
    if (s === 'pode') { voltarAoFim(); tentou = false; estado.enviar(); } else if (s === 'respondendo') { tentou = true; pintarCampo(); }
    campo.focus();
  }
  btnEnviar.addEventListener('click', (e) => {
    if (e.detail > 1 || (e.detail === 1 && performance.now() - trocouEm < GUARDA_TROCA_MS)) { campo.focus(); return; }
    enviar();
  });
  // O segundo clique de um clique duplo em Enviar cai em Parar, que ficou no lugar dele.
  btnParar.addEventListener('click', (e) => { if (e.detail <= 1) estado.parar(); campo.focus(); });
  campo.addEventListener('keydown', (e) => {
    const acao = acaoDaTecla(e, acento);
    if (!e.isComposing) acento = acentoDepoisDaTecla(acento, e.key);
    segurarLinha = acao === 'acento';
    if (acao === 'navegador' || acao === 'acento') return;
    e.preventDefault();
    if (acao === 'enviar') enviar();
  });
  campo.addEventListener('keyup', () => { segurarLinha = false; });
  campo.addEventListener('blur', () => { acento = false; });
  campo.addEventListener('beforeinput', (e) => {
    if (segurarLinha && (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph')) e.preventDefault();
  });
  campo.addEventListener('input', () => estado.rascunhar(campo.value));
  caixa.addEventListener('mousedown', (e) => { if (e.target === caixa) { e.preventDefault(); campo.focus(); } });

  function pintarCampo(): void {
    const c = estado.aberta();
    const ocupada = estado.ocupada();
    const situacao = estado.situacao();
    const motivo = estado.indisponivel();
    if (campo.value !== c.rascunho) campo.value = c.rascunho;
    campo.disabled = motivo !== null;
    campo.placeholder = motivo === null ? 'Escreva sua pergunta…' : '';
    const nome = NOME_IA[estado.responde()];
    if (responde.textContent !== `Responde: ${nome}`) { responde.textContent = `Responde: ${nome}`; rotulo.textContent = `Pergunta para o ${nome}`; }
    for (const b of verificar) b.hidden = motivo === null;
    const outra = estado.alternativa();
    for (const b of trocar) { b.hidden = outra === null; b.textContent = outra === null ? '' : `Usar o ${PROGRAMA_IA[outra]}`; }
    const vazia = c.mensagens?.length === 0;
    if (vazia) { verificarNoRodape.hidden = true; trocarNoRodape.hidden = true; }
    conviteAcoes.hidden = motivo === null;
    campo.toggleAttribute('data-foco-inicial', motivo === null);
    for (const b of verificar) b.toggleAttribute('data-foco-inicial', motivo !== null && (b === verificarNoRodape) !== vazia);
    if (!ocupada) tentou = false;
    if (btnEnviar.hidden && !ocupada) trocouEm = performance.now();
    btnEnviar.hidden = ocupada;
    btnParar.hidden = !ocupada;
    btnEnviar.setAttribute('aria-disabled', String(situacao !== 'pode'));
    btnParar.setAttribute('aria-disabled', String(c.parando));
    pararTexto.textContent = c.parando ? 'Parando…' : 'Parar';
    // Na conversa vazia, o motivo toma o lugar do convite (ver pintarMensagens).
    const texto = motivo !== null ? (vazia ? '' : motivo) : c.erro ?? avisoDoEnvio(situacao, c.rascunho, tentou) ?? '';
    if (aviso.textContent !== texto) aviso.textContent = texto;
    aviso.classList.toggle('ch-aviso-erro', c.erro !== null || situacao === 'longa');
    if (situacao === 'longa') campo.setAttribute('aria-invalid', 'true'); else campo.removeAttribute('aria-invalid');
  }

  function pintarMensagens(c: ConversaTela): void {
    if (c !== vista) {
      vista = c;
      itens.clear();
      mensagens.replaceChildren();
      posicionar = true;
      tentou = false;
      trocouEm = -Infinity;
    }
    const lista = c.mensagens ?? [];
    const chaves = new Set(lista.map((m) => m.chave));
    for (const [chave, i] of itens) if (!chaves.has(chave)) { i.el.remove(); itens.delete(chave); }
    lista.forEach((m, k) => {
      let i = itens.get(m.chave);
      if (!i) { i = m.papel === 'pessoa' ? itemDaPessoa(m) : itemDoClaude(); itens.set(m.chave, i); }
      i.pintar(m, k === lista.length - 1);
      if (mensagens.children[k] !== i.el) mensagens.insertBefore(i.el, mensagens.children[k] ?? null);
    });
    mensagens.hidden = lista.length === 0;
    convite.hidden = c.mensagens === null || lista.length > 0;
    const motivo = estado.indisponivel();
    conviteTitulo.textContent = motivo === null ? 'O que você quer saber?' : 'O Chat não pode ser usado agora';
    conviteTexto.textContent = motivo ?? `O ${NOME_IA[estado.responde()]} responde e pesquisa na internet, mas não vê os seus arquivos.`;
    falha.hidden = c.erroAoAbrir === null;
    falhaTexto.textContent = c.erroAoAbrir ?? '';
    if (posicionar && c.mensagens !== null) {
      posicionar = false;
      seguindo = c.rolagem === null;
      rolarPara(c.rolagem ?? rolagem.scrollHeight);
    }
  }

  return {
    el: raiz,
    pintar() {
      if (vista === estado.aberta() && Math.abs(rolagem.scrollTop - rolagemAntes) > 0.5) aoRolar(); // a pessoa rolou, e o evento ainda não veio
      pintarCampo(); // antes das mensagens: a altura do campo muda a da rolagem
      pintarMensagens(estado.aberta());
      acompanhar();
    },
    focar() {
      if (campo.disabled) {
        const b = verificar.find((x) => x.checkVisibility());
        b?.focus();
        return b !== undefined;
      }
      campo.focus();
      campo.setSelectionRange(campo.value.length, campo.value.length);
      return true;
    },
    destruir() { observador.disconnect(); },
  };
}
