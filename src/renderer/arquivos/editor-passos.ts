// O Ctrl+Z dos outros campos e a rolagem do textarea do editor (editor.ts).
// O navegador guarda os passos que o editor faz na pilha de desfazer dele, uma só para a página: o editor recusa o desfazer dela
// (beforeinput historyUndo), e o Chromium manda o desfazer ao dono do passo de cima, então o Ctrl+Z da mensagem do commit,
// da busca e de todo outro campo pararia nos passos do editor. Por isso, quando um Ctrl+Z ou Ctrl+Y vai para outro campo e
// o editor deixou passos ali, ele os solta (soltar).
// Tirar o textarea da página faz o Chromium esquecer os passos dele na pilha de desfazer (sondado no Electron 43; escondê-lo
// não basta). Pô-lo de volta no mesmo lugar mantém o texto e a seleção; a rolagem volta por aqui. Custa redesenhar o
// textarea uma vez (uns 70 ms com 5.000 linhas à vista, 0,3 s com 20.000; escondido, nada), e só quando um Ctrl+Z ou Ctrl+Y
// vai para outro campo de texto depois de o editor deixar passos: nunca a cada tecla.

/** Os input em que o Ctrl+Z é o desfazer do navegador (os de texto). */
const CAMPOS_DE_TEXTO = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'number']);

export interface PassosNativos {
  /** O navegador fez uma mudança no texto: guardou um passo dele na pilha de desfazer da página. */
  deixou(): void;
  /** Guarda a rolagem enquanto o texto está à vista (escondido, ele não a diz). */
  guardarRolagem(): void;
  /** A rolagem que espera o texto aparecer, se há uma e ele já está à vista. */
  reporRolagem(): void;
  /** O texto está escondido: a rolagem vale ao aparecer. */
  rolarAoAparecer(topo: number, esquerda: number): void;
  destruir(): void;
}

export function vigiarPassosNativos(ta: HTMLTextAreaElement): PassosNativos {
  let passosNativos = false; // o navegador guardou passos deste textarea na pilha de desfazer da página
  let rolagem: [number, number] = [0, 0]; // a última rolagem com o texto à vista
  let rolagemPendente: [number, number] | null = null;

  function reporRolagem(): void {
    if (!rolagemPendente || ta.clientHeight === 0) return; // escondido: ao aparecer (desenhar)
    [ta.scrollTop, ta.scrollLeft] = rolagemPendente;
    rolagemPendente = null;
  }
  function soltar(): void {
    passosNativos = false;
    const pai = ta.parentNode;
    if (!pai || !ta.isConnected) return; // fora da página, o Chromium já os esqueceu
    const proximo = ta.nextSibling;
    rolagemPendente ??= ta.clientHeight > 0 ? [ta.scrollTop, ta.scrollLeft] : rolagem;
    ta.remove();
    pai.insertBefore(ta, proximo);
    reporRolagem();
  }
  const aoTeclarNaPagina = (e: KeyboardEvent): void => {
    if (!passosNativos || !e.ctrlKey || e.altKey || e.metaKey) return;
    const k = e.key.toLowerCase();
    if (k !== 'z' && k !== 'y' && e.keyCode !== 90 && e.keyCode !== 89) return;
    const alvo = e.target;
    // o texto de um editor (este ou o de outra aba) tem o Ctrl+Z dele; o do terminal vai para o programa
    if (!(alvo instanceof HTMLElement) || alvo.matches('.ed-texto') || alvo.closest('.xterm')) return;
    if (alvo.isContentEditable || alvo instanceof HTMLTextAreaElement || (alvo instanceof HTMLInputElement && CAMPOS_DE_TEXTO.has(alvo.type))) soltar();
  };
  window.addEventListener('keydown', aoTeclarNaPagina, true); // antes de o navegador desfazer

  return {
    deixou() { passosNativos = true; },
    guardarRolagem() { if (ta.clientHeight > 0 && !rolagemPendente) rolagem = [ta.scrollTop, ta.scrollLeft]; },
    reporRolagem,
    rolarAoAparecer(topo, esquerda) { rolagemPendente = [topo, esquerda]; },
    destruir() { window.removeEventListener('keydown', aoTeclarNaPagina, true); },
  };
}
