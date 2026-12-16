import { closeSync, fstatSync, mkdirSync, openSync, readdirSync, readSync, rmSync, watch, type FSWatcher } from 'node:fs';
import path from 'node:path';
import { ID_AGENTE, ID_SESSAO, ID_TERMINAL, tipoDeAgenteValido } from '../../shared/eventos.ts';
import { conversaValida } from '../../shared/retomada.ts';
import type { SinalSubagente } from './sinais.ts';

// Lê <userData>/hooks/fila/<terminalId>.jsonl, escrita pelo hook.cjs, e converte cada linha em SinalSubagente.
// Leitura síncrona por offset (as linhas são pequenas), fs.watch para reagir rápido e varredura periódica
// porque fs.watch no Windows pode perder eventos.
export type ResultadoFila =
  | { tipo: 'sinal'; sinal: SinalSubagente }
  | { tipo: 'conversa'; terminalId: string; conversa: string; ts: number }
  | { tipo: 'invalido'; motivo: string };

const MAX_LINHA = 64 * 1024;
const MAX_POR_LEITURA = 1024 * 1024;
const MAX_POR_VARREDURA = 8 * 1024 * 1024; // por fila; o resto fica para o próximo ciclo
const MAX_CAMINHO = 4096;
const invalido = (motivo: string): ResultadoFila => ({ tipo: 'invalido', motivo });

/** SubagentStart e SubagentStop: os dois trazem o id do subagente; o primeiro traz também o tipo e onde fica o registro. */
function interpretarSubagente(r: Record<string, unknown>, terminalId: string, sessionId: string, ts: number): ResultadoFila {
  const { agent_id: agentId, agent_type: agentType, transcript_path: transcriptPath } = r;
  if (typeof agentId !== 'string' || !ID_AGENTE.test(agentId)) return invalido('agent_id');
  if (r.evento === 'SubagentStop') return { tipo: 'sinal', sinal: { tipo: 'fim', terminalId, sessionId, agentId, ts } };
  if (!tipoDeAgenteValido(agentType)) return invalido('agent_type');
  if (typeof transcriptPath !== 'string' || !transcriptPath || transcriptPath.length > MAX_CAMINHO) return invalido('transcript_path');
  return { tipo: 'sinal', sinal: { tipo: 'inicio', terminalId, sessionId, agentId, agentType, transcriptPath, ts } };
}

export function interpretarLinhaFila(linha: string, idArquivo: string): ResultadoFila {
  let o: unknown;
  try { o = JSON.parse(linha); } catch { return invalido('json'); }
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return invalido('objeto');
  const r = o as Record<string, unknown>;
  if (typeof r.ts !== 'number' || !Number.isFinite(r.ts)) return invalido('ts');
  const ts = r.ts;
  // SessionStart: o código da conversa que o Claude desta aba abriu (início, /clear, /resume, compactação). Só UUID.
  if (r.evento === 'SessionStart') {
    if (!conversaValida(r.session_id)) return invalido('session_id');
    return { tipo: 'conversa', terminalId: idArquivo, conversa: r.session_id, ts };
  }
  if (r.evento !== 'SessionEnd' && r.evento !== 'SubagentStart' && r.evento !== 'SubagentStop') return invalido('evento');
  if (typeof r.session_id !== 'string' || !ID_SESSAO.test(r.session_id)) return invalido('session_id');
  const sessionId = r.session_id;
  if (r.evento === 'SessionEnd') return { tipo: 'sinal', sinal: { tipo: 'sessao-fim', terminalId: idArquivo, sessionId, ts } };
  return interpretarSubagente(r, idArquivo, sessionId, ts);
}

export interface OpcoesFila {
  pasta: string;
  aoSinal: (s: SinalSubagente) => void;
  /** SessionStart: o código da conversa deste terminal (troca a cada /clear ou /resume). */
  aoConversa?: (terminalId: string, conversa: string) => void;
  aoDescartar?: (motivo: string) => void;
  intervaloMs?: number;
}

interface EstadoArquivo { offset: number; resto: Buffer; pulando: boolean; ino: bigint; criadoEm: number }

/** Ao iniciar o app, com ou sem painéis: um hook que roda depois de o app sair deixa uma fila que ninguém mais lê. */
export function apagarFilasVelhas(pasta: string): void {
  let nomes: string[];
  try { nomes = readdirSync(pasta); } catch { return; } // os painéis nunca foram preparados
  for (const n of nomes) if (n.endsWith('.jsonl')) try { rmSync(path.join(pasta, n), { force: true }); } catch { /* presa: fica para o próximo início */ }
}

/**
 * Linha que só vale uma vez, mesmo que a fila seja lida de novo. A hora entra na chave: um subagente continuado começa e termina
 * outra vez com o mesmo id. O fim da sessão não tem chave: uma sessão retomada termina de novo.
 */
function chaveDe(s: SinalSubagente): string | null {
  return s.tipo === 'sessao-fim' ? null : `${s.terminalId}|${s.agentId}|${s.tipo}|${s.ts}`;
}

