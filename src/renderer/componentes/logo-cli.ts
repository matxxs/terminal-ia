import type { TipoCli } from '../../shared/eventos.ts';
import { MARCA_MONO } from '../telas/boas-vindas-modelo.ts';

/** Logo decorativo da CLI (o nome sempre vem em texto ao lado). Mono segue o tema via máscara CSS. */
export function logoCli(tipo: TipoCli, classe: string): HTMLElement {
  if (tipo === 'comum') {
    const s = document.createElement('span');
    s.className = `${classe} logo-comum`;
    s.textContent = '>_';
    s.setAttribute('aria-hidden', 'true');
    return s;
  }
  const url = `assets/ias/${tipo}.svg`;
  if (MARCA_MONO.has(tipo)) {
    const s = document.createElement('span');
    s.className = `${classe} logo-mono`;
    s.style.setProperty('mask-image', `url(${url})`);
    s.style.setProperty('-webkit-mask-image', `url(${url})`);
    s.setAttribute('aria-hidden', 'true');
    return s;
  }
  const img = document.createElement('img');
  img.className = classe;
  img.src = url;
  img.alt = '';
  return img;
}
