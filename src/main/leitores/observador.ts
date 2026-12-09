import { existsSync, statSync, readdirSync, createReadStream } from 'node:fs';
import { join } from 'node:path';
import chokidar from 'chokidar';
import type { FSWatcher } from 'chokidar';
import type { Evento } from '../../shared/eventos.ts';
import { interpretarLinha, pastaDeSessoes } from './claude-jsonl.ts';

interface Opcoes {
  terminalId: string;
  cwd: string;
  home?: string;
  aoEvento: (e: Evento) => void;
}

export class ObservadorSessoes {
  private opcoes: Opcoes;
  private watcher: FSWatcher | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private offsets = new Map<string, number>();
  private restos = new Map<string, string>();
  private lendo = new Map<string, Promise<void>>();
  private iniciados = new Set<string>();
  private parado = false;

  constructor(opcoes: Opcoes) {
    this.opcoes = opcoes;
  }

  iniciar(): void {
    this.parado = false;
    const pasta = pastaDeSessoes(this.opcoes.cwd, this.opcoes.home);
    if (existsSync(pasta)) {
      this.observar(pasta);
      return;
    }
    this.timer = setInterval(() => {
      if (!existsSync(pasta)) return;
      this.limparTimer();
      this.observar(pasta);
    }, 5000);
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

  private observar(pasta: string): void {
    // Histórico existente é ignorado: offset = tamanho atual.
    const percorrer = (dir: string, nivel: number): void => {
      let itens;
      try { itens = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const i of itens) {
        const p = join(dir, i.name);
        if (i.isDirectory() && nivel < 3) percorrer(p, nivel + 1);
        else if (i.isFile() && p.endsWith('.jsonl')) {
          try { this.offsets.set(p, statSync(p).size); } catch { /* sumiu */ }
        }
      }
    };
    percorrer(pasta, 0);
    const w = chokidar.watch(pasta, { ignoreInitial: true, depth: 3 });
    w.on('add', (p) => {
      if (!p.endsWith('.jsonl')) return;
      if (!this.offsets.has(p)) this.offsets.set(p, 0);
      this.ler(p);
    });
    w.on('change', (p) => {
      if (p.endsWith('.jsonl')) this.ler(p);
    });
    w.on('error', () => { /* observação é best-effort */ });
    this.watcher = w;
  }

  private ler(arquivo: string): void {
    const anterior = this.lendo.get(arquivo) ?? Promise.resolve();
    const atual = anterior.then(() => this.lerNovo(arquivo)).catch(() => {});
    this.lendo.set(arquivo, atual);
  }

  private lerNovo(arquivo: string): Promise<void> {
    return new Promise((resolve) => {
      const inicio = this.offsets.get(arquivo) ?? 0;
      let tamanho: number;
      try { tamanho = statSync(arquivo).size; } catch { resolve(); return; }
      if (tamanho < inicio) { // arquivo truncado/recriado
        this.offsets.set(arquivo, 0);
        this.restos.delete(arquivo);
        resolve();
        return;
      }
      if (tamanho === inicio) { resolve(); return; }
      const chunks: Buffer[] = [];
      const s = createReadStream(arquivo, { start: inicio, end: tamanho - 1 });
      s.on('data', (c) => chunks.push(Buffer.from(c)));
      s.on('error', () => resolve());
      s.on('end', () => {
        const buf = Buffer.concat(chunks);
        this.offsets.set(arquivo, inicio + buf.length);
        const texto = (this.restos.get(arquivo) ?? '') + buf.toString('utf8');
        const partes = texto.split('\n');
        this.restos.set(arquivo, partes.pop() ?? '');
        for (const l of partes) if (l.trim()) this.emitir(l);
        resolve();
      });
    });
  }

  private emitir(linha: string): void {
    if (this.parado) return;
    for (const e of interpretarLinha(linha, this.opcoes.terminalId)) {
      if (e.tipo === 'agente.iniciou') this.iniciados.add(e.agenteId);
      else if (e.tipo === 'agente.terminou' && !this.iniciados.has(e.agenteId)) continue;
      this.opcoes.aoEvento(e);
    }
  }
}
