import { SELETOR_FOCAVEL, destinoDoTab } from '../a11y.ts';
import { executarAcao } from './acao.ts';
import { avisar } from './avisos.ts';

let gatilho: HTMLElement | null = null;
let gatilhoFoco: string | null = null;
let instalado = false;
let fechar: (() => void) | null = null;

function fundo(): HTMLElement { return document.getElementById('modal-fundo')!; }
export function modalAberto(): boolean { return !fundo().hidden; }
/** Para a janela que fecha sozinha quando algo dá certo. Quem chama confere antes que a dela é a que está aberta. */
export function fecharModal(): void { fechar?.(); }

function aoTeclar(e: KeyboardEvent): void {
  if (!modalAberto()) return;
  // Um campo dentro da janela que já tratou o Esc (fechou só ele) não fecha a janela junto.
  if (e.key === 'Escape') { if (!e.defaultPrevented) { e.preventDefault(); fechar?.(); } return; }
  if (e.key !== 'Tab') return;
  const modal = document.getElementById('modal')!;
  const focaveis = [...modal.querySelectorAll<HTMLElement>(SELETOR_FOCAVEL)];
  e.preventDefault();
  if (focaveis.length === 0) return;
  focaveis[destinoDoTab(focaveis, document.activeElement, e.shiftKey)]!.focus();
}

/** Ao fechar, o foco volta a quem abriu o modal ou, se a tela o redesenhou, ao equivalente novo (mesmo data-foco). */
function devolverFoco(): void {
  let alvo: HTMLElement | null = gatilho;
  if ((!alvo || !alvo.isConnected) && gatilhoFoco !== null) {
    alvo = document.querySelector<HTMLElement>(`[data-foco="${CSS.escape(gatilhoFoco)}"]`);
  }
  alvo?.focus();
  // Quem abriu sumiu ou não pode mais receber o foco (terminal já fechado, item de um menu que fechou).
  if (alvo === null || alvo === document.body || document.activeElement !== alvo) document.getElementById('principal')?.focus();
}

/** `fica`: o clique não fecha a janela, que mostra o erro nela mesma e fecha com fecharModal. */
interface Acao { rotulo: string; primaria?: boolean; esperaDoMouse?: number; fica?: boolean; aoClicar: () => void }

/** O botão de uma ação. `aoValer`: só no clique que conta (veja abaixo o clique duplo e a `esperaDoMouse`, contada desde `apareceu`). */
function criarBotao(a: Acao, apareceu: number, aoValer: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = a.primaria ? 'btn btn-primario' : 'btn';
  b.textContent = a.rotulo;
  let cedo = false;
  b.addEventListener('mousedown', (e) => {
    cedo = a.esperaDoMouse !== undefined && e.timeStamp - apareceu < a.esperaDoMouse;
    if (e.detail > 1 || cedo) e.preventDefault(); // nem leva o foco para o botão
  });
  b.addEventListener('click', (e) => {
    if (e.detail > 1 || (e.detail > 0 && cedo)) return;
    aoValer();
  });
  return b;
}

// Política: abrirModal com outro modal já aberto fecha o anterior primeiro (resolve a promessa dele
// e devolve o foco ao gatilho dele); o novo modal então guarda seu próprio gatilho.
// Os botões de ação fecham o modal depois que aoClicar roda. O segundo clique de um clique duplo não conta: o primeiro pode ter
// aberto esta janela, com o botão embaixo do mouse, e a pessoa ainda não leu nada. Pelo teclado, detail é 0.
// `foco`: o índice da ação que começa com o foco (sem ele, o primeiro controle do modal).
// `esperaDoMouse` numa ação: por quantos ms, desde que a janela aparece, o clique do mouse nesse botão não conta. É para a janela
// que abre depois de uma espera: um segundo clique separado (detail 1), dado enquanto nada acontecia, pode cair nele. Vale o
// momento em que o botão do mouse desceu; o teclado e as outras ações valem desde o início.
export function abrirModal(opts: {
  titulo: string; corpo: HTMLElement; acoes: Acao[]; foco?: number;
}): Promise<void> {
  fechar?.();
  const apareceu = performance.now();
  return new Promise((resolve) => {
    gatilho = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    gatilhoFoco = gatilho?.getAttribute('data-foco') ?? null;
    document.getElementById('modal-titulo')!.textContent = opts.titulo;
    const corpo = document.getElementById('modal-corpo')!;
    corpo.replaceChildren(opts.corpo);
    const acoes = document.getElementById('modal-acoes')!;
    let instancia: (() => void) | null = null;
    acoes.replaceChildren(...opts.acoes.map((a) => criarBotao(a, apareceu, () => {
      if (a.fica) { a.aoClicar(); return; }
      const minha = instancia; // fecha só esta instância, nunca um modal aberto depois
      void executarAcao(a.aoClicar, () => minha?.(), () => fechar === minha, (t) => avisar(t, 'erro'),
        (p) => { for (const x of acoes.querySelectorAll('button')) x.disabled = p; });
    })));
    instancia = fechar = () => {
      fundo().hidden = true;
      corpo.replaceChildren();
      acoes.replaceChildren();
      fechar = null;
      devolverFoco();
      resolve();
    };
    if (!instalado) {
      document.addEventListener('keydown', aoTeclar);
      // Clique fora da janela (o segundo de um clique duplo no X, por exemplo): o foco continua dentro dela.
      fundo().addEventListener('mousedown', (e) => { if (e.target === fundo()) e.preventDefault(); });
      instalado = true;
    }
    fundo().hidden = false;
    const modal = document.getElementById('modal')!;
    const escolhido = opts.foco === undefined ? null : acoes.querySelectorAll('button')[opts.foco] ?? null;
    const primeiro = escolhido ?? modal.querySelector<HTMLElement>(SELETOR_FOCAVEL);
    (primeiro ?? modal).focus();
  });
}
