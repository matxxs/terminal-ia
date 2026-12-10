import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { abertoDentroDaRaiz } from './raiz.ts';
import { linhaDeInterrupcao, linhaDeTrabalho, type ObjetoLinha } from './transcript.ts';

// Quando um subagente acabou de verdade. O SubagentStop não basta: o Esc em primeiro plano, o TaskStop e o erro final da API
// não o disparam, e um hook da pessoa pode bloquear o fim depois dele. As provas são o agent-<id>.meta.json e a linha de
// interrupção do registro (medidas no Claude 2.1.341 e 2.1.345), e só valem se forem mais novas que o último SubagentStart.
// Na dúvida o painel fica: fechar tarde é melhor que fechar com o subagente trabalhando. Silêncio, sozinho, nunca é o fim.

const MAX_META = 64 * 1024; // o real tem menos de 1 KB

/** O arquivo meta diz que a execução que começou em `desde` acabou. Ausente, pela metade, grande ou fora da raiz: não diz. */
export function metaTerminou(arquivo: string, raiz: string, desde: number): boolean {
  let fd: number;
  try { fd = openSync(arquivo, 'r'); } catch { return false; } // ainda não existe, ou está sendo trocado
  try {
    const st = fstatSync(fd, { bigint: true });
    if (!st.isFile() || st.size === 0n || st.size > BigInt(MAX_META) || Number(st.mtimeNs) / 1e6 < desde) return false;
    if (!abertoDentroDaRaiz(arquivo, raiz, st.ino)) return false;
    const buf = Buffer.alloc(Number(st.size));
    const o: unknown = JSON.parse(buf.toString('utf8', 0, readSync(fd, buf, 0, buf.length, 0)));
    if (!o || typeof o !== 'object') return false;
    const m = o as { finished?: unknown; stoppedByUser?: unknown };
    return m.finished === true || m.stoppedByUser === true;
  } catch { return false; } finally { closeSync(fd); }
}

export interface OpcoesVigia {
  /** Hora (ms) a partir da qual uma prova vale: a do último SubagentStart. */
  desde: number;
  /** Confere o arquivo meta. */
  terminou: (desde: number) => boolean;
  /** Lê agora o que falta do registro; cada linha volta por `linha`. */
  lerRegistro: () => void;
  /** Acabou. Chamado uma vez; depois disso a vigia está parada. */
  aoFim: () => void;
  intervaloMetaMs?: number;
  esperaMs?: number;
  silencioMs?: number;
}

/** Depois do SubagentStop o `finished` chega em 25 a 93 ms: por 1 s a conferência é mais frequente. */
const RAPIDAS = 10;

export class VigiaFim {
  private readonly o: OpcoesVigia;
  private readonly intervaloMeta: number;
  private readonly espera: number;
  private readonly silencioMs: number;
  private desde: number;
  private ativa = false;
  private parada = false;
  private conferencia: ReturnType<typeof setTimeout> | null = null;
  private interrupcao: ReturnType<typeof setTimeout> | null = null; // a linha apareceu: espera para ver se o trabalho continua
  private silencio: ReturnType<typeof setTimeout> | null = null;    // SubagentStop sem finished: conta o tempo sem linha nova
  private aviso: number | null = null;                              // hora do SubagentStop à espera de confirmação
  private rapidas = 0;
  private metaVisto = false;                                        // a última conferência disse que acabou, e nada mudou desde então
  private ultima: { deUsuario: boolean; hora: number } | null = null; // última mensagem do registro

  constructor(o: OpcoesVigia) {
    this.o = o;
    this.desde = o.desde;
    this.intervaloMeta = o.intervaloMetaMs ?? 1000;
    this.espera = o.esperaMs ?? 1000;
    this.silencioMs = o.silencioMs ?? 10_000;
  }

  get fimAvisado(): boolean { return this.aviso !== null; }

  iniciar(): void {
    if (this.ativa || this.parada) return;
    this.ativa = true;
    this.agendar();
  }

  parar(): void {
    this.parada = true;
    this.cancelar();
    if (this.conferencia) clearTimeout(this.conferencia);
    this.conferencia = null;
  }

