// Divisória entre os dois lados (padrão window splitter do APG). Pelo mouse: arrastar, e clique duplo volta ao meio. Com o foco
// nela: setas, Home, End e Enter (o meio). Enquanto ela está na mão, nenhum terminal muda de tamanho.
import { faixaDaDivisoria, MEIO, proporcaoDaTecla, proporcaoEm } from '../telas/lados-logica.ts';
import { segurarAjustes } from './corpo-terminal.ts';
import { el } from './dom.ts';

export interface GanchosDivisoria {
  proporcao(): number;
  /** Da área dos dois lados, em px. */
  largura(): number;
  aoMover(proporcao: number): void;
  aoSoltar(): void;
}

export interface Divisoria {
  el: HTMLElement;
  /** Depois de mudar a proporção, a largura da área ou o projeto da esquerda. */
  pintar(esquerda: string): void;
  /** Ela vai sair da tela: o que estava na mão é solto onde está. */
  largar(): void;
}

export function montarDivisoria(g: GanchosDivisoria): Divisoria {
  const raiz = el('div', 'ld-divisoria');
  raiz.tabIndex = 0;
  raiz.setAttribute('role', 'separator');
  raiz.setAttribute('aria-orientation', 'vertical');
  raiz.setAttribute('aria-label', 'Largura dos dois projetos');
  raiz.title = 'Arraste para mudar a largura. Clique duplo volta ao meio.';

  let naMao = false;
  let folga: number | null = null; // do mouse até a borda dela, enquanto o botão está apertado
  const mover = (proporcao: number): void => {
    if (!naMao) { naMao = true; segurarAjustes(true); }
    g.aoMover(proporcao);
  };
  const largar = (): void => {
    folga = null;
    if (!naMao) return;
    naMao = false;
    segurarAjustes(false);
    g.aoSoltar();
  };

  raiz.addEventListener('mousedown', (e) => { e.preventDefault(); }); // o teclado continua no terminal
  raiz.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    raiz.setPointerCapture(e.pointerId);
    folga = e.clientX - raiz.getBoundingClientRect().left;
  });
  raiz.addEventListener('pointermove', (e) => {
    if (folga === null) return;
    mover(proporcaoEm(e.clientX - folga - raiz.parentElement!.getBoundingClientRect().left, g.largura()));
  });
  raiz.addEventListener('lostpointercapture', largar); // soltou o botão, ou o sistema tirou o mouse dela
  raiz.addEventListener('dblclick', () => { mover(MEIO); largar(); });
  raiz.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const proporcao = proporcaoDaTecla(e.key, g.proporcao(), g.largura());
    if (proporcao === null) return;
    e.preventDefault();
    mover(proporcao);
  });
  raiz.addEventListener('keyup', () => { if (folga === null) largar(); });
  raiz.addEventListener('blur', () => { if (folga === null) largar(); });

  return {
    el: raiz,
    pintar(esquerda) {
      const { agora, min, max } = faixaDaDivisoria(g.proporcao(), g.largura());
      raiz.setAttribute('aria-valuemin', String(min));
      raiz.setAttribute('aria-valuemax', String(max));
      raiz.setAttribute('aria-valuenow', String(agora));
      raiz.setAttribute('aria-valuetext', `${esquerda} com ${agora}% da largura`);
    },
    largar,
  };
}
