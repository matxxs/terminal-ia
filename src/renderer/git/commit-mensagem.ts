// O campo da mensagem do commit, com a sugestão da IA dentro dele: o ícone que pede, o mesmo botão para parar, e a frase que diz o que
// está acontecendo. A sugestão entra como uma edição normal, e o Ctrl+Z traz o texto de antes.
import { el, icone } from '../componentes/dom.ts';
import { botao } from '../componentes/pecas.ts';
import type { AcoesPainelCommit } from './painel-commit.ts';

// Faísca de IA (uma grande e uma pequena); o Parar é um quadrado: o estado muda no desenho, não só na cor.
const ICONE_SUGERIR = 'M10 4l1.9 5.1L17 11l-5.1 1.9L10 18l-1.9-5.1L3 11l5.1-1.9zM18 3v4M16 5h4M18 16v4M16 18h4';
const TEXTO_SUGERIR = 'Sugerir a mensagem com a IA';
const TEXTO_PARAR = 'Parar a sugestão';
const ICONE_PARAR = 'M7 7h10v10H7z';

export interface CampoMensagem {
  el: HTMLElement;
  texto(): string;
  focar(): void;
  /** O commit foi feito com a mensagem: o campo recomeça. */
  limpar(): void;
}

export function montarCampoMensagem(o: Pick<AcoesPainelCommit, 'sugerir' | 'cancelarSugestao'> & {
  prefixo: string;
  /** O que vai no commit, para a IA olhar; null: nada (quem monta já disse o porquê). */
  caminhos(): string[] | null;
  aoEscrever(): void;
}): CampoMensagem {
  let sugerindo = false;
  const campo = el('div', 'gc-campo');
  const mensagem = el('textarea', 'gc-mensagem');
  mensagem.rows = 3;
  mensagem.setAttribute('aria-label', 'Mensagem do commit');
  mensagem.placeholder = 'Mensagem do commit';
  mensagem.spellcheck = true;
  const rodapeCampo = el('div', 'gc-campo-pe');
  // Região viva: "A IA está escrevendo…" à vista; a sugestão que chegou é anunciada só para o leitor de tela (so-leitor).
  const sugerida = el('p', 'gc-sugerida');
  sugerida.setAttribute('role', 'status');
  sugerida.id = `${o.prefixo}-sugerida`;
  // Só o ícone: o nome acessível é o texto inteiro (aria-label) e a dica, no mouse e no foco, é o mesmo texto (data-dica, no CSS).
  const btnSugerir = botao('gc-sugerir', '', ICONE_SUGERIR);
  btnSugerir.setAttribute('aria-label', TEXTO_SUGERIR);
  btnSugerir.dataset.dica = TEXTO_SUGERIR;
  // Esc fecha a dica sem mexer no foco (WCAG 1.4.13); ela volta quando o mouse sai ou o foco vem de novo.
  btnSugerir.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !btnSugerir.dataset.oculta) { btnSugerir.dataset.oculta = '1'; e.stopPropagation(); } });
  for (const ev of ['mouseleave', 'blur'] as const) btnSugerir.addEventListener(ev, () => { delete btnSugerir.dataset.oculta; });
  rodapeCampo.append(sugerida, btnSugerir);
  campo.append(mensagem, rodapeCampo);

  // O ícone de sugerir só aparece com o campo vazio (ou enquanto a IA escreve: parar é o único jeito de cancelar). Escondido não
  // sai do lugar (visibility), e fica fora do Tab e da árvore de acessibilidade (inert).
  function atualizarSugerir(): void {
    const esconder = !sugerindo && mensagem.value.trim() !== '';
    if (esconder && document.activeElement === btnSugerir) mensagem.focus(); // o foco nunca fica num botão escondido
    btnSugerir.inert = esconder;
  }
  mensagem.addEventListener('input', () => {
    atualizarSugerir();
    if (!sugerindo) sugerida.textContent = ''; // "A IA está escrevendo…" fica enquanto a IA escreve (o botão de parar a descreve)
    o.aoEscrever();
  });
  // A sugestão entra no lugar do que estava como uma edição normal: a pilha de desfazer do campo (Ctrl+Z) guarda o texto anterior.
  function usarSugestao(texto: string, ia: string): void {
    mensagem.focus();
    // Com o painel escondido o foco não vem ao campo, e o execCommand escreveria no elemento que o tem (filtro, editor, terminal).
    if (document.activeElement === mensagem) {
      mensagem.select();
      if (!document.execCommand('insertText', false, texto)) mensagem.value = texto;
    } else mensagem.value = texto;
    mensagem.setSelectionRange(mensagem.value.length, mensagem.value.length);
    atualizarSugerir();
    sugerida.classList.add('so-leitor');
    sugerida.textContent = `Mensagem sugerida pelo ${ia}. Revise antes do commit.`;
  }
  function mostrarSugerindo(sim: boolean): void {
    sugerindo = sim;
    btnSugerir.classList.toggle('gc-parar', sim);
    btnSugerir.replaceChildren(icone(sim ? ICONE_PARAR : ICONE_SUGERIR));
    const nome = sim ? TEXTO_PARAR : TEXTO_SUGERIR;
    btnSugerir.setAttribute('aria-label', nome);
    btnSugerir.dataset.dica = nome;
    if (sim) btnSugerir.setAttribute('aria-describedby', sugerida.id); else btnSugerir.removeAttribute('aria-describedby');
    atualizarSugerir();
  }
  btnSugerir.addEventListener('click', async () => {
    if (sugerindo) { o.cancelarSugestao(); return; }
    const caminhos = o.caminhos();
    if (!caminhos) return;
    mostrarSugerindo(true);
    sugerida.classList.remove('so-leitor');
    sugerida.textContent = 'A IA está escrevendo a mensagem…';
    const r = await o.sugerir(caminhos).finally(() => { mostrarSugerindo(false); });
    sugerida.textContent = '';
    if (!r) return;
    usarSugestao(r.mensagem, r.ia);
  });

  return {
    el: campo,
    texto: () => mensagem.value,
    focar() { mensagem.focus(); },
    limpar() {
      mensagem.value = '';
      sugerida.textContent = '';
      atualizarSugerir();
    },
  };
}
