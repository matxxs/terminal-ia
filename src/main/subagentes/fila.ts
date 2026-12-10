import { closeSync, fstatSync, mkdirSync, openSync, readdirSync, readSync, rmSync, watch, type FSWatcher } from 'node:fs';
import path from 'node:path';
import { ID_AGENTE, ID_SESSAO, ID_TERMINAL, tipoDeAgenteValido } from '../../shared/eventos.ts';
import type { SinalSubagente } from './sinais.ts';

// Lê <userData>/hooks/fila/<terminalId>.jsonl, escrita pelo hook.cjs, e converte cada linha em SinalSubagente.
// Leitura síncrona por offset (as linhas são pequenas), fs.watch para reagir rápido e varredura periódica
// porque fs.watch no Windows pode perder eventos.
export type ResultadoFila =
  | { tipo: 'sinal'; sinal: SinalSubagente }
  | { tipo: 'ignorado' }
  | { tipo: 'invalido'; motivo: string };

const MAX_LINHA = 64 * 1024;
const MAX_POR_LEITURA = 1024 * 1024;
const MAX_CAMINHO = 4096;
const invalido = (motivo: string): ResultadoFila => ({ tipo: 'invalido', motivo });

export function interpretarLinhaFila(linha: string, idArquivo: string): ResultadoFila {
  let o: unknown;
  try { o = JSON.parse(linha); } catch { return invalido('json'); }
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return invalido('objeto');
  const r = o as Record<string, unknown>;
  if (typeof r.ts !== 'number' || !Number.isFinite(r.ts)) return invalido('ts');
  const ts = r.ts;
  if (typeof r.session_id !== 'string' || !ID_SESSAO.test(r.session_id)) return invalido('session_id');
  const sessionId = r.session_id;
  switch (r.evento) {
    case 'SessionStart':
      return { tipo: 'ignorado' };
    case 'SessionEnd':
      return { tipo: 'sinal', sinal: { tipo: 'sessao-fim', terminalId: idArquivo, sessionId, ts } };
    case 'SubagentStart': {
      if (typeof r.agent_id !== 'string' || !ID_AGENTE.test(r.agent_id)) return invalido('agent_id');
      if (!tipoDeAgenteValido(r.agent_type)) return invalido('agent_type');
      if (typeof r.transcript_path !== 'string' || !r.transcript_path || r.transcript_path.length > MAX_CAMINHO) return invalido('transcript_path');
      return { tipo: 'sinal', sinal: {
        tipo: 'inicio', terminalId: idArquivo, sessionId, agentId: r.agent_id, agentType: r.agent_type,
        transcriptPath: r.transcript_path, ts,
      } };
    }
    case 'SubagentStop':
      if (typeof r.agent_id !== 'string' || !ID_AGENTE.test(r.agent_id)) return invalido('agent_id');
      return { tipo: 'sinal', sinal: { tipo: 'fim', terminalId: idArquivo, sessionId, agentId: r.agent_id, ts } };
    default:
      return invalido('evento');
  }
}

export interface OpcoesFila {
  pasta: string;
  aoSinal: (s: SinalSubagente) => void;
  aoDescartar?: (motivo: string) => void;
  intervaloMs?: number;
}

interface EstadoArquivo { offset: number; resto: Buffer; pulando: boolean; ino: bigint; criadoEm: number }

function chaveDe(s: SinalSubagente): string {
  return s.tipo === 'sessao-fim' ? `${s.terminalId}|${s.sessionId}|sessao-fim` : `${s.terminalId}|${s.agentId}|${s.tipo}`;
}

export class ObservadorFila {
  private readonly o: OpcoesFila;
  private readonly arquivos = new Map<string, EstadoArquivo>();
  private readonly vistos = new Set<string>();
  private observador: FSWatcher | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private contagemDescartes = 0;

  constructor(o: OpcoesFila) { this.o = o; }

  get ativo(): boolean { return this.timer !== null; }
  get descartados(): number { return this.contagemDescartes; }

  iniciar(): void {
    if (this.timer) return;
    mkdirSync(this.o.pasta, { recursive: true });
    this.limparOrfaos();
    try {
      this.observador = watch(this.o.pasta, () => { if (this.timer) this.varrerAgora(); });
      this.observador.on('error', () => { this.observador?.close(); this.observador = null; });
    } catch { this.observador = null; } // a varredura periódica cobre
    this.timer = setInterval(() => this.varrerAgora(), this.o.intervaloMs ?? 500);
    this.timer.unref?.();
  }

