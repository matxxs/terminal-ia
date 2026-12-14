// Tela do Chat: dúvidas rápidas ao Claude, sem abrir um projeto. O histórico fica à esquerda e a conversa à direita; na
// janela estreita, o histórico abre por cima dela. O estado (chat-estado.ts) vive fora da tela, e voltar mostra a mesma
// conversa, com o rascunho e, se for o caso, a resposta que continuou chegando.
import { comTecla } from '../../shared/atalhos.ts';
import { MAX_TITULO_CONVERSA } from '../../shared/chat.ts';
import type { ConversaChat } from '../../shared/chat.ts';
import { atalhos } from '../atalhos-registro.ts';
import { avisar } from '../componentes/avisos.ts';
import { confirmar } from '../componentes/confirmar.ts';
import { el, trocarConteudo } from '../componentes/dom.ts';
import { analisar, textoPlano } from '../componentes/markdown.ts';
import { abrirModal, modalAberto } from '../componentes/modal.ts';
import { botao, ICONES, rotular } from '../componentes/pecas.ts';
import { montarConversa } from './chat-conversa.ts';
import { criarEstadoChat, type EstadoChat } from './chat-estado.ts';
import { montarHistorico } from './chat-historico.ts';
import { anuncioDoFim, validarTitulo } from './chat-logica.ts';
import { NOME_IA, iaDaMensagem } from '../../shared/chat.ts';

let estadoDaJanela: EstadoChat | null = null;
const estadoGlobal = (): EstadoChat => (estadoDaJanela ??= criarEstadoChat(window.api.chat, (t) => avisar(t, 'erro'), window.api.chatIa));

let comecarNaTela: (() => void) | null = null; // só com a tela aberta
/** Conversa nova com o cursor no campo, de qualquer tela. A anterior fica como estava, com o rascunho. */
export function novaConversa(abrirTela: () => void): void {
  if (comecarNaTela) { comecarNaTela(); return; }
  estadoGlobal().nova();
  abrirTela();
}

const ICONE_CONVERSAS = 'M4 6h16M4 12h16M4 18h10';
/** Abaixo disso, o histórico ao lado deixaria a conversa apertada. */
const LARGURA_LADO_A_LADO = 860;
/** Entre um desenho e outro da resposta que chega. Se desenhar demora, o intervalo cresce junto: a tela continua livre. */
const INTERVALO_MS = 32;
const FALA_MS = 10_000;

async function renomearConversa(estado: EstadoChat, c: ConversaChat): Promise<void> {
  const corpo = el('div', 'rn');
  const rotulo = el('label', undefined, 'Nome da conversa');
  rotulo.htmlFor = 'rn-nome';
  const campo = el('input');
  campo.type = 'text';
  campo.id = 'rn-nome';
  campo.maxLength = MAX_TITULO_CONVERSA;
  campo.value = c.titulo;
  campo.autocomplete = 'off';
  campo.spellcheck = false;
  corpo.append(rotulo, campo);
  const fechou = abrirModal({
    titulo: 'Renomear conversa', corpo,
    acoes: [
      { rotulo: 'Cancelar', aoClicar: () => {} },
      {
        rotulo: 'Salvar', primaria: true,
        aoClicar: async () => {
          const v = validarTitulo(campo.value);
          if (!v.ok) throw new Error(v.erro);
          const erro = v.titulo === c.titulo ? null : await estado.renomear(c.id, v.titulo);
          if (erro) throw new Error(erro);
        },
      },
    ],
  });
  campo.select(); // o modal já focou o campo: digitar troca o nome inteiro
  const salvar = document.querySelector<HTMLButtonElement>('#modal-acoes .btn-primario');
  campo.addEventListener('input', () => { if (salvar) salvar.disabled = !validarTitulo(campo.value).ok; });
  campo.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    if (!e.repeat) salvar?.click();
  });
  await fechou;
}

