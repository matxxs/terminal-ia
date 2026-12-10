// Quebra de linha entre palavras para o xterm dos painéis de subagente (puro: testado em test/quebra-linha.test.ts).
// O xterm quebra em qualquer letra, e numa coluna estreita isso corta uma palavra em quase toda linha. Aqui o resto da
// linha é preenchido com espaços: o xterm passa sozinho para a de baixo e a marca como continuação (isWrapped), e é por
// essa marca que a cópia junta o parágrafo de novo e que a leitura acha o lugar depois de a largura mudar.
import type { IBuffer, IUnicodeVersionProvider, Terminal } from '@xterm/xterm';

// O xterm conta emoji como uma coluna, mas o desenho ocupa duas. O painel usa esta tabela no xterm e na quebra.
const LARGA = /[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{1b000}-\u{1b2ff}\u{20000}-\u{3fffd}]|\p{Emoji_Presentation}/u;
const JUNTA = /[\p{Mn}\p{Me}\p{Cf}\p{Emoji_Modifier}\u1160-\u11ff]/u; // acento, seletor e cor de emoji, ligação
const LIGACAO = 0x200d; // a próxima figura entra no mesmo emoji (👩‍💻)
const COMO_EMOJI = 0xfe0f; // ⚠ vira ⚠️, com duas colunas

/** Código do xterm para uma letra: bit 0, junta com a anterior; bits 1 e 2, colunas; daí em diante, estado para a próxima. */
function propriedades(codigo: number, anterior: number): number {
  if (codigo < 0x300 && codigo !== 0xad) return 1 << 1;
  const antes = (anterior >> 1) & 3;
  const c = String.fromCodePoint(codigo);
  const junta = antes > 0 && (JUNTA.test(c) || anterior >> 3 === 1);
  const largura = junta ? (codigo === COMO_EMOJI ? 2 : antes) : LARGA.test(c) ? 2 : 1;
  return ((codigo === LIGACAO ? 1 : 0) << 3) | (largura << 1) | (junta ? 1 : 0);
}

/** Para term.unicode.register. */
export const LARGURAS: IUnicodeVersionProvider = {
  version: 'painel',
  wcwidth: (codigo) => (LARGA.test(String.fromCodePoint(codigo)) ? 2 : JUNTA.test(String.fromCodePoint(codigo)) ? 0 : 1),
  charProperties: propriedades,
};

interface Parte { texto: string; largura: number }

