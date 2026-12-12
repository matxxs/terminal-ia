// Sinal de pronto da conversa retomada (terminal:pronto), conversa sumida (terminal:retomada-falhou) e a última linha que a
// CLI escreveu. O relógio é injetado: os testes não esperam de verdade.
import { MAX_ULTIMA_LINHA } from '../shared/retomada.ts';

export interface Relogio { agora(): number; agendar(fn: () => void, ms: number): unknown; cancelar(t: unknown): void }
export const RELOGIO_REAL: Relogio = {
  agora: () => Date.now(),
  agendar: (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; },
  cancelar: (t) => { clearTimeout(t as ReturnType<typeof setTimeout>); },
};

/** Silêncio depois da primeira saída com texto: a CLI acabou de redesenhar a conversa. */
export const SILENCIO_PRONTO_MS = 500;
/**
 * Sem o sinal até aqui, o terminal aparece mesmo assim. O processo retomado que termina antes do pronto, a qualquer hora,
 * é retomada que falhou (a conversa fica e a pessoa decide pelo aviso): na prática, a janela de falha vai até este teto.
 */
export const TETO_PRONTO_MS = 15_000;

// OSC (título), CSI (cores, cursor, modos), conjunto de caracteres e os escapes de dois caracteres.
const ESCAPES = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[()#][0-9A-Za-z]|\x1b[@-_]/g;
// O ConPTY muda de linha movendo o cursor (CUP, CNL, CPL) e troca espaços por "anda N colunas" (CUF).
const MUDA_LINHA = /\x1b\[[0-9;]*[HfEF]/g;
const ANDA = /\x1b\[(\d*)C/g;
const CONTROLES = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

/** Há algo além de sequências de controle (as do ConPTY ao abrir não contam como a CLI escrevendo). */
export function temTexto(dados: string): boolean {
  return /[^\s\x00-\x1f\x7f]/.test(dados.replace(ESCAPES, ''));
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
/** Oito ou mais caracteres hexadecimais (com hífens no meio): o pedaço de um código que a quebra de linha separou. */
const TRECHO_HEX = /[0-9a-f][0-9a-f-]{6,}[0-9a-f]/gi;

/**
 * A linha sem o código da conversa, que nunca vai para a tela: no lugar dele, "…". Sai o código retomado (em qualquer caixa,
 * inteiro ou o pedaço de 8 ou mais caracteres que a quebra de linha deixou) e qualquer UUID, mesmo sem saber o código.
 */
export function semConversa(linha: string, conversa: string | null): string {
  const codigo = conversa?.toLowerCase() ?? '';
  let r = linha;
  if (codigo !== '') r = r.replace(new RegExp(codigo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '…');
  r = r.replace(UUID, '…');
  return codigo === '' ? r : r.replace(TRECHO_HEX, (t) => (codigo.includes(t.toLowerCase()) ? '…' : t));
}

/**
 * A última linha com texto que a CLI escreveu, sem cores nem controles e sem o código da conversa (`conversa`, e qualquer
 * UUID), com no máximo MAX_ULTIMA_LINHA caracteres. O código sai antes do corte: nem um pedaço dele fica.
 */
export function ultimaLinha(saida: string, conversa: string | null = null): string | null {
  const texto = saida
    .replace(MUDA_LINHA, '\n')
    .replace(ANDA, (_m: string, n: string) => ' '.repeat(Math.min(Number(n || '1'), 200)))
    .replace(ESCAPES, '');
  const linhas = texto.split(/\r\n|\r|\n/).map((l) => l.replace(CONTROLES, '').trim()).filter((l) => l !== '');
  const ultima = linhas.at(-1);
  if (ultima === undefined) return null;
  const corte = semConversa(ultima, conversa).slice(0, MAX_ULTIMA_LINHA);
  return /[\uD800-\uDBFF]$/.test(corte) ? corte.slice(0, -1) : corte; // sem meio emoji no fim do corte
}

export type ResultadoPronto = 'pronto' | 'falhou' | null;
export interface OpcoesSinal {
  aoPronto: () => void;
  aoFalhou: () => void;
  /**
   * O processo ainda roda? No Windows o 'exit' do node-pty chega 1 s ou mais depois de o processo sair (ele espera a saída
   * que falta): sem esta pergunta, a CLI que recusa a conversa e sai daria o sinal de pronto antes do 'exit'.
   */
  processoVivo?: () => boolean;
  relogio?: Relogio;
}

/**
 * Um por terminal retomado, do spawn até o fim. Avisa uma vez só: pronto (silêncio depois da primeira saída com texto, ou o
 * teto) ou falhou (o processo terminou antes do pronto, a qualquer hora).
 */
export class SinalPronto {
  private readonly o: OpcoesSinal;
  private readonly relogio: Relogio;
  private viuTexto = false;
  private silencio: unknown = null;
  private teto: unknown = null;
  private fim: ResultadoPronto = null;
  private parado = false;

  constructor(o: OpcoesSinal) {
    this.o = o;
    this.relogio = o.relogio ?? RELOGIO_REAL;
    this.teto = this.relogio.agendar(() => { this.teto = null; this.prontoSeVivo(); }, TETO_PRONTO_MS);
  }

  get resultado(): ResultadoPronto { return this.fim; }

  /** Cada pedaço da saída do processo. */
  saida(dados: string): void {
    if (this.fim !== null || this.parado) return;
    if (!this.viuTexto) {
      if (!temTexto(dados)) return;
      this.viuTexto = true;
    }
    if (this.silencio !== null) this.relogio.cancelar(this.silencio);
    this.silencio = this.relogio.agendar(() => { this.silencio = null; this.prontoSeVivo(); }, SILENCIO_PRONTO_MS);
  }

  /**
   * O 'exit' do processo chegou. Antes do pronto, a qualquer hora, é retomada que falhou: uma conversa longa que cai aos 12 s
   * não pode ser apagada. Depois do pronto não muda nada.
   */
  terminou(): void {
    if (this.fim !== null || this.parado) return;
    this.concluir('falhou');
  }

  /** A aba fechou: nada mais é avisado. */
  parar(): void {
    this.parado = true;
    this.limpar();
  }

  /** Fim do silêncio ou o teto: pronto, se o processo ainda roda. */
  private prontoSeVivo(): void {
    if (this.fim !== null || this.parado) return;
    let vivo = true;
    try { vivo = this.o.processoVivo?.() ?? true; } catch { vivo = true; }
    if (vivo) this.concluir('pronto');
    // Já saiu: o 'exit' vem a seguir (no Windows, 1 s ou mais depois) e terminou() dá a falha. Vale também no teto: o
    // processo que caiu pouco antes dos 15 s terminou antes do pronto.
  }

  private limpar(): void {
    if (this.silencio !== null) this.relogio.cancelar(this.silencio);
    if (this.teto !== null) this.relogio.cancelar(this.teto);
    this.silencio = null;
    this.teto = null;
  }

  private concluir(r: 'pronto' | 'falhou'): void {
    if (this.fim !== null || this.parado) return;
    this.fim = r;
    this.limpar();
    try {
      if (r === 'pronto') this.o.aoPronto(); else this.o.aoFalhou();
    } catch { /* quem ouve nunca derruba o main */ }
  }
}

/**
 * Pergunta ao sistema se o processo existe. process.kill com o sinal 0 só consulta: nenhum processo é encerrado (no Windows,
 * o libuv lê o código de saída dele). Só ESRCH ("não existe") conta como morto. Sem pid válido (o node-pty no Windows tem
 * pid 0 até o ConPTY conectar) ou com qualquer outro erro da consulta, conta como vivo: o 'exit' decide.
 */
export function pidVivo(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as { code?: unknown }).code !== 'ESRCH';
  }
}
