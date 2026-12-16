import { closeSync, fstatSync, openSync, readSync, type BigIntStats } from 'node:fs';
import { metaTerminou, VigiaFim } from './fim-sem-hook.ts';
import { abertoDentroDaRaiz } from './raiz.ts';
import { criarFormatadorTranscript, objetoDaLinha } from './transcript.ts';

// Lê o agent-<id>.jsonl de UM subagente enquanto ele cresce (o Claude escreve em blocos; o primeiro, de
// ~95 KB, chega ~46 ms antes do hook SubagentStart) e entrega o texto formatado. Só lê; nunca escreve.
// Com `aoFim`, também diz quando o subagente acabou (fim-sem-hook.ts): a vigia vive exatamente o que vive a leitura.
export interface Leitor {
  iniciar(): void;
  finalizar(): void;
  parar(): void;
  /** Chegou o SubagentStop: `aoFim` vem quando o fim se confirmar. */
  avisarFim(hora: number): void;
  /** Chegou outro SubagentStart do mesmo subagente, sem ele ter terminado. */
  recomecar(hora: number): void;
  /** O SubagentStop chegou e ainda não foi confirmado nem desmentido. */
  readonly fimAvisado: boolean;
}
export interface OpcoesLeitor {
  arquivo: string;
  /** Raiz dos projetos do Claude: o arquivo, com links resolvidos, tem de ficar sob ela quando for aberto pela primeira vez. */
  raiz: string;
  aoTexto: (texto: string) => void;
  /** O subagente acabou. Ainda falta chamar finalizar(). */
  aoFim?: () => void;
  /** Hora (ms) a partir da qual uma prova do fim vale. */
  desde?: number;
  /** Bytes já mostrados num painel anterior do mesmo subagente: este começa depois deles. */
  aPartirDe?: number;
  intervaloMetaMs?: number;
  esperaFimMs?: number;
  silencioFimMs?: number;
  intervaloMs?: number;
  esperaArquivoMs?: number;
  limiteBytes?: number;
  maxLinhaBruta?: number;
  agora?: () => number;
}

export const AVISO_TRUNCADO = '\r\n\x1b[90m[Saída longa: o painel mostra só o começo. O registro completo continua no disco.]\x1b[39m\r\n';
export const AVISO_SEM_TRANSCRIPT = '\x1b[90m[Aguardando o registro do subagente…]\x1b[39m\r\n';
export const AVISO_ABANDONADO = '\r\n\x1b[90m[Não foi possível continuar lendo este subagente.]\x1b[39m\r\n';
const BLOCO = 1024 * 1024;
const MAX_FINALIZAR = 32 * 1024 * 1024;