const COR = /^\x1b\[[0-9;]*m$/;
/** Sequências CSI e OSC inteiras, controles soltos (menos a tabulação) e os invisíveis que o xterm contaria como uma coluna. */
const CONTROLES = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|[\0-\x08\x0a-\x1f\x7f-\x9f\u200b\u2060\ufeff]/g;

/** Cores inteiras e letras, cada uma com o que se junta a ela. */
function partes(texto: string): Parte[] {
  const r: Parte[] = [];
  let info = 0;
  for (const [p] of texto.matchAll(/\x1b\[[0-9;]*m|[^]/gu)) {
    if (COR.test(p)) { r.push({ texto: p, largura: 0 }); info = 0; continue; }
    info = propriedades(p.codePointAt(0)!, info);
    const largura = (info >> 1) & 3;
    if (info & 1) { r.at(-1)!.texto += p; r.at(-1)!.largura = largura; } else r.push({ texto: p, largura });
  }
  return r;
}
const somar = (ps: Parte[]): number => ps.reduce((n, p) => n + p.largura, 0);

const MEIO = '\xa0'; // coluna que sobra quando uma letra larga não cabe no fim da linha: não é um espaço do texto

/** Recuo das linhas de continuação: o da primeira, se deixa pelo menos metade da largura para o texto. */
const recuoDe = (espacos: number, cols: number): number => (espacos <= cols / 2 ? espacos : 0);

/**
 * Uma linha do texto (sem \r\n), disposta em `cols` colunas. Só as cores passam: os outros controles saem. Uma palavra só
 * é partida se não cabe numa linha inteira. Antes de uma quebra entre palavras, a última coluna é sempre um espaço.
 */
export function quebrarLinha(linha: string, cols: number): { saida: string; linhas: number } {
  const limpa = linha.replace(CONTROLES, (m) => (COR.test(m) ? m : ''));
  let saida = '';
  let linhas = 1;
  let col = 0;
  let recuo = 0;
  let espacos = 0; // entre a palavra anterior e a próxima
  const descer = (sobra: string, inicio: number): void => {
    saida += sobra.repeat(Math.max(0, cols - col)) + ' '.repeat(inicio);
    col = inicio;
    linhas++;
  };
  for (const [token] of limpa.matchAll(/[ \t]+|(?:\x1b\[[0-9;]*m|[^ \t])+/g)) {
    if (token[0] === ' ' || token[0] === '\t') {
      for (const c of token) espacos += c === '\t' ? 8 - ((col + espacos) % 8) : 1;
      if (col > 0 || linhas > 1 || recuoDe(espacos, cols) === 0) continue;
      col = recuo = espacos;
      saida += ' '.repeat(recuo);
      espacos = 0;
      continue;
    }
    const ps = partes(token);
    const largura = somar(ps);
    if (col + espacos + largura < cols) {
      saida += ' '.repeat(espacos) + token;
      col += espacos + largura;
    } else {
      // Se uma palavra partida acabou na última coluna, o espaço depois dela vai para a linha de baixo.
      if (largura > 0 && col > recuo) descer(' ', recuo + (col >= cols ? 1 : 0));
      for (const p of ps) {
        if (col + p.largura > cols) descer(MEIO, recuo);
        saida += p.texto;
        col += p.largura;
      }
    }
    espacos = 0;
  }
  return { saida, linhas };
}

/** Apaga tudo no xterm, também o que já rolou, e esconde o cursor. Na ordem do que foi escrito, ao contrário de term.reset(). */
const APAGAR = '\x1bc\x1b[?25l';
const SEM_COR = '\x1b[0m'; // no fim de cada linha: a cor de uma nunca passa para a outra
const MAX_TEXTO = 200 * 1024; // o mesmo que o main guarda para repor a tela

export interface Quebrador {
  /**
   * Guarda o texto e devolve o que mandar ao xterm para acrescentá-lo; null se só refazendo tudo. Chegando em pedaços, a
   * tela fica igual à do texto de uma vez.
   */
  escrever(texto: string, linhasNaTela: number): string | null;
  /** O que mandar ao xterm para mostrar tudo de novo, nessa largura. Comece por aqui. */
  refazer(cols: number): string;
}

export function criarQuebrador(): Quebrador {
  let cols = 80;
  let tudo = '';
  let aberta = ''; // a última linha, ainda sem \n: é apagada e escrita de novo a cada pedaço
  let alturaAberta = 1;

  const compor = (texto: string): string => {
    const linhas = (aberta + texto).split(/\r?\n/);
    aberta = linhas.pop()!;
    const ultima = quebrarLinha(aberta, cols);
    alturaAberta = ultima.linhas;
    return linhas.map((l) => `${quebrarLinha(l, cols).saida}${SEM_COR}\r\n`).join('') + ultima.saida + SEM_COR;
  };

  return {
    escrever(texto, linhasNaTela) {
      tudo += texto;
      if (tudo.length > 2 * MAX_TEXTO) tudo = tudo.slice(tudo.indexOf('\n', tudo.length - MAX_TEXTO) + 1);
      if (alturaAberta > linhasNaTela) return null; // o começo da linha aberta já rolou, e o cursor não volta até lá
      const voltar = aberta === '' ? '' : `\r${alturaAberta > 1 ? `\x1b[${alturaAberta - 1}A` : ''}\x1b[J`;
      return voltar + compor(texto);
    },
    refazer(novasCols) {
      cols = novasCols;
      aberta = '';
      return APAGAR + compor(tudo);
    },
  };
}

type Tela = Pick<IBuffer, 'getLine' | 'length'>;

/** Um lugar no texto que vale em qualquer largura: quantas linhas do texto vêm depois da dele, e quantas letras dela antes. */
export interface Lugar { depois: number; letras: number }

const continua = (tela: Tela, y: number): boolean => tela.getLine(y)?.isWrapped === true;
const letrasEm = (tela: Tela, y: number): number => (tela.getLine(y)?.translateToString(true) ?? '').replace(/\s/g, '').length;
/** A última linha escrita: abaixo dela, a tela que o texto ainda não encheu. */
const ultimaLinha = (tela: IBuffer): number => tela.baseY + tela.cursorY;

/** O lugar em que começa a linha `y` da tela. Conta a partir do fim: o começo do texto some quando o xterm enche. */
export function marcarLugar(tela: IBuffer, y: number): Lugar {
  let depois = 0;
  for (let i = y + 1; i <= ultimaLinha(tela); i++) if (!continua(tela, i)) depois++;
  let letras = 0;
  while (y > 0 && continua(tela, y)) letras += letrasEm(tela, --y);
  return { depois, letras };
}

/** A linha da tela em que esse lugar está agora. */
export function acharLugar(tela: IBuffer, lugar: Lugar): number {
  let y = ultimaLinha(tela);
  for (let faltam = lugar.depois; y > 0 && (faltam > 0 || continua(tela, y)); y--) if (!continua(tela, y)) faltam--;
  for (let letras = letrasEm(tela, y); letras <= lugar.letras && continua(tela, y + 1); letras += letrasEm(tela, y)) y++;
  return y;
}

interface Ponto { x: number; y: number }
const semEspacosNoFim = (t: string): string => t.replace(/ +$/, '');

/** O texto entre dois pontos da tela (como em term.getSelectionPosition), com cada parágrafo numa linha só. */
export function textoEntre(tela: Tela, inicio: Ponto, fim: Ponto, cols: number): string {
  let primeira = inicio.y; // da linha do texto em que a seleção começa
  while (primeira > 0 && continua(tela, primeira)) primeira--;
  let recuo = 0;
  const trechos: string[] = [];
  const apararUltimo = (): void => { trechos.push(semEspacosNoFim(trechos.pop()!)); };
  for (let y = primeira; y <= fim.y; y++) {
    const linha = tela.getLine(y);
    if (!linha) break;
    const segue = y > primeira && linha.isWrapped;
    if (!segue) recuo = recuoDe(/^ */.exec(linha.translateToString(true))![0].length, cols);
    if (y < inicio.y) continue;
    const de = y === inicio.y ? inicio.x : segue ? recuo : 0;
    const ate = y === fim.y ? fim.x : cols;
    const trecho = ate > de ? linha.translateToString(true, de, ate) : '';
    if (y > inicio.y) {
      const sobra = tela.getLine(y - 1)?.getCell(cols - 1)?.getChars();
      if (!segue) { apararUltimo(); trechos.push('\r\n'); }
      else if (sobra === ' ') { apararUltimo(); trechos.push(' '); } // quebra entre palavras
      else if (sobra === MEIO) trechos.push(trechos.pop()!.slice(0, -1)); // palavra partida
    }
    trechos.push(trecho);
  }
  return semEspacosNoFim(trechos.join(''));
}

/** O texto selecionado, para copiar. */
export function textoMarcado(term: Pick<Terminal, 'getSelection' | 'getSelectionPosition' | 'cols'> & { buffer: { active: Tela } }): string {
  const daTela = term.getSelection();
  const p = term.getSelectionPosition();
  if (!p) return daTela;
  const texto = textoEntre(term.buffer.active, p.start, p.end, term.cols);
  const letras = (t: string): string => t.replace(/\s/g, '');
  return letras(texto) === letras(daTela) ? texto : daTela; // com Alt, a seleção é um retângulo: vale a do xterm
}
