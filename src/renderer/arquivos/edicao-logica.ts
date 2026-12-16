// O que editar e desfazer precisam, sem DOM: a versão do último commit para a margem, as marcas da margem, que linha da
// vista é que pedaço de que trecho, o rodapé, ir à mudança vizinha, recuo com Tab e a busca. Testado em
// test/arquivos-edicao.test.ts.
import type { Codificacao, LeituraArquivo, PedacoDesfazer, Trecho } from '../../shared/arquivos.ts';
import { unidadesDoTrecho } from '../../shared/arquivos.ts';
import { textoCombinacao, type Combinacao } from '../../shared/atalhos.ts';
import type { Quebra } from '../../shared/codificar.ts';
import { diferenca } from './historico.ts';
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

/**
 * Editando, "Desfazer este trecho" vale? A marca é do disco ao ler, não do texto que se edita: num arquivo sem mudança
 * (null), o que se digita vira trecho de verdade, como num mudado ("M"). Não vale onde desfazer erraria: num novo ("A"), o
 * arquivo todo é um trecho e desfazê-lo o esvaziaria; com conflito ("C"), voltar ao commit jogaria fora o que veio limpo do
 * outro ramo. (Um arquivo ignorado pelo git também tem marca null, e a margem já o compara com o texto lido: o botão faz o
 * mesmo.)
 */