export class LeitorTranscript implements Leitor {
  private readonly arquivo: string;
  private readonly raiz: string;
  private readonly formatar: ReturnType<typeof criarFormatadorTranscript>;
  private readonly vigia: VigiaFim | null;
  private readonly aoTexto: (texto: string) => void;
  private readonly intervaloMs: number;
  private readonly esperaArquivoMs: number;
  private readonly limiteBytes: number;
  private readonly maxLinhaBruta: number;
  private readonly agora: () => number;
  private offset: number;
  private resto = Buffer.alloc(0);
  private pulando = false;
  private entregue = 0;
  private truncado = false;
  private avisouAusente = false;
  private visto = false;            // o arquivo já foi aberto alguma vez
  private ino: bigint | null = null;
  private criadoEm = 0;
  private abandonado = false;       // o arquivo foi trocado ou encolheu: não se lê mais (ler de novo repetiria texto)
  private iniciado = false;
  private encerrado = false;        // finalizar já rodou
  private parado = false;           // parar já rodou: nenhuma entrega depois
  private lendo = false;
  private iniciadoEm = 0;
  private readonly saida: string[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(o: OpcoesLeitor) {
    this.arquivo = o.arquivo;
    this.raiz = o.raiz;
    this.aoTexto = o.aoTexto;
    this.intervaloMs = o.intervaloMs ?? 250;
    this.esperaArquivoMs = o.esperaArquivoMs ?? 5000;
    this.limiteBytes = o.limiteBytes ?? 200 * 1024;
    this.maxLinhaBruta = o.maxLinhaBruta ?? 8 * 1024 * 1024;
    this.agora = o.agora ?? Date.now;
    this.offset = o.aPartirDe ?? 0;
    this.formatar = criarFormatadorTranscript(this.offset > 0);
    const meta = this.arquivo.replace(/\.jsonl$/, '.meta.json');
    this.vigia = !o.aoFim ? null : new VigiaFim({
      desde: o.desde ?? 0, aoFim: o.aoFim, lerRegistro: () => this.ler(MAX_FINALIZAR, false), terminou: (desde) => metaTerminou(meta, this.raiz, desde),
      intervaloMetaMs: o.intervaloMetaMs, esperaMs: o.esperaFimMs, silencioMs: o.silencioFimMs,
    });
  }

  get fimAvisado(): boolean { return this.vigia?.fimAvisado ?? false; }
  avisarFim(hora: number): void { this.vigia?.avisarFim(hora); }
  recomecar(hora: number): void { this.vigia?.recomecar(hora); }

  iniciar(): void {
    if (this.iniciado || this.encerrado || this.parado) return;
    this.iniciado = true;
    this.iniciadoEm = this.agora();
    this.timer = setInterval(() => this.ler(BLOCO, false), this.intervaloMs);
    this.timer.unref?.();
    this.vigia?.iniciar();
    this.ler(BLOCO, false);
  }

  /** Síncrono: entrega tudo o que falta (inclusive a última linha sem \n) antes de voltar. */
  finalizar(): void {
    if (this.encerrado || this.parado) return;
    this.encerrado = true;
    this.pararTimer();
    this.vigia?.parar();
    this.ler(MAX_FINALIZAR, true);
    this.descarregar(); // ler sai cedo se já truncou; o aviso pendente sai aqui
  }

  /** Nada é entregue depois daqui, nem o que já estava na fila de entrega. */
  parar(): void {
    this.parado = true;
    this.encerrado = true;
    this.pararTimer();
    this.vigia?.parar();
    this.saida.length = 0;
  }

  private pararTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Nada mais a tirar do registro: o texto passou do limite e ninguém espera as linhas que dizem se o subagente acabou. */
  private get satisfeito(): boolean { return this.truncado && (!this.vigia || this.encerrado); }

  /** Só enfileira; quem chama aoTexto é descarregar(), com o estado da leitura já fechado. */
  private emitir(texto: string): void {
    if (!texto || this.truncado) return;
    const bytes = Buffer.byteLength(texto, 'utf8');
    if (this.entregue + bytes > this.limiteBytes) {
      this.truncado = true;
      if (this.satisfeito) this.pararTimer();
      this.saida.push(AVISO_TRUNCADO);
      return;
    }
    this.entregue += bytes;
    this.saida.push(texto);
  }

  /**
   * Entrega em ordem. Pode ser chamada de dentro de aoTexto (finalizar no callback): a leitura já fechou
   * o estado antes de entregar e o que está na fila sai antes de voltar, sem repetir (shift tira da fila).
   */
  private descarregar(): void {
    while (!this.parado && this.saida.length > 0) {
      const t = this.saida.shift() as string;
      try { this.aoTexto(t); } catch { /* o consumidor não pode parar a leitura */ }
    }
  }

  private abandonar(): void {
    this.abandonado = true;
    this.pararTimer();
    this.emitir(AVISO_ABANDONADO);
  }

  private interpretar(linha: string): string {
    const o = objetoDaLinha(linha);
    if (!o) return '';
    this.vigia?.linha(o);
    if (this.truncado) return '';
    try { return this.formatar(o); } catch { return ''; } // uma linha que não formata não pode custar o resto
  }

  private ler(maximo: number, final: boolean): void {
    if (this.lendo || this.parado || this.satisfeito || this.abandonado) return;
    this.lendo = true;
    try { this.lerArquivo(maximo, final); } catch { /* erro de E/S: o próximo ciclo tenta de novo */ } finally { this.lendo = false; }
    this.descarregar();
  }

  /** O arquivo aberto é o registro deste subagente, e o mesmo das leituras anteriores? Se não for, a leitura acaba aqui. */
  private reconhecer(st: BigIntStats): boolean {
    const tamanho = Number(st.size);
    const criadoEm = Number(st.birthtimeMs);
    if (!this.visto) {
      if (!abertoDentroDaRaiz(this.arquivo, this.raiz, st.ino) || tamanho < this.offset) { this.abandonar(); return false; } // pasta virou link para fora da raiz depois da checagem do chamador
      this.visto = true; this.ino = st.ino; this.criadoEm = criadoEm;
    } else if (this.ino !== st.ino || this.criadoEm !== criadoEm || tamanho < this.offset) {
      // Outro arquivo no mesmo nome, ou o mesmo truncado: o Claude só acrescenta, então algo mexeu nele.
      // Reler do começo repetiria texto já entregue; para aqui.
      this.abandonar();
      return false;
    }
    return true;
  }

  private lerArquivo(maximo: number, final: boolean): void {
    let fd: number;
    try { fd = openSync(this.arquivo, 'r'); } catch {
      if (!this.visto && !this.avisouAusente && this.agora() - this.iniciadoEm >= this.esperaArquivoMs) {
        this.avisouAusente = true;
        this.emitir(AVISO_SEM_TRANSCRIPT);
      }
      return;
    }
    try {
      const st = fstatSync(fd, { bigint: true });
      if (!st.isFile()) return;
      if (!this.reconhecer(st)) return;
      const tamanho = Number(st.size);
      let restante = Math.min(maximo, tamanho - this.offset);
      while (restante > 0 && !this.satisfeito) {
        const buf = Buffer.alloc(Math.min(BLOCO, restante));
        const lidos = readSync(fd, buf, 0, buf.length, this.offset);
        if (lidos <= 0) break;
        this.offset += lidos;
        restante -= lidos;
        this.processar(buf.subarray(0, lidos));
      }
      if (final && !this.truncado && this.offset >= tamanho && !this.pulando && this.resto.length > 0) {
        const ultima = this.resto.toString('utf8');
        this.resto = Buffer.alloc(0);
        this.emitir(this.interpretar(ultima));
      }
    } finally { closeSync(fd); }
  }

  /** Junta as linhas de um bloco numa entrega só; perto do limite, entrega antes para o começo aparecer. */
  private processar(bloco: Buffer): void {
    let dados = this.resto.length ? Buffer.concat([this.resto, bloco]) : bloco;
    let saida = '';
    let saidaBytes = 0;
    let nl = dados.indexOf(0x0a);
    while (nl >= 0 && !this.satisfeito) {
      if (this.pulando) this.pulando = false;            // fim de uma linha grande demais: descarta
      else if (nl > this.maxLinhaBruta) this.vigia?.trabalho();
      else {
        const t = this.interpretar(dados.subarray(0, nl).toString('utf8'));
        const bytes = Buffer.byteLength(t, 'utf8');
        if (this.entregue + saidaBytes + bytes > this.limiteBytes) { this.emitir(saida); saida = ''; saidaBytes = 0; this.emitir(t); }
        else { saida += t; saidaBytes += bytes; }
      }
      dados = dados.subarray(nl + 1);
      nl = dados.indexOf(0x0a);
    }
    if (!this.pulando && dados.length > this.maxLinhaBruta) { this.pulando = true; this.vigia?.trabalho(); }
    this.resto = this.pulando || this.satisfeito ? Buffer.alloc(0) : Buffer.from(dados);
    this.emitir(saida);
  }
}
