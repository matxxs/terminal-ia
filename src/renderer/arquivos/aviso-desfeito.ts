// "Trecho desfeito", embaixo do texto da aba de arquivo: fica uns segundos (parado enquanto o mouse ou o foco está nele), com
// o botão que traz de volta o que estava antes. Quem desfaz e traz de volta é a vista (vista-arquivo.ts), pelo main.
import { el } from '../componentes/dom.ts';
import { botao, rotular } from '../componentes/pecas.ts';
import { ICONE_DESFAZER } from './desfazer-ui.ts';

/** Quanto o aviso "Trecho desfeito" fica (parado enquanto o mouse ou o foco está nele). */
const TEMPO_DESFEITO_MS = 8000;

export interface AvisoDesfeito {
  el: HTMLElement;
  /** A versão do arquivo que o desfazer deixou, enquanto dá para trazer de volta; null: sem aviso. */
  versao(): string | null;
  mostrar(versao: string, texto: string): void;
  esconder(): void;
  destruir(): void;
}

/** `aoTrazer`: o botão; `receberFoco`: o aviso sumiu com o foco nele. */
export function montarAvisoDesfeito(aoTrazer: () => void, receberFoco: () => void): AvisoDesfeito {
  let desfeito: { versao: string; timer: ReturnType<typeof setTimeout> | undefined } | null = null;
  const barra = el('div', 'aq-desfeito');
  barra.setAttribute('role', 'status');
  const texto = el('p', 'aq-desfeito-t');
  const btnTrazer = botao('btn', 'Desfazer', ICONE_DESFAZER);
  rotular(btnTrazer, 'Desfazer: traz de volta o que estava antes (Ctrl+Z)');
  btnTrazer.setAttribute('aria-keyshortcuts', 'Control+Z');
  barra.append(texto, btnTrazer);
  barra.hidden = true;

  function contar(): void {
    if (!desfeito) return;
    clearTimeout(desfeito.timer);
    if (barra.matches(':hover') || barra.contains(document.activeElement)) return;
    desfeito.timer = setTimeout(esconder, TEMPO_DESFEITO_MS);
  }
  function esconder(): void {
    if (desfeito) clearTimeout(desfeito.timer);
    desfeito = null;
    const tinhaFoco = barra.contains(document.activeElement);
    barra.hidden = true;
    if (tinhaFoco) receberFoco();
  }
  barra.addEventListener('mouseenter', contar);
  barra.addEventListener('mouseleave', contar);
  barra.addEventListener('focusin', contar);
  barra.addEventListener('focusout', () => { setTimeout(contar, 0); });
  btnTrazer.addEventListener('click', aoTrazer);

  return {
    el: barra,
    versao: () => desfeito?.versao ?? null,
    mostrar(versao, t) {
      if (desfeito) clearTimeout(desfeito.timer);
      desfeito = { versao, timer: undefined };
      texto.textContent = `${t}.`;
      barra.hidden = false;
      contar();
    },
    esconder,
    destruir() { if (desfeito) clearTimeout(desfeito.timer); },
  };
}
