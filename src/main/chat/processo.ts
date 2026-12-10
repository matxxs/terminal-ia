// Um processo do Claude, de uma conversa. Recebe perguntas, entrega os itens da resposta e avisa uma vez quando acaba.
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { Comando } from './comando.ts';
import { abrirFilho, matarArvore } from './filho.ts';
import { LeitorLinhas } from './linhas.ts';
import { interpretarLinha, linhaInterromper, linhaPergunta } from './protocolo.ts';
import type { ItemClaude } from './protocolo.ts';

export interface FimProcesso {
  /** O Claude instalado é antigo e recusou as opções do Chat. */
  opcaoDesconhecida: boolean;
  /** Última linha do stderr (só o do Codex diz): para reconhecer o motivo, nunca para mostrar. */
  aviso?: string | null;
}

export interface OpcoesProcesso {
  comando: Comando;
  pasta: string;
  aoItem: (i: ItemClaude) => void;
  aoFim: (f: FimProcesso) => void;
  /** Quanto esperar, depois de fechar a entrada, antes de matar. */
  prazoFechar?: number;
}

/** O que o serviço usa do processo; os testes do serviço põem um simulado no lugar. */
export interface ProcessoDoChat {
  readonly terminou: Promise<void>;
  perguntar(pergunta: string, contexto: string | null): void;
  interromper(): void;
  encerrar(prazo?: number): Promise<void>;
}

/** Medido: com a entrada fechada, o Claude 2.1.341 sai em uns 0,3 s e apaga os próprios temporários. */
const PRAZO_FECHAR = 2_000;
/** Depois da saída ou da morte, quanto esperar o resto da saída (um neto pode ter ficado com ela aberta). */
const PRAZO_RESTO = 1_000;

export class ProcessoClaude implements ProcessoDoChat {
  readonly terminou: Promise<void>;
  private aoFim: (f: FimProcesso) => void;
  private prazoFechar: number;
  private filho: ChildProcessWithoutNullStreams | null = null;
  private leitor: LeitorLinhas;
  private erros = '';
  private acabou = false;
  private resolver: () => void = () => {};
  private relogios: NodeJS.Timeout[] = [];
  private morte: Promise<void> | null = null;

  constructor(o: OpcoesProcesso) {
    this.aoFim = o.aoFim;
    this.prazoFechar = o.prazoFechar ?? PRAZO_FECHAR;
    this.terminou = new Promise((r) => { this.resolver = r; });
    this.leitor = new LeitorLinhas((linha) => {
      for (const i of interpretarLinha(linha)) {
        try { o.aoItem(i); } catch { /* um erro de quem recebe não derruba o main nem perde as linhas seguintes */ }
      }
    });
    try {
      const f = abrirFilho(o.comando, o.pasta);
      this.filho = f;
      f.stdout.on('data', (d: Buffer) => { if (!this.acabou) this.leitor.receber(d); });
      f.stderr.on('data', (d: Buffer) => { if (this.erros.length < 4096) this.erros += d.toString('latin1'); });
      for (const s of [f.stdout, f.stderr]) s.on('error', () => {});
      // Entrada que o Claude fechou: nenhuma pergunta chega mais, então o processo não serve.
      f.stdin.on('error', () => { void this.encerrar(); });
      f.once('error', () => { if (f.pid === undefined) this.acabar(); });
      f.once('exit', () => { this.depois(PRAZO_RESTO, () => this.acabar()); });
      f.once('close', () => this.acabar());
    } catch {
      setImmediate(() => this.acabar()); // quem criou ainda não tem a referência
    }
  }

  private depois(ms: number, fn: () => void): void {
    if (!this.acabou) this.relogios.push(setTimeout(fn, ms));
  }

  private acabar(): void {
    if (this.acabou) return;
    this.leitor.terminar();
    this.acabou = true;
    for (const r of this.relogios) clearTimeout(r);
    for (const s of [this.filho?.stdin, this.filho?.stdout, this.filho?.stderr]) s?.destroy();
    this.resolver();
    try { this.aoFim({ opcaoDesconhecida: /unknown option/i.test(this.erros) }); } catch { /* idem */ }
  }

  private escrever(linha: string): void {
    try { if (!this.acabou) this.filho?.stdin.write(linha); } catch { /* o fim do processo avisa */ }
  }

  perguntar(pergunta: string, contexto: string | null): void {
    this.escrever(linhaPergunta(pergunta, contexto));
  }

  interromper(): void {
    this.escrever(linhaInterromper(randomUUID()));
  }

  /**
   * Interrompe e fecha a entrada, que é como o Claude termina sozinho (só fechada, ele acabaria a resposta antes); se ele
   * ignorar, mata a árvore. Pode ser chamado de novo com prazo menor.
   */
  async encerrar(prazo: number = this.prazoFechar): Promise<void> {
    if (!this.acabou && this.filho) {
      if (!this.filho.stdin.writableEnded) this.interromper();
      this.filho.stdin.end();
      if (prazo <= 0) this.matar(); else this.depois(prazo, () => this.matar());
    }
    await this.terminou;
    await this.morte;
  }

  private matar(): void {
    if (this.acabou || this.morte || !this.filho) return;
    this.morte = matarArvore(this.filho);
    void this.morte.then(() => this.depois(PRAZO_RESTO, () => this.acabar())); // nunca prende quem espera
  }
}