export function desfazTrechosEditando(l: Extract<LeituraArquivo, { tipo: 'texto' }> | null): boolean {
  return l !== null && l.git === 'sim' && !l.cortado && l.marca !== 'A' && l.marca !== 'C';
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

// ---------- "Desfazer este trecho" editando (como o "Revert Change" do VS Code) ----------
/** As linhas como o arquivo tem: a quebra do fim não é uma linha a mais, e o texto vazio não tem linha (como editor.ts). */
function linhasDoArquivo(texto: string): string[] {
  const l = texto.split('\n');
  return l.length > 1 && l.at(-1) === '' ? l.slice(0, -1) : l.length === 1 && l[0] === '' ? [] : l;
}

/**
 * O trecho da linha `linha` do editor (0…), como a margem o mostra: as linhas novas e alteradas dele, e a linha do "−" (onde
 * linhas saíram; no fim do arquivo, a última). `total`: as linhas do arquivo. null: a linha não é de trecho nenhum.
 */
export function trechoDaLinha(trechos: readonly Trecho[] | null, total: number, linha: number): number | null {
  if (!trechos) return null;
  const k = trechos.findIndex((t) => t.novas > 0 && linha >= t.linha && linha < t.linha + t.novas);
  if (k >= 0) return k;
  const m = trechos.findIndex((t) => t.antigas.length > t.novas && linha === Math.min(t.linha + t.novas, total - 1));
  return m >= 0 ? m : null;
}

/**
 * A troca que desfaz o trecho `t` no próprio texto que as marcas descrevem, e as linhas dele ali: [ini, fim), cada uma com a
 * quebra dela. null: o trecho não cabe no texto, ou não há o que desfazer.
 */
function trocaNoMarcado(marcado: string, t: Trecho): { troca: TrocaNoTexto; ini: number; fim: number } | null {
  const linhas = linhasDoArquivo(marcado);
  if (t.linha < 0 || t.novas < 0 || t.linha + t.novas > linhas.length || (t.novas === 0 && t.antigas.length === 0)) return null;
  let ini = 0;
  for (let i = 0; i < t.linha; i++) ini += linhas[i]!.length + 1;
  ini = Math.min(ini, marcado.length);
  let fim = ini;
  for (let i = t.linha; i < t.linha + t.novas; i++) fim += linhas[i]!.length + 1;
  fim = Math.min(fim, marcado.length);
  let troca: TrocaNoTexto;
  // tudo apagado (texto vazio): ele não diz se o arquivo terminava com quebra, e as linhas voltam com ela, como quase todo arquivo
  const semQuebraNoFim = marcado !== '' && !marcado.endsWith('\n');
  if (!semQuebraNoFim || t.linha + t.novas < linhas.length) troca = { inicio: ini, fim, texto: t.antigas.map((l) => `${l}\n`).join('') };
  // o trecho vai até a última linha, que não tem quebra: o texto continua sem ela
  else if (t.antigas.length === 0) troca = { inicio: Math.max(0, ini - 1), fim, texto: '' };
  else troca = t.novas === 0 ? { inicio: fim, fim, texto: `\n${t.antigas.join('\n')}` } : { inicio: ini, fim, texto: t.antigas.join('\n') };
  return marcado.slice(troca.inicio, troca.fim) === troca.texto ? null : { troca, ini, fim };
}

/**
 * A troca que desfaz o trecho `t` (as linhas dele voltam às do último commit) no texto do editor de agora (`atual`), sendo
 * `marcado` o texto que as marcas descrevem (podem estar um passo atrás, na pausa da digitação). O que mudou depois delas
 * fora das linhas do trecho só desloca a troca (linhas inteiras postas logo antes dele, ou o que se pôs logo depois, também);
 * dentro delas, ou encostado nelas sem ser linha inteira, não dá para saber o que a pessoa quer: null. O fim do texto
 * continua com ou sem a quebra final (no texto vazio, as linhas voltam com ela). null também se o trecho não cabe no texto
 * ou não há o que desfazer.
 */
export function trocaQueDesfaz(marcado: string, atual: string, t: Trecho): TrocaNoTexto | null {
  const noMarcado = trocaNoMarcado(marcado, t);
  if (!noMarcado) return null;
  const { troca, ini, fim } = noMarcado;
  const [de, ate] = [Math.min(ini, troca.inicio), Math.max(fim, troca.fim)];
  const m = diferenca(marcado, atual);
  if (!m) return troca;
  const [mIni, mFim] = [m.inicio, m.inicio + m.antes.length];
  const delta = m.depois.length - m.antes.length;
  const andar = (): TrocaNoTexto => ({ inicio: troca.inicio + delta, fim: troca.fim + delta, texto: troca.texto });
  if (mFim < de) return andar(); // mudou antes do trecho: ele anda junto
  if (mIni > ate) return troca; // depois dele
  if (m.antes === '' && t.novas > 0) {
    // só pôs texto, encostado no trecho: linhas inteiras logo antes da primeira linha dele, ou logo depois da última
    if (mIni === ini && troca.inicio === ini && m.depois.endsWith('\n')) return andar();
    if (mIni === fim && troca.fim === fim && fim > ini && marcado[fim - 1] === '\n') return troca;
  }
  return null;
}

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
/**
 * Até onde Ctrl+Delete apaga a partir do cursor `p`, como o deleteWordRight do VS Code 1.150 (whitespaceHeuristics): espaço
 * depois do cursor, só os espaços (mesmo um); no fim da linha, a quebra e os espaços e tabs do começo da de baixo (até a
 * primeira palavra dela; se ela só tem espaços, todos eles; se é vazia, só a quebra); senão, o resto da palavra (a pontuação
 * é uma palavra à parte).
 */
function palavraDepois(texto: string, p: number): number {
  let i = p;
  while (i < texto.length && ehEspaco(texto[i])) i++;
  if (i > p) return i;
  if (texto[p] === '\n') {
    i = p + 1;
    while (i < texto.length && ehEspaco(texto[i])) i++;
    return i;
  }
  const k = classe(texto[p]!);
  while (i < texto.length && texto[i] !== '\n' && !ehEspaco(texto[i]) && classe(texto[i]!) === k) i++;
  return i;
}
/**
 * Ctrl+Backspace (`deleteWordBackward`) e Ctrl+Delete (`deleteWordForward`) sem seleção: a faixa [de, ate) que sai, como no
 * VS Code, para o navegador apagar. null: nada a tirar (começo ou fim do texto). undefined: o navegador faz como ele faz (com
 * seleção, tira a seleção; outro tipo).
 */
export function faixaDaPalavra(tipo: string, texto: string, ini: number, fim: number): readonly [number, number] | null | undefined {
  if (ini !== fim) return undefined;
  if (tipo === 'deleteWordBackward') return ini === 0 ? null : [palavraAntes(texto, ini), ini];
  if (tipo === 'deleteWordForward') return ini >= texto.length ? null : [ini, palavraDepois(texto, ini)];
  return undefined;
}

/**
 * Como o editor põe um texto no lugar da seleção pelo navegador, que só refaz a linha mexida (o setRangeText refaz o texto
 * todo: centenas de ms num arquivo de 20.000 linhas). Várias linhas vão como o colar do navegador (insertHTML com o texto
 * escapado: um nó de texto só, de uma vez), não como digitar (o insertText faz uma linha por vez). O insertHTML perde o NUL:
 * com ele, o texto todo ("direto").
 */
export type JeitoDeTrocar = 'apagar' | 'digitar' | 'colar' | 'direto';
export function jeitoDeTrocar(texto: string): JeitoDeTrocar {
  if (texto === '') return 'apagar';
  if (texto.includes('\0')) return 'direto';
  return texto.includes('\n') ? 'colar' : 'digitar';
}
export const escaparHtml = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Uma troca no texto: em `inicio`, `antes` saiu e `depois` entrou (historico.ts: diferenca). */
export interface Diferenca { inicio: number; antes: string; depois: string }

/** O caractere da `coluna` da `linha` (o lugar do clique duplo na pré-visualização), sem passar do fim dela nem do texto. */
export function posDoLugar(linhas: readonly string[], inicios: readonly number[], linha: number, coluna: number): number {
  const l = Math.max(0, Math.min(linha, linhas.length - 1));
  return inicios[l]! + Math.max(0, Math.min(coluna, linhas[l]!.length));
}

/** A linha do caractere `pos`, pelos começos de linha (busca binária). */
export function linhaDoPos(inicios: readonly number[], pos: number): number {
  let a = 0, b = inicios.length - 1;
  while (a < b) { const m = (a + b + 1) >> 1; if (inicios[m]! <= pos) a = m; else b = m - 1; }
  return a;
}

/** `arr.splice(de, quantos, ...novos)`, também com muitos (o spread estoura a pilha com dezenas de milhares). */
export function substituir<T>(arr: T[], de: number, quantos: number, novos: readonly T[]): void {
  if (novos.length < 10_000) { arr.splice(de, quantos, ...novos); return; }
  const resto = arr.splice(de + quantos);
  arr.length = de;
  for (const lista of [novos, resto]) for (let i = 0; i < lista.length; i += 10_000) arr.push(...lista.slice(i, i + 10_000));
}

/**
 * A troca `d` nas linhas do texto e nos começos delas, no lugar: só as linhas tocadas se refazem (as de baixo só andam).
 * Devolve a primeira linha tocada, quantas saíram e quantas entraram, para o que é de cada linha (as cores) andar junto.
 */
export function trocarNasLinhas(linhas: string[], inicios: number[], d: Diferenca): { linha: number; saiu: number; entrou: number } {
  const fimAntigo = d.inicio + d.antes.length;
  const l0 = linhaDoPos(inicios, d.inicio);
  const l1 = linhaDoPos(inicios, fimAntigo);
  const novas = (linhas[l0]!.slice(0, d.inicio - inicios[l0]!) + d.depois + linhas[l1]!.slice(fimAntigo - inicios[l1]!)).split('\n');
  const comecos = new Array<number>(novas.length);
  let p = inicios[l0]!;
  for (let k = 0; k < novas.length; k++) { comecos[k] = p; p += novas[k]!.length + 1; }
  substituir(linhas, l0, l1 - l0 + 1, novas);
  substituir(inicios, l0, l1 - l0 + 1, comecos);
  const delta = d.depois.length - d.antes.length;
  if (delta) for (let i = l0 + novas.length; i < inicios.length; i++) inicios[i]! += delta;
  return { linha: l0, saiu: l1 - l0 + 1, entrou: novas.length };
}

/** Os achados da busca depois da troca `d`: os de antes ficam, os de depois andam junto, e o que a troca tocou sai. */
export function moverAchados(achados: readonly (readonly [number, number])[], d: Diferenca): [number, number][] {
  const fimAntigo = d.inicio + d.antes.length, delta = d.depois.length - d.antes.length;
  const r: [number, number][] = [];
  for (const [a, b] of achados) {
    if (b <= d.inicio) r.push([a, b]);
    else if (a >= fimAntigo) r.push([a + delta, b + delta]);
  }
  return r;
}
