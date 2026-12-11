// O que editar e desfazer precisam, sem DOM: a versão do último commit para a margem, as marcas da margem, que linha da
// vista é que pedaço de que trecho, o rodapé, ir à mudança vizinha, recuo com Tab e a busca. Testado em
// test/arquivos-edicao.test.ts.
import type { Codificacao, LeituraArquivo, PedacoDesfazer, Trecho } from '../../shared/arquivos.ts';
import { unidadesDoTrecho } from '../../shared/arquivos.ts';
import { textoCombinacao, type Combinacao } from '../../shared/atalhos.ts';
import type { Quebra } from '../../shared/codificar.ts';
import { teclaAria, type TipoLinha } from './linhas-logica.ts';

/** As linhas do último commit, para marcar a margem enquanto se edita; [] num arquivo novo; null: sem marcas. */
export function referenciaDaLeitura(l: Extract<LeituraArquivo, { tipo: 'texto' }>, linhas: readonly string[]): string[] | null {
  if (l.git !== 'sim' || l.cortado) return null;
  if (l.marca === 'A') return [];
  if (l.marca === null) return [...linhas];
  if (l.trechos === null) return null;
  const r: string[] = [];
  let i = 0;
  for (const t of l.trechos) {
    while (i < t.linha) r.push(linhas[i++]!);
    r.push(...t.antigas);
    i += t.novas;
  }
  while (i < linhas.length) r.push(linhas[i++]!);
  return r;
}

export type MarcaMargem = '' | '+' | '~' | '−';

/** A marca de cada linha de agora: "~" alterada, "+" nova e "−" na linha de baixo de onde linhas saíram (na última, no fim). */
export function marcasDaMargem(total: number, trechos: readonly Trecho[] | null): MarcaMargem[] {
  const r: MarcaMargem[] = Array.from({ length: total }, () => '');
  for (const t of trechos ?? []) {
    const pares = Math.min(t.novas, t.antigas.length);
    for (let k = 0; k < t.novas && t.linha + k < total; k++) r[t.linha + k] = k < pares ? '~' : '+';
    if (t.antigas.length > t.novas && total > 0) {
      const onde = Math.min(t.linha + t.novas, total - 1);
      if (r[onde] === '') r[onde] = '−';
    }
  }
  return r;
}

/** Qual trecho e qual unidade dele é a linha `i` da vista de leitura (montarVista); null fora dos trechos. */
export function unidadeDaLinha(inicios: readonly number[], trechos: readonly Trecho[], i: number): { trecho: number; unidade: number } | null {
  for (let k = 0; k < inicios.length && k < trechos.length; k++) {
    const t = trechos[k]!;
    const pares = Math.min(t.novas, t.antigas.length);
    const r = i - inicios[k]!;
    if (r < 0) return null;
    if (r < pares + unidadesDoTrecho(t)) return { trecho: k, unidade: r < 2 * pares ? Math.floor(r / 2) : r - pares };
  }
  return null;
}

/** As unidades marcadas, por trecho, sem repetir e em ordem. */
export function pedacosDasUnidades(trechos: readonly Trecho[], marcadas: readonly { trecho: number; unidade: number }[]): PedacoDesfazer[] {
  const por = new Map<number, Set<number>>();
  for (const m of marcadas) {
    if (!trechos[m.trecho]) continue;
    let s = por.get(m.trecho);
    if (!s) { s = new Set(); por.set(m.trecho, s); }
    s.add(m.unidade);
  }
  return [...por].sort((a, b) => a[0] - b[0]).map(([k, s]) => ({ trecho: trechos[k]!, unidades: [...s].sort((a, b) => a - b) }));
}

/** Nomes numa frase: "a.pas", "a.pas e b.txt", "a.pas, b.txt e c.ts"; mais de 5, os 4 primeiros "e mais N". */
export function listaDeNomes(nomes: readonly string[]): string {
  const n = nomes.length;
  if (n <= 1) return nomes[0] ?? '';
  if (n > 5) return `${nomes.slice(0, 4).join(', ')} e mais ${n - 4}`;
  return `${nomes.slice(0, -1).join(', ')} e ${nomes[n - 1]!}`;
}

/** O rodapé com a aba editando: "Pascal · Windows-1252 · CRLF · não salvo · Ctrl+S salva". */
export function textoDoRodapeEditando(linguagem: string, codificacao: Codificacao, quebra: Quebra | null, naoSalvo: boolean): string {
  return [linguagem, codificacao, ...(quebra ? [quebra] : []), naoSalvo ? 'não salvo' : 'salvo', 'Ctrl+S salva'].join(' · ');
}

