import { existsSync, statSync, readdirSync, createReadStream } from 'node:fs';
import { join } from 'node:path';
import chokidar from 'chokidar';
import type { FSWatcher } from 'chokidar';
import type { Evento } from '../../shared/eventos.ts';
import { pastaProjetoClaude } from '../subagentes/transcript.ts';
import { interpretarLinha } from './claude-jsonl.ts';

interface Opcoes {
  terminalId: string;
  cwd: string;
  /** Onde a conta deste terminal guarda as conversas (raizProjetosClaude). */
  raiz: string;
  aoEvento: (e: Evento) => void;
  intervaloMs?: number; // espera pela pasta de sessões (padrão 5000)
}

export class ObservadorSessoes {
  private opcoes: Opcoes;
  private watcher: FSWatcher | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private offsets = new Map<string, number>();
  private restos = new Map<string, Buffer>();
  private lendo = new Map<string, Promise<void>>();
  private iniciados = new Set<string>();
  private parado = false;
  private inicioEm = 0;

  constructor(opcoes: Opcoes) {
    this.opcoes = opcoes;
  }

  iniciar(): void {
    if (this.watcher || this.timer) return;
    this.parado = false;
    this.inicioEm = Date.now();
    const pasta = pastaProjetoClaude(this.opcoes.raiz, this.opcoes.cwd);
    if (existsSync(pasta)) {
      this.observar(pasta, true);
      return;
    }
    this.timer = setInterval(() => {
      // Exceção num timer derrubaria o main: falha aqui só adia a observação para a próxima volta.
      try {
        if (this.parado || !existsSync(pasta)) return;
        this.observar(pasta, false);
        this.limparTimer();
      } catch {
        /* tenta de novo na próxima volta */
      }
    }, this.opcoes.intervaloMs ?? 5000);
  }

  async parar(): Promise<void> {
    this.parado = true;
    this.limparTimer();
    const w = this.watcher;
    this.watcher = null;
    if (w) await w.close();
  }

  private limparTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private varrer(dir: string, nivel: number, historico: boolean): void {
    let itens;
    try { itens = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const i of itens) {
      const p = join(dir, i.name);
      if (i.isDirectory() && nivel < 3) this.varrer(p, nivel + 1, historico);
      else if (i.isFile() && p.endsWith('.jsonl')) {
        if (historico) {
          try { this.offsets.set(p, statSync(p).size); } catch { /* sumiu */ }
        } else {
          if (!this.offsets.has(p)) this.offsets.set(p, 0);
          this.ler(p);
        }
      }
    }
  }

  private observar(pasta: string, historico: boolean): void {
    // Histórico só existe se a pasta já estava lá no iniciar(); senão tudo é novo.
    this.varrer(pasta, 0, historico);
    const w = chokidar.watch(pasta, { ignoreInitial: false, depth: 3 });
    w.on('add', (p) => {
      if (!p.endsWith('.jsonl')) return;
      if (!this.offsets.has(p)) this.offsets.set(p, 0);
      this.ler(p);
    });
    w.on('change', (p) => {
      if (!p.endsWith('.jsonl')) return;
      if (!this.offsets.has(p)) {
        try {
          const st = statSync(p);
          this.offsets.set(p, st.birthtimeMs > this.inicioEm ? 0 : st.size);
        } catch { return; }
      }
      this.ler(p);
    });
    w.on('error', () => { /* observação é best-effort */ });
    this.watcher = w;
  }

  private ler(arquivo: string): void {
    const anterior = this.lendo.get(arquivo) ?? Promise.resolve();
    this.lendo.set(arquivo, anterior.then(() => this.lerNovo(arquivo)).catch(() => {}));
  }

  private lerNovo(arquivo: string): Promise<void> {
    return new Promise((resolve) => {
      let inicio = this.offsets.get(arquivo) ?? 0;
      let tamanho: number;
      try { tamanho = statSync(arquivo).size; } catch { resolve(); return; }
      if (tamanho < inicio) { // arquivo truncado/recriado
        inicio = 0;
        this.offsets.set(arquivo, 0);
        this.restos.delete(arquivo);
      }
      if (tamanho === inicio) { resolve(); return; }
      let lido = inicio;
      const s = createReadStream(arquivo, { start: inicio, end: tamanho - 1 });
      s.on('data', (c) => {
        try {
          const chunk = c as Buffer;
          lido += chunk.length;
          this.offsets.set(arquivo, lido);
          const resto = this.restos.get(arquivo);
          const buf = resto && resto.length ? Buffer.concat([resto, chunk]) : chunk;
          const fim = buf.lastIndexOf(0x0a);
          this.restos.set(arquivo, Buffer.from(buf.subarray(fim + 1)));
          if (fim < 0) return;
          for (const l of buf.subarray(0, fim).toString('utf8').split('\n')) {
            if (l.trim()) this.emitir(l);
          }
        } catch { /* nunca derruba o processo */ }
      });
      s.on('error', () => resolve());
      s.on('end', () => resolve());
      s.on('close', () => resolve());
    });
  }

  private emitir(linha: string): void {
    if (this.parado) return;
    for (const e of interpretarLinha(linha, this.opcoes.terminalId)) {
      if (e.tipo === 'agente.iniciou') this.iniciados.add(e.agenteId);
      else if (e.tipo === 'agente.terminou' && !this.iniciados.has(e.agenteId)) continue;
      try { this.opcoes.aoEvento(e); } catch { /* destino pode ter sido destruído */ }
    }
  }
}