  /** Outro SubagentStart do mesmo id: segue trabalhando, e o que está no disco é da execução anterior. */
  recomecar(desde: number): void {
    this.desde = Math.max(this.desde, desde);
    this.cancelar();
    this.ultima = null;
  }

  /** Chegou o SubagentStop. */
  avisarFim(hora: number): void {
    if (this.parada) return;
    this.cancelarAviso();
    this.o.lerRegistro(); // primeiro o que já estava escrito: isso não é trabalho novo
    if (this.parada || (this.ultima && this.depoisDe(hora, this.ultima))) return;
    this.aviso = hora;
    this.rapidas = RAPIDAS;
    this.armarSilencio();
    this.conferir();
  }

  /** Cada linha do registro, na ordem. Só anota e arma esperas: quem chama ainda está no meio da leitura. */
  linha(o: ObjetoLinha): void {
    if (this.parada) return;
    if (this.aviso !== null) this.armarSilencio();
    const hora = typeof o.timestamp === 'string' ? Date.parse(o.timestamp) : NaN;
    if (linhaDeTrabalho(o)) this.trabalho(o.type === 'user', hora);
    else if (linhaDeInterrupcao(o) && hora >= this.desde) this.interrupcao ??= this.temporizador(this.espera, () => this.confirmarInterrupcao());
  }

  /** Mensagem nova no registro (também a que é grande demais para ser lida). */
  trabalho(deUsuario = true, hora = NaN): void {
    this.ultima = { deUsuario, hora };
    this.metaVisto = false;
    if (this.interrupcao) clearTimeout(this.interrupcao);
    this.interrupcao = null;
    if (this.aviso !== null && this.depoisDe(this.aviso, this.ultima)) this.cancelarAviso();
  }

  /**
   * O fim foi bloqueado: o texto do hook volta como mensagem de usuário, que o subagente ainda vai responder. Só a hora não
   * basta: essa mensagem foi medida 9 ms depois do SubagentStop, e o nosso hook pode demorar mais que isso para anotar a dele.
   */
  private depoisDe(aviso: number, m: { deUsuario: boolean; hora: number }): boolean {
    return m.deUsuario || !(m.hora < aviso);
  }

  private conferir(): void {
    if (this.conferencia) clearTimeout(this.conferencia);
    this.conferencia = null;
    if (this.o.terminou(this.desde)) {
      const jaVisto = this.metaVisto;
      this.metaVisto = true;
      this.o.lerRegistro(); // trabalho que ainda não tinha sido lido desfaz metaVisto
      if (this.parada) return;
      if (this.aviso !== null || (jaVisto && this.metaVisto)) { this.encerrar(); return; }
      this.metaVisto = true;
    } else this.metaVisto = false;
    this.agendar();
  }

  private agendar(): void {
    const rapida = this.aviso !== null && this.rapidas-- > 0;
    this.conferencia = this.temporizador(rapida ? this.intervaloMeta / RAPIDAS : this.intervaloMeta, () => this.conferir());
  }

  private confirmarInterrupcao(): void {
    this.o.lerRegistro();
    if (this.interrupcao && !this.parada) this.encerrar();
  }

  private armarSilencio(): void {
    if (this.silencio) clearTimeout(this.silencio);
    const esta = this.temporizador(this.silencioMs, () => {
      this.o.lerRegistro();
      if (this.silencio === esta && !this.parada) this.encerrar(); // uma linha nova teria armado outra espera
    });
    this.silencio = esta;
  }

  private cancelarAviso(): void {
    this.aviso = null;
    if (this.silencio) clearTimeout(this.silencio);
    this.silencio = null;
  }

  private cancelar(): void {
    this.cancelarAviso();
    this.metaVisto = false;
    if (this.interrupcao) clearTimeout(this.interrupcao);
    this.interrupcao = null;
  }

  private encerrar(): void {
    this.parar();
    this.o.aoFim();
  }

  private temporizador(ms: number, fn: () => void): ReturnType<typeof setTimeout> {
    const t = setTimeout(fn, ms);
    t.unref?.();
    return t;
  }
}