/** A linha do trecho seguinte (passo 1) ou anterior ao cursor; null depois do último, antes do primeiro e sem trechos. */
export function trechoParaIr(trechos: readonly Trecho[], linhaDoCursor: number, passo: 1 | -1): number | null {
  const t = passo > 0 ? trechos.find((x) => x.linha > linhaDoCursor) : trechos.findLast((x) => x.linha < linhaDoCursor);
  return t?.linha ?? null;
}

const TIPO_DA_MARCA: Record<MarcaMargem, TipoLinha> = { '': '', '+': 'nova', '~': 'alterada', '−': 'apagada' };
/** As marcas da margem para a régua: uma por linha do textarea (`total`, com a vazia depois da quebra do fim). */
export function tiposDaRegua(marcas: readonly MarcaMargem[], total: number): { tipo: TipoLinha }[] {
  return Array.from({ length: total }, (_x, i) => ({ tipo: TIPO_DA_MARCA[marcas[i] ?? ''] }));
}

/** A dica (para o leitor de tela) e o aria-keyshortcuts do editor, com as teclas de mudança em vigor (null: sem tecla). */
export function teclasDoEditor(anterior: Combinacao | null, proxima: Combinacao | null): { aria: string; dica: string } {
  const aria = ([[anterior, 'Shift+F7'], [proxima, 'F7']] as const).map(([c, f7]) => (c === null ? f7 : `${teclaAria(c)} ${f7}`));
  const [a, p] = [anterior === null ? 'Shift+F7' : textoCombinacao(anterior), proxima === null ? 'F7' : textoCombinacao(proxima)];
  return {
    aria: ['Control+S Control+F', ...aria].join(' '),
    dica: `Tab põe recuo e Shift+Tab tira; para sair do texto, F6. Ctrl+S salva, Ctrl+F procura, ${a} e ${p} vão à mudança anterior e à próxima (F7 também).`,
  };
}

/** O recuo do arquivo: tab se as linhas com recuo usam mais tab; senão o menor recuo de espaços (2 a 8). */
export function unidadeDeRecuo(linhas: readonly string[]): string {
  let tabs = 0, espacos = 0, menor = Infinity;
  for (const l of linhas) {
    if (l.startsWith('\t')) tabs++;
    else if (l.startsWith(' ')) {
      espacos++;
      const n = l.length - l.trimStart().length;
      if (l.trim() !== '' && n < menor) menor = n;
    }
  }
  if (tabs > espacos) return '\t';
  return ' '.repeat(espacos === 0 || menor === Infinity ? 2 : Math.min(8, Math.max(2, menor)));
}

/**
 * Tab e Shift+Tab: com seleção (ou Shift+Tab), o recuo das linhas tocadas (a que só começa na ponta final não conta); sem
 * seleção, Tab põe o recuo no cursor. Devolve o trecho [inicio, fim) a trocar por `novo` e a seleção depois.
 */
export function indentar(texto: string, ini: number, fim: number, unidade: string, menos: boolean):
{ inicio: number; fim: number; novo: string; selIni: number; selFim: number } {
  if (ini === fim && !menos) return { inicio: ini, fim: ini, novo: unidade, selIni: ini + unidade.length, selFim: ini + unidade.length };
  const inicio = texto.lastIndexOf('\n', ini - 1) + 1;
  const ultimo = fim > ini && texto[fim - 1] === '\n' ? fim - 1 : fim;
  let final = texto.indexOf('\n', ultimo);
  if (final < 0) final = texto.length;
  if (final < inicio) final = inicio;
  const largura = unidade === '\t' ? 4 : unidade.length;
  const novo = texto.slice(inicio, final).split('\n').map((l) => {
    if (!menos) return unidade + l;
    if (l.startsWith('\t')) return l.slice(1);
    let n = 0;
    while (n < largura && l[n] === ' ') n++;
    return l.slice(n);
  }).join('\n');
  return { inicio, fim: final, novo, selIni: inicio, selFim: inicio + novo.length };
}

