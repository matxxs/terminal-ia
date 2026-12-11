// Um processo do Codex: uma pergunta só. Ele lê a entrada até o fim, responde e sai. Parar é matar a árvore pelo próprio
// filho: o Codex não tem comando de interromper, e o que ainda não entregou se perde (ele não manda pedaços).
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { abrirFilho, matarArvore } from './filho.ts';
import { LeitorLinhas } from './linhas.ts';
import type { FimProcesso, OpcoesProcesso, ProcessoDoChat } from './processo.ts';
import { semEmojiPartido } from './protocolo.ts';
import { interpretarLinhaCodex } from './protocolo-codex.ts';
import type { ItemCodex } from './protocolo-codex.ts';

export interface OpcoesProcessoCodex extends Omit<OpcoesProcesso, 'aoItem'> {
  aoItem: (i: ItemCodex) => void;
}

/** Depois da resposta, ele sai sozinho em pouco tempo; se não sair, morre. */
const PRAZO_FECHAR = 2_000;
/** Depois da saída ou da morte, quanto esperar o resto da saída (um neto pode ter ficado com ela aberta). */
const PRAZO_RESTO = 1_000;
/** O que ele diz quando não conhece uma opção (versão que não é a medida). */
const OPCAO_DESCONHECIDA = /unexpected argument|unknown (feature|option|flag)|unrecognized (option|argument)|invalid value .*--disable/i;

export class ProcessoCodex implements ProcessoDoChat {
  readonly terminou: Promise<void>;
  private aoFim: (f: FimProcesso) => void;
  private prazoFechar: number;
  private filho: ChildProcessWithoutNullStreams | null = null;
  private leitor: LeitorLinhas;
  private erros = '';
  private perguntou = false;
  private acabou = false;
  private resolver: () => void = () => {};
  private relogios: NodeJS.Timeout[] = [];
  private morte: Promise<void> | null = null;

  constructor(o: OpcoesProcessoCodex) {
    this.aoFim = o.aoFim;
    this.prazoFechar = o.prazoFechar ?? PRAZO_FECHAR;
    this.terminou = new Promise((r) => { this.resolver = r; });
    this.leitor = new LeitorLinhas((linha) => {
      for (const i of interpretarLinhaCodex(linha)) {
        try { o.aoItem(i); } catch { /* um erro de quem recebe não derruba o main nem perde as linhas seguintes */ }
      }
    });
    try {
      const f = abrirFilho(o.comando, o.pasta);
      this.filho = f;
      f.stdout.on('data', (d: Buffer) => { if (!this.acabou) this.leitor.receber(d); });
      f.stderr.on('data', (d: Buffer) => { if (this.erros.length < 4096) this.erros += d.toString('utf8'); });
      for (const s of [f.stdout, f.stderr]) s.on('error', () => {});
      f.stdin.on('error', () => { /* saiu antes de ler tudo: o fim do processo avisa */ });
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
    const ultima = this.erros.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '').at(-1) ?? null;
    try { this.aoFim({ opcaoDesconhecida: OPCAO_DESCONHECIDA.test(this.erros), aviso: ultima }); } catch { /* idem */ }
  }

  /** O contexto e a pergunta num texto só, e a entrada fecha: é assim que ele sabe que a pergunta acabou. Só a primeira vale. */
  perguntar(pergunta: string, contexto: string | null): void {
    if (this.perguntou || this.acabou || !this.filho) return;
    this.perguntou = true;
    try { this.filho.stdin.end(semEmojiPartido((contexto ?? '') + pergunta), 'utf8'); } catch { /* o fim do processo avisa */ }
  }

  interromper(): void {
    this.matar();
  }

  async encerrar(prazo: number = this.prazoFechar): Promise<void> {
    if (!this.acabou && this.filho) {
      if (!this.filho.stdin.writableEnded) this.filho.stdin.end();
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
