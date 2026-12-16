// A conversa aberta do Chat: a lista de mensagens, a rolagem que acompanha a resposta e o que o campo da pergunta mostra. Cada mensagem
// é de chat-mensagem.ts, as peças e o teclado do campo de chat-campo.ts, e os botões de quando a IA falta de chat-saidas.ts.
import { el } from '../componentes/dom.ts';
import { botao } from '../componentes/pecas.ts';
import { NOME_IA } from '../../shared/chat.ts';
import type { IaChat } from '../../shared/chat.ts';
import { criarCampo, ouvirTeclas } from './chat-campo.ts';
import type { ConversaTela, EstadoChat, MensagemTela } from './chat-estado.ts';
import { avisoDoEnvio, estaNoFim, seguirDepoisDeRolar, type MedidaRolagem } from './chat-logica.ts';
import { itemDaIa, itemDaPessoa, type GanchosMensagem, type ItemMensagem } from './chat-mensagem.ts';
import { criarSaidas } from './chat-saidas.ts';

export interface PainelConversa {
  el: HTMLElement;
  pintar(): void;
  /** No campo da pergunta ou, se ele está desligado, em "Verificar de novo". false: nenhum dos dois está à vista. */
  focar(): boolean;
  destruir(): void;
}


const ICONE_DESCER = 'M12 5v13M6.5 12.5L12 18l5.5-5.5';
/** Parar virou Enviar agora há pouco: o clique que ia parar não pode enviar o rascunho. */
const GUARDA_TROCA_MS = 500;

/** No lugar das mensagens, na conversa vazia: o convite a perguntar ou, sem a IA, o motivo e os botões para resolver. */
function criarConvite(saidas: HTMLElement): { el: HTMLElement; pintar(motivo: string | null, ia: IaChat): void } {
  const convite = el('div', 'ch-convite');
  const titulo = el('h2');
  const texto = el('p');
  convite.append(titulo, texto, saidas);
  return {
    el: convite,
    pintar(motivo, ia) {
      titulo.textContent = motivo === null ? 'O que você quer saber?' : 'O Chat não pode ser usado agora';
      texto.textContent = motivo ?? `O ${NOME_IA[ia]} responde e pesquisa na internet, mas não vê os seus arquivos.`;
    },
  };
}

export function montarConversa(estado: EstadoChat, falar: (texto: string) => void): PainelConversa {
  /** Depois de trocar (a tela já foi repintada), a pergunta vai para a outra IA. */
  function focarCampo(): void {
    if (!campo.disabled && campo.isConnected) campo.focus();
  }

  // ---- Mensagens ----
  const ganchosMensagem: GanchosMensagem = {
    aoCopiar: () => falar('Copiado.'),
    aoRefazer: () => { campo.focus(); voltarAoFim(); estado.tentarDeNovo(); },
    podeRefazer: () => estado.indisponivel() === null,
  };
  const saidas = criarSaidas(estado, falar, focarCampo);
  const convite = criarConvite(saidas.doConvite);
  const mensagens = el('ol', 'ch-mensagens');
  const falha = el('div', 'ch-falha');
  const falhaTexto = el('p');
  const reabrir = botao('btn', 'Tentar de novo');
  reabrir.addEventListener('click', () => { const { id } = estado.aberta(); campo.focus(); if (id !== null) estado.abrir(id); });
  falha.append(falhaTexto, reabrir);
  const coluna = el('div', 'ch-coluna');
  coluna.append(convite.el, mensagens, falha);
  const rolagem = el('div', 'ch-rolagem');
  rolagem.tabIndex = 0; // rolar pelo teclado
  rolagem.setAttribute('role', 'region');
  rolagem.setAttribute('aria-label', 'Mensagens');
  rolagem.append(coluna);

  // ---- Campo ----
  const { rodape, rotulo, campo, aviso, responde, caixa, btnEnviar, btnParar, pararTexto } = criarCampo(saidas.doRodape);
  const btnFim = botao('btn ch-fim', 'Ir para o fim', ICONE_DESCER);
  btnFim.hidden = true;
  const raiz = el('div', 'ch-painel');
  const lugarDoFim = el('div', 'ch-fim-lugar'); // por cima das mensagens, sem tomar altura delas
  lugarDoFim.append(btnFim);
  raiz.append(rolagem, lugarDoFim, rodape);

  let vista: ConversaTela | null = null;
  const itens = new Map<string, ItemMensagem>();
  let posicionar = false; // conversa recém-aberta: a rolagem ainda vai para o lugar dela
  let seguindo = true;
  let rolagemAntes = 0;
  let tentou = false;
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
  ouvirTeclas(campo, enviar);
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
    const vazia = c.mensagens?.length === 0;
    saidas.pintar(campo, vazia);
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

  /** Os itens que continuam nunca são recriados: só entra, sai ou muda de lugar o que precisa. */
  function pintarLista(lista: readonly MensagemTela[]): void {
    const chaves = new Set(lista.map((m) => m.chave));
    for (const [chave, i] of itens) if (!chaves.has(chave)) { i.el.remove(); itens.delete(chave); }
    lista.forEach((m, k) => {
      let i = itens.get(m.chave);
      if (!i) { i = m.papel === 'pessoa' ? itemDaPessoa(m) : itemDaIa(ganchosMensagem); itens.set(m.chave, i); }
      i.pintar(m, k === lista.length - 1);
      if (mensagens.children[k] !== i.el) mensagens.insertBefore(i.el, mensagens.children[k] ?? null);
    });
    mensagens.hidden = lista.length === 0;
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
    pintarLista(lista);
    convite.el.hidden = c.mensagens === null || lista.length > 0;
    convite.pintar(estado.indisponivel(), estado.responde());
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
      if (campo.disabled) return saidas.focar();
      campo.focus();
      campo.setSelectionRange(campo.value.length, campo.value.length);
      return true;
    },
    destruir() { observador.disconnect(); },
  };
}
