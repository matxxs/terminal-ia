import type { DadosSubagente, Evento, MotivoFimSubagente, SubagenteAtivo } from '../../shared/eventos.ts';
import { LeitorTranscript, type Leitor, type OpcoesLeitor } from './leitor-transcript.ts';
import type { SinalSubagente } from './sinais.ts';
import { caminhoTranscriptSubagente } from './transcript.ts';

// Transforma sinais (fila de hooks ou pasta subagents/) em eventos e texto para o renderer.
// Ordem garantida: iniciado → dados… → encerrado, um de cada por agente.
export interface OpcoesCentral {
  raizProjetos: string;
  aoEvento: (e: Evento) => void;
  aoDados: (d: DadosSubagente) => void;
  aoDescartar?: (motivo: string) => void;
  criarLeitor?: (o: OpcoesLeitor) => Leitor;
  intervaloLeitorMs?: number;
  agora?: () => number;
  plataforma?: NodeJS.Platform;
}

interface Ativo {
  info: SubagenteAtivo;
  leitor: Leitor;
  iniciadoEmitido: boolean;   // o evento "iniciado" já foi entregue (dados só depois disso)
  leitorIniciado: boolean;
  fechando: boolean;          // fechar() já começou; ninguém mais fecha este agente
  encerradoEmitido: boolean;  // o "encerrado" saiu (ou nunca sairá): nada mais deste agente
}
interface EstadoTerminal { ativos: Map<string, Ativo>; finalizados: Set<string> }

const LIMITE_TEXTO = 200 * 1024;
// Limites de memória numa sessão longa: o mais antigo é esquecido primeiro.
const LIMITE_FINALIZADOS = 500;          // por terminal
const LIMITE_TERMINAIS_ENCERRADOS = 10_000;

export class CentralSubagentes {
  private readonly o: OpcoesCentral;
  private readonly terminais = new Map<string, EstadoTerminal>();
  private readonly terminaisEncerrados = new Set<string>();
  private parado = false;

  constructor(o: OpcoesCentral) { this.o = o; }

  receber(s: SinalSubagente): void {
    if (this.parado || this.terminaisEncerrados.has(s.terminalId)) return;
    if (s.tipo === 'inicio') this.iniciar(s);
    else if (s.tipo === 'fim') this.terminarAgente(s.terminalId, s.agentId);
    else {
      const est = this.terminais.get(s.terminalId);
      if (!est) return;
      for (const a of [...est.ativos.values()]) {
        if (this.parado || this.terminaisEncerrados.has(s.terminalId)) return;
        if (a.info.sessionId === s.sessionId && !a.fechando) this.fechar(est, a, 'sessao', true);
      }
    }
  }

  encerrarTerminal(terminalId: string): void {
    if (this.parado || this.terminaisEncerrados.has(terminalId)) return;
    this.terminaisEncerrados.add(terminalId);
    if (this.terminaisEncerrados.size > LIMITE_TERMINAIS_ENCERRADOS) {
      const maisAntigo = this.terminaisEncerrados.values().next().value;
      if (maisAntigo !== undefined) this.terminaisEncerrados.delete(maisAntigo);
    }
    const est = this.terminais.get(terminalId);
    this.terminais.delete(terminalId);
    if (!est) return;
    for (const a of [...est.ativos.values()]) {
      if (this.parado) return;
      if (a.encerradoEmitido) continue;
      a.fechando = true;
      this.pararLeitor(a);
      this.emitirEncerrado(est, a, 'terminal');
    }
    est.ativos.clear();
    est.finalizados.clear();
  }

  listarAtivos(): SubagenteAtivo[] {
    const r: SubagenteAtivo[] = [];
    for (const est of this.terminais.values()) for (const a of est.ativos.values()) if (!a.fechando) r.push({ ...a.info });
    return r;
  }

  parar(): void {
    if (this.parado) return;
    this.parado = true;
    const todos: Ativo[] = [];
    for (const est of this.terminais.values()) for (const a of est.ativos.values()) todos.push(a);
    this.terminais.clear();
    for (const a of todos) {
      a.fechando = true;
      a.encerradoEmitido = true;
      this.pararLeitor(a);
    }
  }

  private estado(terminalId: string): EstadoTerminal {
    let est = this.terminais.get(terminalId);
    if (!est) { est = { ativos: new Map(), finalizados: new Set() }; this.terminais.set(terminalId, est); }
    return est;
  }

  private lembrarFinalizado(est: EstadoTerminal, agentId: string): void {
    est.finalizados.add(agentId);
    if (est.finalizados.size > LIMITE_FINALIZADOS) {
      const maisAntigo = est.finalizados.values().next().value;
      if (maisAntigo !== undefined) est.finalizados.delete(maisAntigo);
    }
  }