export class ObservadorFila {
  private readonly o: OpcoesFila;
  private readonly arquivos = new Map<string, EstadoArquivo>();
  private readonly vistos = new Set<string>();
  private observador: FSWatcher | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private contagemDescartes = 0;
  private epoca = 0; // muda em parar(): interrompe uma varredura em andamento
  private varrendo = false;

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
    this.arquivos.clear();
    this.vistos.clear();
    let nomes: string[] = [];
    try { nomes = readdirSync(this.o.pasta); } catch { return; }
    for (const n of nomes) {
      if (!n.endsWith('.jsonl')) continue;
      const id = n.slice(0, -'.jsonl'.length);
      if (!this.apagarFila(id) && ID_TERMINAL.test(id)) this.pularConteudo(id);
    }
  }

  /** Apaga a fila; devolve false se não deu (pasta com esse nome, antivírus segurando o arquivo). */
  private apagarFila(id: string): boolean {
    try { rmSync(path.join(this.o.pasta, `${id}.jsonl`), { force: true }); } catch { return false; }
    return true;
  }

  /** Fila que não pôde ser apagada: o que já está nela é velho e nunca vira sinal; vale só o que vier depois. */
  private pularConteudo(id: string): void {
    let fd: number;
    try { fd = openSync(path.join(this.o.pasta, `${id}.jsonl`), 'r'); } catch { return; }
    try {
      const st = fstatSync(fd, { bigint: true });
      this.arquivos.set(id, { offset: Number(st.size), resto: Buffer.alloc(0), pulando: false, ino: st.ino, criadoEm: Number(st.birthtimeMs) });
    } catch { /* ilegível: nada a ler mesmo */ } finally { try { closeSync(fd); } catch { /* ignora */ } }
  }

  varrerAgora(): void {
    if (this.varrendo) return; // chamada de dentro de aoSinal: a varredura em curso continua
    this.varrendo = true;
    const epoca = this.epoca;
    try {
      let nomes: string[] = [];
      try { nomes = readdirSync(this.o.pasta); } catch { return; }
      // Fila que sumiu: esquece o offset, para ler do começo se ela voltar.
      for (const id of [...this.arquivos.keys()]) if (!nomes.includes(`${id}.jsonl`)) this.arquivos.delete(id);
      for (const n of nomes) {
        if (this.epoca !== epoca) return;
        if (!n.endsWith('.jsonl')) continue;
        const id = n.slice(0, -'.jsonl'.length);
        if (!ID_TERMINAL.test(id)) continue;
        try { this.lerArquivo(id, epoca); } catch { /* fila ilegível: as outras seguem e a próxima varredura tenta de novo */ }
      }
    } finally { this.varrendo = false; }
  }

  esquecerTerminal(id: string): void {
    if (!ID_TERMINAL.test(id)) return;
    this.arquivos.delete(id); // também interrompe a leitura em curso desta fila
    for (const k of [...this.vistos]) if (k.startsWith(`${id}|`)) this.vistos.delete(k);
    if (!this.apagarFila(id)) this.pularConteudo(id);
  }

  parar(): void {
    this.epoca++;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.observador?.close();
    this.observador = null;
  }

  private descartar(motivo: string): void {
    this.contagemDescartes++;
    try { this.o.aoDescartar?.(motivo); } catch { /* o consumidor não pode parar a leitura */ }
  }

  private lerArquivo(id: string, epoca: number): void {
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
      let lidoNaVarredura = 0;
      while (est.offset < tamanho && lidoNaVarredura < MAX_POR_VARREDURA) {
        const bloco = Buffer.alloc(Math.min(MAX_POR_LEITURA, tamanho - est.offset));
        const lidos = readSync(fd, bloco, 0, bloco.length, est.offset);
        if (lidos <= 0) break;
        est.offset += lidos;
        lidoNaVarredura += lidos;
        this.processar(id, est, bloco.subarray(0, lidos), () => this.epoca === epoca && this.arquivos.get(id) === est);
        if (this.epoca !== epoca || this.arquivos.get(id) !== est) return;
      }
    } finally { closeSync(fd); }
  }

  private processar(id: string, est: EstadoArquivo, bloco: Buffer, viva: () => boolean): void {
    let dados = est.resto.length ? Buffer.concat([est.resto, bloco]) : bloco;
    let nl = dados.indexOf(0x0a);
    while (nl >= 0) {
      const bruta = dados.subarray(0, nl);
      dados = dados.subarray(nl + 1);
      if (est.pulando) est.pulando = false;
      else if (bruta.length > MAX_LINHA) this.descartar('linha-grande');
      else {
        const linha = bruta.toString('utf8').trim();
        if (linha) { this.tratarLinha(id, linha); if (!viva()) return; }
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
    if (r.tipo === 'conversa') {
      try { this.o.aoConversa?.(r.terminalId, r.conversa); } catch { /* o consumidor não pode perder as linhas seguintes */ }
      return;
    }
    const chave = chaveDe(r.sinal);
    if (chave !== null) {
      if (this.vistos.has(chave)) return;
      this.vistos.add(chave);
    }
    try { this.o.aoSinal(r.sinal); } catch { /* o consumidor não pode perder as linhas seguintes */ }
  }
}