  /** No início nenhum terminal está vivo: toda fila que sobrou é de uma execução anterior. */
  limparOrfaos(): void {
    let nomes: string[] = [];
    try { nomes = readdirSync(this.o.pasta); } catch { return; }
    for (const n of nomes) if (n.endsWith('.jsonl')) rmSync(path.join(this.o.pasta, n), { force: true });
    this.arquivos.clear();
    this.vistos.clear();
  }

  varrerAgora(): void {
    let nomes: string[] = [];
    try { nomes = readdirSync(this.o.pasta); } catch { return; }
    // Fila que sumiu: esquece o offset, para ler do começo se ela voltar.
    for (const id of [...this.arquivos.keys()]) if (!nomes.includes(`${id}.jsonl`)) this.arquivos.delete(id);
    for (const n of nomes) {
      if (!n.endsWith('.jsonl')) continue;
      const id = n.slice(0, -'.jsonl'.length);
      if (!ID_TERMINAL.test(id)) continue;
      try { this.lerArquivo(id); } catch { /* fila ilegível: as outras seguem e a próxima varredura tenta de novo */ }
    }
  }

  esquecerTerminal(id: string): void {
    if (!ID_TERMINAL.test(id)) return;
    rmSync(path.join(this.o.pasta, `${id}.jsonl`), { force: true });
    this.arquivos.delete(id);
    for (const k of [...this.vistos]) if (k.startsWith(`${id}|`)) this.vistos.delete(k);
  }

  parar(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.observador?.close();
    this.observador = null;
  }

  private descartar(motivo: string): void {
    this.contagemDescartes++;
    try { this.o.aoDescartar?.(motivo); } catch { /* o consumidor não pode parar a leitura */ }
  }

  private lerArquivo(id: string): void {
    const arquivo = path.join(this.o.pasta, `${id}.jsonl`);
    let fd: number;
    try { fd = openSync(arquivo, 'r'); } catch { return; } // sumiu ou está travado: a próxima varredura tenta de novo
    try {
      const st = fstatSync(fd, { bigint: true });
      const tamanho = Number(st.size);
      const criadoEm = Number(st.birthtimeMs);
      let est = this.arquivos.get(id);
      if (!est) { est = { offset: 0, resto: Buffer.alloc(0), pulando: false, ino: st.ino, criadoEm }; this.arquivos.set(id, est); }
      // Outro arquivo no mesmo nome (apagado e recriado, mesmo que maior) ou arquivo truncado: lê do começo.
      const outro = est.ino !== st.ino || est.criadoEm !== criadoEm;
      if (outro || tamanho < est.offset) {
        est.ino = st.ino; est.criadoEm = criadoEm; est.offset = 0; est.resto = Buffer.alloc(0); est.pulando = false; }
      while (est.offset < tamanho) {
        const bloco = Buffer.alloc(Math.min(MAX_POR_LEITURA, tamanho - est.offset));
        const lidos = readSync(fd, bloco, 0, bloco.length, est.offset);
        if (lidos <= 0) break;
        est.offset += lidos;
        this.processar(id, est, bloco.subarray(0, lidos));
      }
    } finally { closeSync(fd); }
  }

  private processar(id: string, est: EstadoArquivo, bloco: Buffer): void {
    let dados = est.resto.length ? Buffer.concat([est.resto, bloco]) : bloco;
    let nl = dados.indexOf(0x0a);
    while (nl >= 0) {
      const bruta = dados.subarray(0, nl);
      dados = dados.subarray(nl + 1);
      if (est.pulando) est.pulando = false;
      else if (bruta.length > MAX_LINHA) this.descartar('linha-grande');
      else {
        const linha = bruta.toString('utf8').trim();
        if (linha) this.tratarLinha(id, linha);
      }
      nl = dados.indexOf(0x0a);
    }
    if (!est.pulando && dados.length > MAX_LINHA) { est.pulando = true; this.descartar('linha-grande'); dados = Buffer.alloc(0); }
    if (est.pulando) dados = Buffer.alloc(0);
    est.resto = Buffer.from(dados);
  }

  private tratarLinha(id: string, linha: string): void {
    const r = interpretarLinhaFila(linha, id);
    if (r.tipo === 'invalido') { this.descartar(r.motivo); return; }
    if (r.tipo === 'ignorado') return;
    const chave = chaveDe(r.sinal);
    if (this.vistos.has(chave)) return;
    this.vistos.add(chave);
    try { this.o.aoSinal(r.sinal); } catch { /* o consumidor não pode perder as linhas seguintes */ }
  }
}