  private iniciar(s: Extract<SinalSubagente, { tipo: 'inicio' }>): void {
    const est = this.estado(s.terminalId);
    if (est.ativos.has(s.agentId) || est.finalizados.has(s.agentId)) return;
    const arquivo = caminhoTranscriptSubagente(s.transcriptPath, s.sessionId, s.agentId, this.o.raizProjetos, this.o.plataforma ?? process.platform);
    if (!arquivo) { this.descartar('transcript fora da pasta de projetos do Claude'); return; }
    const info: SubagenteAtivo = { terminalId: s.terminalId, sessionId: s.sessionId, agentId: s.agentId, agentType: s.agentType, texto: '', iniciadoEm: s.ts };
    let a: Ativo | undefined;
    const opcoes: OpcoesLeitor = {
      arquivo,
      raiz: this.o.raizProjetos,
      intervaloMs: this.o.intervaloLeitorMs,
      aoTexto: (texto) => {
        if (!a || !a.iniciadoEmitido || a.encerradoEmitido || this.parado || this.terminaisEncerrados.has(s.terminalId)) return;
        if (info.texto.length < LIMITE_TEXTO) info.texto += texto;
        this.seguro(() => this.o.aoDados({ terminalId: s.terminalId, agentId: s.agentId, texto }), 'aoDados');
      },
    };
    let leitor: Leitor;
    try { leitor = this.o.criarLeitor ? this.o.criarLeitor(opcoes) : new LeitorTranscript(opcoes); } catch (e) {
      this.descartar(`não foi possível criar o leitor do subagente: ${mensagem(e)}`);
      return;
    }
    a = { info, leitor, iniciadoEmitido: false, leitorIniciado: false, fechando: false, encerradoEmitido: false };
    est.ativos.set(s.agentId, a);
    a.iniciadoEmitido = true;
    this.seguro(() => this.o.aoEvento({
      tipo: 'subagente.iniciado', terminalId: s.terminalId, sessionId: s.sessionId, agentId: s.agentId,
      agentType: s.agentType, transcriptPath: arquivo, ts: s.ts,
    }), 'aoEvento');
    // O callback pode ter fechado este agente, o terminal ou a central inteira.
    if (a.fechando || this.parado) return;
    a.leitorIniciado = true;
    try { leitor.iniciar(); } catch (e) { this.descartar(`falha ao iniciar o leitor do subagente: ${mensagem(e)}`); this.pararLeitor(a); }
  }

  private terminarAgente(terminalId: string, agentId: string): void {
    const est = this.estado(terminalId);
    const a = est.ativos.get(agentId);
    if (!a) { this.lembrarFinalizado(est, agentId); return; }
    if (a.fechando) return;
    this.fechar(est, a, 'fim', true);
  }

  private fechar(est: EstadoTerminal, a: Ativo, motivo: MotivoFimSubagente, lerResto: boolean): void {
    a.fechando = true;
    this.lembrarFinalizado(est, a.info.agentId);
    if (lerResto && a.leitorIniciado) {
      try { a.leitor.finalizar(); } catch (e) { this.descartar(`falha ao finalizar o leitor do subagente: ${mensagem(e)}`); this.pararLeitor(a); }
    } else this.pararLeitor(a);
    // Durante finalizar() um callback pode ter encerrado o terminal (que já emitiu o encerrado) ou parado a central.
    if (this.parado || this.terminaisEncerrados.has(a.info.terminalId)) { est.ativos.delete(a.info.agentId); return; }
    this.emitirEncerrado(est, a, motivo);
  }

  private emitirEncerrado(est: EstadoTerminal, a: Ativo, motivo: MotivoFimSubagente): void {
    if (a.encerradoEmitido) return;
    a.encerradoEmitido = true;
    if (est.ativos.get(a.info.agentId) === a) est.ativos.delete(a.info.agentId);
    if (this.parado) return;
    this.seguro(() => this.o.aoEvento({
      tipo: 'subagente.encerrado', terminalId: a.info.terminalId, agentId: a.info.agentId, motivo, ts: (this.o.agora ?? Date.now)(),
    }), 'aoEvento');
  }

  private pararLeitor(a: Ativo): void {
    try { a.leitor.parar(); } catch (e) { this.descartar(`falha ao parar o leitor do subagente: ${mensagem(e)}`); }
  }

  private seguro(fn: () => void, rotulo: string): void {
    try { fn(); } catch (e) { this.descartar(`${rotulo} falhou: ${mensagem(e)}`); }
  }

  private descartar(motivo: string): void {
    try { this.o.aoDescartar?.(motivo); } catch { /* o aviso não pode derrubar a central */ }
  }
}

function mensagem(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
