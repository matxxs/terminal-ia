// Copiar para a área de transferência (terminais, painéis de subagente e Chat) e o botão "Copiar" das respostas e dos blocos de código do Chat.
import { avisar } from './avisos.ts';
import { el, icone } from './dom.ts';
import { botao } from './pecas.ts';

const ICONE_COPIAR = 'M9 9h11v11H9zM5 15H4V4h11v1';
const ICONE_COPIADO = 'M5 12.5l4.5 4.5L19 7.5';
const VOLTA_MS = 2000;

/** Copia pelo evento copy (execCommand): funciona com as permissões web negadas, ao contrário de navigator.clipboard. */
export function copiarTexto(texto: string): boolean {
  if (texto.trim() === '') return false; // trocaria por nada o que o usuário tinha copiado
  const aoCopiar = (e: ClipboardEvent): void => {
    e.clipboardData?.setData('text/plain', texto);
    e.preventDefault();
    e.stopImmediatePropagation(); // o xterm trocaria o texto pelo da seleção dele
  };
  document.addEventListener('copy', aoCopiar, true);
  try { return document.execCommand('copy'); } catch { return false; /* sem área de transferência */ }
  finally { document.removeEventListener('copy', aoCopiar, true); }
}

/** `oQue`: completa o nome para o leitor de tela ("Copiar resposta"). `aoCopiar`: hora de dizer a ele que copiou. */
export function botaoCopiar(oQue: string, texto: () => string, aoCopiar: () => void): HTMLButtonElement {
  const b = botao('copiar');
  const rotulo = el('span', 'copiar-rotulo');
  const pintar = (copiado: boolean): void => {
    b.replaceChildren(icone(copiado ? ICONE_COPIADO : ICONE_COPIAR), rotulo, el('span', 'so-leitor', ` ${oQue}`));
    rotulo.textContent = copiado ? 'Copiado' : 'Copiar';
  };
  pintar(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  b.addEventListener('click', () => {
    const t = texto();
    if (t.trim() === '') { avisar('Não há texto para copiar.'); return; }
    if (!copiarTexto(t)) { avisar('Não foi possível copiar.', 'erro'); return; }
    pintar(true);
    aoCopiar();
    clearTimeout(timer);
    timer = setTimeout(() => pintar(false), VOLTA_MS);
  });
  return b;
}
