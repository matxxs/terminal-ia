import { cpu } from '../cpu-estado.ts';
import type { Aba } from '../telas/abas-logica.ts';
import { LUGAR, textoCpu } from '../telas/cpu-logica.ts';
import { el } from './dom.ts';

/** No lugar de um algarismo vai um 0 que não aparece: a fonte do app não tem o espaço dessa largura. */
function escrever(e: HTMLElement, texto = ''): void {
  e.replaceChildren(...texto.split(LUGAR).flatMap((parte, i) => (i === 0 ? [parte] : [el('span', 'tt-cpu-lugar', '0'), parte])));
}

let proximoId = 0;

/**
 * O consumo, à direita no rodapé: o computador inteiro (ou, sem ele na medida, a CPU por IA do projeto). Os dois textos ficam
 * sempre na página e o CSS escolhe o que cabe, sem medir nada. Com o computador, a CPU por IA está só na dica: o texto recebe
 * o foco do teclado, mostra a dica ao lado com o foco e tem o detalhe inteiro como nome acessível.
 */
export function montarCpuRodape(abas: () => Aba[]): { el: HTMLElement; pintar(): void; pausar(v: boolean): void; destruir(): void } {
  const raiz = el('div', 'tt-cpu');
  const soma = el('span', 'tt-cpu-soma');
  const completa = el('span', 'tt-cpu-completa');
  const leitor = el('span', 'so-leitor');
  leitor.id = `tt-cpu-leitor-${++proximoId}`;
  soma.ariaHidden = completa.ariaHidden = 'true';
  raiz.append(soma, completa, leitor);
  // A dica do foco do teclado (a do mouse é o title). Só visual: o leitor de tela ouve o nome acessível.
  const dica = el('div', 'tt-cpu-dica');
  dica.ariaHidden = 'true';
  dica.hidden = true;
  document.body.append(dica);
  /**
   * O que o nome acessível diz: "valor" (números) ou o próprio texto (medindo, indisponível). Com o foco aqui, ele só muda quando
   * isso muda: não repete a cada medida, e um número velho nunca fica como se fosse atual.
   */
  let chaveLeitor = '';
  /** O texto precisa do foco (a CPU por IA está só na dica). Se deixa de precisar com o foco nele, continua focável até sair. */
  let focavel = false;
  const tirarFoco = (): void => {
    raiz.removeAttribute('tabindex');
    raiz.removeAttribute('role');
    raiz.removeAttribute('aria-labelledby');
    leitor.ariaHidden = null;
  };

  const mostrarDica = (): void => {
    if (!raiz.title || !raiz.matches(':focus-visible')) { dica.hidden = true; return; }
    dica.textContent = raiz.title;
    const r = raiz.getBoundingClientRect();
    dica.style.right = `${Math.max(4, Math.round(window.innerWidth - r.right))}px`;
    dica.style.bottom = `${Math.round(window.innerHeight - r.top + 6)}px`;
    dica.hidden = false;
  };
  const esconder = (): void => { dica.hidden = true; };
  const tecla = (e: KeyboardEvent): void => { if (e.key === 'Escape') esconder(); };
  raiz.addEventListener('focus', mostrarDica);
  raiz.addEventListener('blur', () => { esconder(); if (!focavel) tirarFoco(); });
  document.addEventListener('keydown', tecla);

  const pintar = (): void => {
    const t = textoCpu(abas(), cpu.estado(), cpu.consumo().computador);
    raiz.hidden = t === null;
    escrever(soma, t?.soma);
    escrever(completa, t?.completa);
    const focado = document.activeElement === raiz;
    const chave = t && /\d/.test(t.soma) ? 'valor' : (t?.leitor ?? '');
    if (!focado || !leitor.textContent || chave !== chaveLeitor) { leitor.textContent = t?.leitor ?? ''; chaveLeitor = chave; }
    raiz.title = t?.dica ?? '';
    focavel = t?.foco ?? false;
    if (focavel) {
      raiz.tabIndex = 0;
      raiz.setAttribute('role', 'group');
      raiz.setAttribute('aria-labelledby', leitor.id);
      leitor.ariaHidden = 'true'; // já é o nome do grupo: não lê duas vezes
    } else if (!focado) {
      tirarFoco(); // com o foco nele, só ao sair (o blur): tirar o foco de quem está lendo o perderia
    }
    if (raiz.hidden || !raiz.title) esconder();
    else if (focado && !dica.hidden) mostrarDica(); // números de agora na dica à vista
  };
  pintar();
  let pausado = false; // a tela do projeto está guardada (telas/lados.ts): as medidas não a repintam
  const parar = cpu.aoMudar(() => { if (!pausado) pintar(); });
  return {
    el: raiz,
    pintar,
    pausar(v) {
      pausado = v;
      if (!v) pintar(); // os números de agora
    },
    destruir: () => { parar(); dica.remove(); document.removeEventListener('keydown', tecla); },
  };
}
