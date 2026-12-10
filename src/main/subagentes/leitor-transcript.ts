import { closeSync, fstatSync, lstatSync, openSync, readSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { criarFormatadorTranscript } from './transcript.ts';

// Lê o agent-<id>.jsonl de UM subagente enquanto ele cresce (o Claude escreve em blocos; o primeiro, de
// ~95 KB, chega ~46 ms antes do hook SubagentStart) e entrega o texto formatado. Só lê; nunca escreve.
export interface Leitor { iniciar(): void; finalizar(): void; parar(): void }
export interface OpcoesLeitor {
  arquivo: string;
  /** Raiz dos projetos do Claude: o arquivo, com links resolvidos, tem de ficar sob ela quando for aberto pela primeira vez. */
  raiz: string;
  aoTexto: (texto: string) => void;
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

/**
 * Caminho real de `arquivo` se ele (com todos os links simbólicos e junções resolvidos) fica sob a raiz real;
 * senão null. O arquivo pode ainda não existir: resolve-se o ancestral mais próximo que existe.
 */
export function caminhoRealDentroDaRaiz(arquivo: string, raiz: string): string | null {
  let realRaiz: string;
  try { realRaiz = realpathSync(raiz); } catch { return null; }
  let atual = path.resolve(arquivo);
  const resto: string[] = [];
  let real: string;
  for (;;) {
    try { real = realpathSync(atual); break; } catch (e) {
      const codigo = (e as NodeJS.ErrnoException).code;
      if (codigo !== 'ENOENT' && codigo !== 'ENOTDIR') return null;
      // Existe mas não resolve (link pendurado): pode passar a apontar para fora depois.
      try { lstatSync(atual); return null; } catch { /* não existe mesmo */ }
      const pai = path.dirname(atual);
      if (pai === atual) return null;
      resto.unshift(path.basename(atual));
      atual = pai;
    }
  }
  const final = path.join(real, ...resto);
  const rel = path.relative(realRaiz, final);
  // path.relative compara em minúsculas no Windows; o sinal Kelvin (U+212A) vira "k" e enganaria. Exige também maiúsculas.
  const prefixo = final.slice(0, realRaiz.length);
  if (process.platform === 'win32' ? prefixo.toLowerCase() !== realRaiz.toLowerCase() || prefixo.toUpperCase() !== realRaiz.toUpperCase() : prefixo !== realRaiz) return null;
  if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) return null;
  return final;
}

export class LeitorTranscript implements Leitor {
  private readonly arquivo: string;
  private readonly raiz: string;
  private readonly formatar = criarFormatadorTranscript();
  private readonly aoTexto: (texto: string) => void;
  private readonly intervaloMs: number;
  private readonly esperaArquivoMs: number;
  private readonly limiteBytes: number;
  private readonly maxLinhaBruta: number;
  private readonly agora: () => number;
  private offset = 0;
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
  }

  iniciar(): void {
    if (this.iniciado || this.encerrado || this.parado) return;
    this.iniciado = true;
    this.iniciadoEm = this.agora();
    this.timer = setInterval(() => this.ler(BLOCO, false), this.intervaloMs);
    this.timer.unref?.();
    this.ler(BLOCO, false);
  }

  /** Síncrono: entrega tudo o que falta (inclusive a última linha sem \n) antes de voltar. */
  finalizar(): void {
    if (this.encerrado || this.parado) return;
    this.encerrado = true;
    this.pararTimer();
    this.ler(MAX_FINALIZAR, true);
    this.descarregar(); // ler sai cedo se já truncou; o aviso pendente sai aqui
  }

  /** Nada é entregue depois daqui, nem o que já estava na fila de entrega. */
  parar(): void {
    this.parado = true;
    this.encerrado = true;
    this.pararTimer();
    this.saida.length = 0;
  }

  private pararTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Só enfileira; quem chama aoTexto é descarregar(), com o estado da leitura já fechado. */
  private emitir(texto: string): void {
    if (!texto || this.truncado) return;
    const bytes = Buffer.byteLength(texto, 'utf8');
    if (this.entregue + bytes > this.limiteBytes) {
      this.truncado = true;
      this.pararTimer();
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

  /** Primeira abertura: o arquivo aberto é o mesmo que o caminho real, e esse caminho fica sob a raiz. */
  private dentroDaRaiz(ino: bigint): boolean {
    const real = caminhoRealDentroDaRaiz(this.arquivo, this.raiz);
    if (!real) return false;
    try { return statSync(real, { bigint: true }).ino === ino; } catch { return false; }
  }

  private formatarSeguro(linha: string): string {
    try { return this.formatar(linha); } catch { return ''; } // uma linha que não formata não pode custar o resto
  }

  private ler(maximo: number, final: boolean): void {
    if (this.lendo || this.parado || this.truncado || this.abandonado) return;
    this.lendo = true;
    try { this.lerArquivo(maximo, final); } catch { /* erro de E/S: o próximo ciclo tenta de novo */ } finally { this.lendo = false; }
    this.descarregar();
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
      const tamanho = Number(st.size);
      const criadoEm = Number(st.birthtimeMs);
      if (!this.visto) {
        if (!this.dentroDaRaiz(st.ino)) { this.abandonar(); return; } // pasta virou link para fora da raiz depois da checagem do chamador
        this.visto = true; this.ino = st.ino; this.criadoEm = criadoEm;
      } else if (this.ino !== st.ino || this.criadoEm !== criadoEm || tamanho < this.offset) {
        // Outro arquivo no mesmo nome, ou o mesmo truncado: o Claude só acrescenta, então algo mexeu nele.
        // Reler do começo repetiria texto já entregue; para aqui.
        this.abandonar();
        return;
      }
      let restante = Math.min(maximo, tamanho - this.offset);
      while (restante > 0 && !this.truncado) {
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
        this.emitir(this.formatarSeguro(ultima));
      }
    } finally { closeSync(fd); }
  }

  /** Junta as linhas de um bloco numa entrega só; perto do limite, entrega antes para o começo aparecer. */
  private processar(bloco: Buffer): void {
    let dados = this.resto.length ? Buffer.concat([this.resto, bloco]) : bloco;
    let saida = '';
    let saidaBytes = 0;
    let nl = dados.indexOf(0x0a);
    while (nl >= 0 && !this.truncado) {
      if (this.pulando) this.pulando = false;            // fim de uma linha grande demais: descarta
      else if (nl <= this.maxLinhaBruta) {
        const t = this.formatarSeguro(dados.subarray(0, nl).toString('utf8'));
        const bytes = Buffer.byteLength(t, 'utf8');
        if (this.entregue + saidaBytes + bytes > this.limiteBytes) { this.emitir(saida); saida = ''; saidaBytes = 0; this.emitir(t); }
        else { saida += t; saidaBytes += bytes; }
      }
      dados = dados.subarray(nl + 1);
      nl = dados.indexOf(0x0a);
    }
    if (!this.pulando && dados.length > this.maxLinhaBruta) this.pulando = true;
    this.resto = this.pulando || this.truncado ? Buffer.alloc(0) : Buffer.from(dados);
    this.emitir(saida);
  }
}
