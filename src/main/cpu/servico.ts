import { calcularCpu } from './calculo.ts';
import type { Membros, Raiz, Snapshot } from './calculo.ts';
import type { Leitor } from './leitor-processos.ts';
import type { MedidaCpu } from '../../shared/api.ts';

/** Tudo o que o serviço usa de fora vem por aqui: nos testes entram um leitor e um relógio de mentira (sem Electron, sem processo). */
export interface DepsServico {
  criarLeitor(): Leitor;
  /** Terminais vivos e o pid raiz de cada um. */
  terminais(): Raiz[];
  janelaVisivel(): boolean;
  aoMedir(m: MedidaCpu): void;
  nucleos: number;
  /** Agenda `fn` daqui a `ms`; devolve o cancelamento. */
  agendar(fn: () => void, ms: number): () => void;
  intervaloMs?: number;
  /** Espera antes de cada nova tentativa depois de uma falha; esgotadas, a medição fica "indisponível". */
  atrasosMs?: number[];
}

export const INTERVALO_PADRAO_MS = 3000;
/** Valores seguidos que provam que o auxiliar voltou a funcionar (cerca de 30 s). */
export const VALORES_PARA_ZERAR = 10;
export const ATRASOS_PADRAO_MS = [1000, 3000, 9000];

/**
 * Mede o CPU dos terminais enquanto a opção está ligada, há terminal vivo e a janela está visível. Fora disso o auxiliar é
 * encerrado. Uma leitura por vez; o primeiro valor sai na segunda leitura. Falha do auxiliar nunca chega aos terminais.
 */
export class ServicoCpu {
  private ligado = false;
  private indisponivel = false;
  private encerrado = false;
  private leitor: Leitor | null = null;
  private lendo = false;
  private anterior: Snapshot | null = null;
  private membros: Membros | undefined;
  private falhas = 0;
  /** Valores seguidos desde a última falha: só uma sequência longa prova que o auxiliar voltou a funcionar. */
  private valoresSeguidos = 0;
  /** Muda a cada pausa: o que uma leitura antiga traz depois da pausa é descartado. */
  private geracao = 0;
  private cancelar: (() => void) | null = null;
  private readonly intervalo: number;
  private readonly atrasos: number[];

  private readonly d: DepsServico;

  constructor(d: DepsServico) {
    this.d = d;
    this.intervalo = d.intervaloMs ?? INTERVALO_PADRAO_MS;
    this.atrasos = d.atrasosMs ?? ATRASOS_PADRAO_MS;
  }

  /** Liga ou desliga. Desligar e ligar de novo reabre a tentativa depois de "indisponível". */
  ligar(ligar: boolean): void {
    if (this.encerrado) return;
    if (ligar) {
      if (this.ligado) { this.reavaliar(); return; }
      this.ligado = true;
      this.indisponivel = false;
      this.falhas = 0;
      this.reavaliar();
      return;
    }
    this.ligado = false;
    this.pausar();
    this.cancelarTimer();
  }

  /** Reavalia as condições na hora (a janela foi ocultada, um terminal abriu...); sem isto o serviço reavalia a cada 3 s. */
  reavaliar(): void {
    if (this.encerrado) return;
    if (!this.ligado || this.indisponivel) { this.pausar(); this.cancelarTimer(); return; }
    if (!this.podeMedir()) {
      this.pausar();
      this.agendarPasso(this.intervalo);
      return;
    }
    if (!this.cancelar && !this.lendo) this.agendarPasso(0);
  }

  /** Fim do app: encerra o auxiliar e nunca mais mede. */
  parar(): void {
    this.encerrado = true;
    this.ligado = false;
    this.pausar();
    this.cancelarTimer();
  }

  private podeMedir(): boolean {
    try {
      return this.d.janelaVisivel() && this.d.terminais().length > 0;
    } catch {
      return false;
    }
  }

  private agendarPasso(ms: number): void {
    this.cancelarTimer();
    this.cancelar = this.d.agendar(() => { this.cancelar = null; this.passo(); }, ms);
  }

  private cancelarTimer(): void {
    const c = this.cancelar;
    this.cancelar = null;
    if (c) { try { c(); } catch { /* ignora */ } }
  }

  /** Para de medir e esquece o que tinha: ao retomar, o primeiro valor vem na segunda leitura nova. */
  private pausar(): void {
    this.geracao++;
    this.lendo = false;
    this.descartarLeitor();
    this.falhas = 0;
    this.valoresSeguidos = 0;
  }

  private descartarLeitor(): void {
    const l = this.leitor;
    this.leitor = null;
    this.anterior = null;
    this.membros = undefined;
    if (l) { try { l.parar(); } catch { /* ignora */ } }
  }

  private passo(): void {
    if (this.encerrado || !this.ligado || this.indisponivel || this.lendo) return;
    if (!this.podeMedir()) {
      this.pausar();
      this.agendarPasso(this.intervalo); // vigia: olha de novo daqui a pouco
      return;
    }
    this.medir();
  }

  private medir(): void {
    const geracao = this.geracao;
    this.lendo = true;
    let leitura: Promise<Snapshot>;
    try {
      this.leitor ??= this.d.criarLeitor();
      leitura = this.leitor.ler();
    } catch (e) {
      leitura = Promise.reject(e instanceof Error ? e : new Error('Falha ao iniciar a leitura.'));
    }
    leitura.then((snap) => {
      if (geracao !== this.geracao) return;
      this.lendo = false;
      this.processar(snap);
      this.agendarPasso(this.intervalo);
    }, () => {
      if (geracao !== this.geracao) return;
      this.lendo = false;
      this.falhar();
    });
  }

  private falhar(): void {
    this.descartarLeitor();
    this.falhas++;
    this.valoresSeguidos = 0;
    const espera = this.atrasos[this.falhas - 1];
    if (espera === undefined) {
      this.indisponivel = true;
      this.emitir({ disponivel: false });
      return;
    }
    this.agendarPasso(espera);
  }

  private processar(atual: Snapshot): void {
    const anterior = this.anterior;
    if (!anterior) { this.anterior = atual; return; }
    let raizes: Raiz[] = [];
    try { raizes = this.d.terminais(); } catch { /* sem lista: só zeros */ }
    const r = calcularCpu(anterior, atual, raizes, this.d.nucleos, this.membros);
    if (r) {
      // Só uma sequência de valores zera as falhas: um auxiliar que dá um ou poucos valores e morre não reinicia para sempre.
      if (++this.valoresSeguidos >= VALORES_PARA_ZERAR) this.falhas = 0;
      this.membros = r.membros;
      this.anterior = atual;
      const porTerminal: Record<string, number> = {};
      for (const [id, v] of Object.entries(r.cpu)) porTerminal[id] = Math.round(v * 10) / 10;
      this.emitir({ disponivel: true, porTerminal });
    } else if (!(atual.instante > anterior.instante)) {
      this.anterior = atual; // o relógio do auxiliar voltou: a leitura antiga não serve mais de base
    } // senão o intervalo foi curto demais: mantém a base e mede na próxima, com intervalo maior
  }

  private emitir(m: MedidaCpu): void {
    try { this.d.aoMedir(m); } catch { /* a janela pode estar fechando */ }
  }
}