export function montarChat(raiz: HTMLElement): () => void {
  const estado = estadoGlobal();
  let estreita = false;
  let listaAberta = false; // só na janela estreita

  const secao = el('section', 'ch');
  secao.setAttribute('aria-labelledby', 'ch-titulo');
  const h1 = el('h1', 'so-leitor', 'Chat');
  h1.id = 'ch-titulo';

  const fala = el('p', 'so-leitor');
  fala.setAttribute('role', 'status');
  let timerFala: ReturnType<typeof setTimeout> | undefined;
  const falar = (texto: string): void => {
    fala.textContent = texto;
    clearTimeout(timerFala);
    timerFala = setTimeout(() => { fala.textContent = ''; }, FALA_MS); // quem navega pela tela não encontra a resposta repetida
  };

  const conversa = montarConversa(estado, falar);
  const focarConversa = (): void => { if (!conversa.focar()) (estreita ? btnLista : raiz).focus(); };
  const comecarNova = (): void => { estado.nova(); mostrarLista(false); focarConversa(); };
  const historico = montarHistorico({
    aoNova: comecarNova,
    aoAbrir: (id) => { estado.abrir(id); mostrarLista(false); focarConversa(); },
    aoBuscar: estado.buscar,
    aoCarregar: () => { const { busca } = estado.historico(); if (busca) estado.buscar(busca); else estado.carregar(); },
    aoRenomear: (c) => { void renomearConversa(estado, c); },
    aoApagar: (c) => { void apagar(c); },
  });

  // Barra da janela estreita: abre a lista, diz qual é a conversa e começa outra.
  const btnLista = botao('btn ch-abrir-lista', 'Conversas', ICONE_CONVERSAS);
  btnLista.setAttribute('aria-controls', historico.el.id);
  btnLista.addEventListener('click', () => { mostrarLista(!listaAberta); if (listaAberta) historico.focar(); });
  const nome = el('p', 'ch-barra-nome');
  nome.dir = 'auto';
  const btnNova = botao('btn-icone', '', ICONES.mais);
  rotular(btnNova, 'Nova conversa');
  btnNova.addEventListener('click', comecarNova);
  const barra = el('div', 'ch-barra');
  barra.append(btnLista, nome, btnNova);
  const pintarDicas = (): void => { for (const b of [historico.nova, btnNova]) b.title = comTecla('Nova conversa', atalhos.mapa()['app.novaConversa']); };
  pintarDicas();
  const pararDicas = atalhos.aoMudar(pintarDicas);

  const veu = el('div', 'ch-veu');
  veu.addEventListener('mousedown', (e) => { e.preventDefault(); mostrarLista(false); focarConversa(); });
  const corpo = el('div', 'ch-corpo');
  corpo.append(historico.el, veu, conversa.el);
  secao.append(h1, barra, corpo, fala);

  function mostrarLista(abrir: boolean): void {
    listaAberta = abrir && estreita;
    historico.el.hidden = estreita && !listaAberta;
    veu.hidden = !listaAberta;
    conversa.el.inert = listaAberta;
    btnLista.setAttribute('aria-expanded', String(listaAberta));
  }
  let medida = false;
  function ajustarLargura(): void {
    const agora = raiz.clientWidth < LARGURA_LADO_A_LADO;
    if (medida && agora === estreita) return;
    medida = true;
    const foco = document.activeElement;
    const focoSome = historico.el.contains(foco) || barra.contains(foco);
    estreita = agora;
    barra.hidden = !estreita;
    secao.classList.toggle('ch-estreita', estreita);
    mostrarLista(false);
    if (focoSome) focarConversa();
  }
  secao.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !listaAberta || e.defaultPrevented || modalAberto() || secao.querySelector(':popover-open')) return;
    e.preventDefault();
    mostrarLista(false);
    btnLista.focus();
  });

  async function apagar(c: ConversaChat): Promise<void> {
    const sim = await confirmar({ titulo: 'Apagar conversa?', texto: `“${c.titulo}” e todas as mensagens dela serão apagadas. Não dá para desfazer.`, sim: 'Apagar' });
    if (!sim) return;
    const erro = await estado.apagar(c.id);
    if (erro) avisar(erro, 'erro');
  }

  // ---- Desenho ----
  let respondia: unknown = null; // a conversa que já foi dita como respondendo
  let timer: ReturnType<typeof setTimeout> | undefined;
  let livreEm = 0;
  function pintar(): void {
    clearTimeout(timer);
    timer = undefined;
    const inicio = performance.now();
    const foco = document.activeElement;
    const tinhaFoco = foco !== null && secao.contains(foco);
    const aberta = estado.aberta();
    historico.pintar(estado.historico(), aberta.id);
    conversa.pintar();
    const titulo = estado.titulo();
    if (nome.textContent !== titulo) { nome.textContent = titulo; h1.textContent = `Chat: ${titulo}`; }
    const ocupada = estado.ocupada();
    if (ocupada && respondia !== aberta) falar(`${NOME_IA[aberta.mensagens?.at(-1)?.ia ?? estado.responde()]} está respondendo.`);
    respondia = ocupada ? aberta : null;
    // O que tinha o foco saiu da tela (Parar, um link da resposta refeita): ele volta para o campo.
    const agora = document.activeElement;
    if (tinhaFoco && (agora === null || agora === document.body || !agora.checkVisibility() || agora.matches(':disabled'))) focarConversa();
    const fim = performance.now();
    livreEm = fim + Math.max(INTERVALO_MS, 4 * (fim - inicio));
  }
  const parar = estado.ouvir({
    aoMudar(oQue) {
      if (oQue === 'tudo') pintar(); else timer ??= setTimeout(pintar, Math.max(0, livreEm - performance.now()));
    },
    aoTerminar(m, naTela) {
      if (naTela) { falar(anuncioDoFim(m, textoPlano(analisar(m.texto, false)))); return; }
      const titulo = estado.historico().conversas.find((c) => c.id === m.conversaId)?.titulo;
      if (titulo !== undefined && m.estado !== 'parada') falar(m.estado === 'erro' ? `Não foi possível responder em “${titulo}”.` : `${NOME_IA[iaDaMensagem(m)]} respondeu em “${titulo}”.`);
    },
  });
  // De volta ao app: a IA do Chat pode ter sido instalada, e "Hoje" pode ter virado "Ontem".
  const aoVoltar = (): void => { if (estado.indisponivel() !== null) void estado.conferir(); pintar(); };
  window.addEventListener('focus', aoVoltar);

  trocarConteudo(raiz, secao);
  ajustarLargura();
  const observador = new ResizeObserver(ajustarLargura);
  observador.observe(raiz);
  estado.buscar(''); // a busca começa vazia, como o campo
  pintar();
  void estado.conferir();
  estado.carregar();
  comecarNaTela = comecarNova;

  return () => {
    comecarNaTela = null;
    parar();
    pararDicas();
    clearTimeout(timer);
    clearTimeout(timerFala);
    window.removeEventListener('focus', aoVoltar);
    observador.disconnect();
    historico.destruir();
    conversa.destruir();
  };
}
