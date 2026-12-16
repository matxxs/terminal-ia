// As partes fixas do editor (editor.ts), montadas uma vez: a margem dos números, a camada das cores, o textarea por cima dela,
// o botão "Desfazer este trecho" e a régua; e a dica das teclas, que o leitor de tela diz ao chegar no texto.
import { atalhos } from '../atalhos-registro.ts';
import { el } from '../componentes/dom.ts';
import { botao } from '../componentes/pecas.ts';
import { ICONE_DESFAZER } from './desfazer-ui.ts';
import { teclasDoEditor } from './edicao-logica.ts';
import { montarRegua } from './regua.ts';

let contador = 0;

/** `altura`: px de cada linha. */
export function montarCorpo(nome: string, altura: number) {
  const corpo = el('div', 'ed-corpo');
  const margem = el('div', 'ed-margem');
  margem.setAttribute('aria-hidden', 'true');
  const numeros = el('div', 'ed-camada');
  margem.append(numeros);
  const area = el('div', 'ed-area');
  const espelho = el('div', 'ed-espelho');
  espelho.setAttribute('aria-hidden', 'true');
  const camada = el('div', 'ed-camada');
  const medida = el('span', 'ed-medida', 'M'.repeat(40));
  espelho.append(camada, medida);
  const ta = el('textarea', 'ed-texto');
  ta.wrap = 'off';
  ta.spellcheck = false;
  for (const [k, v] of [['autocapitalize', 'off'], ['autocomplete', 'off'], ['autocorrect', 'off']]) ta.setAttribute(k!, v!);
  ta.setAttribute('aria-label', `Texto de ${nome}, editando`);
  // "Desfazer este trecho": antes do texto, para o Tab chegar nele vindo de cima (F6 e Tab), já que no texto o Tab é recuo
  const btnTrecho = botao('aq-desfazer ed-desfazer', 'Desfazer este trecho', ICONE_DESFAZER);
  btnTrecho.title = 'Volta estas linhas ao último commit (Ctrl+Z traz de volta)';
  btnTrecho.hidden = true;
  area.append(espelho, btnTrecho, ta);
  const regua = montarRegua(ta, altura); // a barra vertical do texto: o textarea só mostra a horizontal
  corpo.append(margem, area, regua.el);
  return { corpo, margem, numeros, camada, medida, ta, btnTrecho, regua };
}

/** A dica e o aria-keyshortcuts do texto, com as teclas de mudança em vigor (Configurações › Atalhos). */
export function montarDica(ta: HTMLTextAreaElement): { el: HTMLElement; destruir(): void } {
  const dica = el('p', 'so-leitor');
  dica.id = `ed-dica-${++contador}`;
  ta.setAttribute('aria-describedby', dica.id);
  function pintarTeclas(): void {
    const mapa = atalhos.mapa();
    const t = teclasDoEditor(mapa['arquivo.mudancaAnterior'], mapa['arquivo.proximaMudanca']);
    dica.textContent = t.dica;
    ta.setAttribute('aria-keyshortcuts', t.aria);
  }
  pintarTeclas();
  return { el: dica, destruir: atalhos.aoMudar(pintarTeclas) };
}
