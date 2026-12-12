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
/** Sem o sinal até aqui, o terminal aparece mesmo assim. */
export const TETO_PRONTO_MS = 15_000;
/** O processo retomado que termina até aqui sem o sinal: a conversa não existe mais. */
export const JANELA_FALHA_MS = 10_000;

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

/** A última linha com texto que a CLI escreveu, sem cores nem controles, com no máximo MAX_ULTIMA_LINHA caracteres. */
export function ultimaLinha(saida: string): string | null {
  const texto = saida
    .replace(MUDA_LINHA, '\n')
    .replace(ANDA, (_m: string, n: string) => ' '.repeat(Math.min(Number(n || '1'), 200)))
    .replace(ESCAPES, '');
  const linhas = texto.split(/\r\n|\r|\n/).map((l) => l.replace(CONTROLES, '').trim()).filter((l) => l !== '');
  const ultima = linhas.at(-1);
  return ultima === undefined ? null : ultima.slice(0, MAX_ULTIMA_LINHA);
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

/** Um por terminal retomado, do spawn até o fim. Avisa uma vez só: pronto ou falhou. */
export class SinalPronto {
  private readonly o: OpcoesSinal;
  private readonly relogio: Relogio;
  private readonly inicio: number;
  private viuTexto = false;
  private silencio: unknown = null;
  private teto: unknown = null;
  private fim: ResultadoPronto = null;
  private parado = false;

  constructor(o: OpcoesSinal) {
    this.o = o;
    this.relogio = o.relogio ?? RELOGIO_REAL;
    this.inicio = this.relogio.agora();
    this.teto = this.relogio.agendar(() => { this.teto = null; this.concluir('pronto'); }, TETO_PRONTO_MS);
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
    this.silencio = this.relogio.agendar(() => { this.silencio = null; this.silenciou(); }, SILENCIO_PRONTO_MS);
  }

  /** O 'exit' do processo chegou. */
  terminou(): void {
    if (this.fim !== null || this.parado) return;
    this.concluir(this.relogio.agora() - this.inicio <= JANELA_FALHA_MS ? 'falhou' : 'pronto');
  }

  /** A aba fechou: nada mais é avisado. */
  parar(): void {
    this.parado = true;
    this.limpar();
  }

  private silenciou(): void {
    if (this.fim !== null || this.parado) return;
    let vivo = true;
    try { vivo = this.o.processoVivo?.() ?? true; } catch { vivo = true; }
    if (vivo) this.concluir('pronto');
    // Já saiu: o 'exit' vem a seguir, e terminou() decide entre falha e pronto. O teto continua valendo.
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
 * o libuv lê o código de saída dele). Sem pid válido, ou sem permissão para consultar, conta como vivo: o 'exit' decide.
 */
export function pidVivo(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as { code?: unknown }).code === 'EPERM';
  }
}