/** Onde o texto buscado aparece, sem diferenciar maiúsculas; no máximo `max` lugares. */
export function achar(texto: string, busca: string, max = 10_000): [number, number][] {
  if (busca === '') return [];
  const re = new RegExp(busca.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  const r: [number, number][] = [];
  for (let m = re.exec(texto); m && r.length < max; m = re.exec(texto)) r.push([m.index, m.index + m[0].length]);
  return r;
}

/** Onde começa a linha `n` (0…); passou do fim, o fim do texto. */
export function posDaLinha(texto: string, n: number): number {
  let p = 0;
  for (let i = 0; i < n; i++) {
    const q = texto.indexOf('\n', p);
    if (q < 0) return texto.length;
    p = q + 1;
  }
  return p;
}

/** Trocar [inicio, fim) do texto por `texto`. */
export interface TrocaNoTexto { inicio: number; fim: number; texto: string }

// Ctrl+Backspace e Ctrl+Delete, como no VS Code: a pontuação (os separadores dele) é uma palavra à parte.
const SEPARADORES = '`~!@#$%^&*()-=+[{]}\\|;:\'",.<>/?';
const ehEspaco = (c: string | undefined): boolean => c === ' ' || c === '\t';
const classe = (c: string): number => (SEPARADORES.includes(c) ? 1 : 2);
/** Onde Ctrl+Backspace leva o cursor `p`: no começo da linha, a quebra; dois espaços ou mais, só eles; senão a palavra (e um espaço). */
function palavraAntes(texto: string, p: number): number {
  if (texto[p - 1] === '\n') return p - 1;
  let i = p;
  while (i > 0 && ehEspaco(texto[i - 1])) i--;
  if (p - i >= 2 || i === 0 || texto[i - 1] === '\n') return i;
  const k = classe(texto[i - 1]!);
  while (i > 0 && texto[i - 1] !== '\n' && !ehEspaco(texto[i - 1]) && classe(texto[i - 1]!) === k) i--;
  return i;
}
/** Onde Ctrl+Delete leva o cursor `p`, como palavraAntes para a frente. */
function palavraDepois(texto: string, p: number): number {
  if (texto[p] === '\n') return p + 1;
  let i = p;
  while (i < texto.length && ehEspaco(texto[i])) i++;
  if (i - p >= 2 || i === texto.length || texto[i] === '\n') return i;
  const k = classe(texto[i]!);
  while (i < texto.length && texto[i] !== '\n' && !ehEspaco(texto[i]) && classe(texto[i]!) === k) i++;
  return i;
}
const letras = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
/** O começo da letra inteira antes de `p` (um emoji, ou a letra com o acento à parte, é uma letra só). */
function letraAntes(texto: string, p: number): number {
  const de = Math.max(0, p - 32);
  let r = de;
  for (const s of letras.segment(texto.slice(de, p))) r = de + s.index;
  return r;
}
function letraDepois(texto: string, p: number): number {
  const s = letras.segment(texto.slice(p, p + 32))[Symbol.iterator]().next();
  return p + (s.done ? 1 : s.value.segment.length);
}

/**
 * O que um `beforeinput` do editor faz no texto (`ini`…`fim`: a seleção), para o editor aplicar ele mesmo, sem passo na pilha
 * de desfazer do navegador (ela é uma só para a página, e o passo do editor por cima prenderia o Ctrl+Z dos outros campos).
 * null: nada muda (Backspace no começo). undefined: o editor não aplica este tipo, e o navegador faz (composição, soltar
 * texto arrastado, correção ortográfica, ou o evento sem o texto).
 */
export function edicaoDoInput(tipo: string, dado: string | null, texto: string, ini: number, fim: number): TrocaNoTexto | null | undefined {
  const naSelecao = (t: string): TrocaNoTexto | null => (ini === fim && t === '' ? null : { inicio: ini, fim, texto: t });
  const tirar = (a: number, b: number): TrocaNoTexto | null => (a === b ? null : { inicio: a, fim: b, texto: '' });
  switch (tipo) {
    case 'insertText': case 'insertFromPaste': case 'insertFromPasteAsQuotation':
      return dado === null ? undefined : naSelecao(dado.replace(/\r\n?/g, '\n')); // o textarea só guarda \n
    case 'insertLineBreak': case 'insertParagraph': return naSelecao('\n');
    case 'deleteContent': return naSelecao('');
  }
  if (ini !== fim && /^delete(Content|Word)(Backward|Forward)$/.test(tipo)) return naSelecao(''); // com seleção: a seleção
  switch (tipo) {
    case 'deleteContentBackward': return ini === 0 ? null : tirar(letraAntes(texto, ini), ini);
    case 'deleteContentForward': return ini >= texto.length ? null : tirar(ini, letraDepois(texto, ini));
    case 'deleteWordBackward': return ini === 0 ? null : tirar(palavraAntes(texto, ini), ini);
    case 'deleteWordForward': return ini >= texto.length ? null : tirar(ini, palavraDepois(texto, ini));
    default: return undefined;
  }
}
