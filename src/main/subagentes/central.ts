import type { DadosSubagente, Evento, MotivoFimSubagente, SubagenteAtivo } from '../../shared/eventos.ts';
import { LeitorTranscript, type Leitor, type OpcoesLeitor } from './leitor-transcript.ts';
import type { SinalSubagente } from './sinais.ts';
import { caminhoTranscriptSubagente } from './transcript.ts';

// Transforma sinais (fila de hooks ou pasta subagents/) em eventos e texto para o renderer.
// Ordem garantida entre as mensagens: iniciado → dados… → encerrado, com um iniciado e um encerrado por agente.
// A resposta com listarAtivos() não entra nessa ordem: quem a recebe compara `entregues` com o `inicio` de cada trecho.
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
  leitorIniciado: boolean;
  dispensado: boolean;        // a pessoa fechou o painel: ninguém lê mais o registro, e só falta avisar o fim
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
        if (a.info.sessionId === s.sessionId && !a.fechando) this.fechar(est, a, 'sessao', true);
      }
    }
  }

  /** A pessoa fechou o painel, que não volta: para de ler o registro. O fim chega pela fila, e não por ele. */
  dispensar(terminalId: string, agentId: string): void {
    const a = this.terminais.get(terminalId)?.ativos.get(agentId);
    if (!a || a.fechando || a.dispensado) return;
    a.dispensado = true;
    a.info.texto = '';
    this.pararLeitor(a);
  }

  encerrarTerminal(terminalId: string): void {
    if (this.parado || this.terminaisEncerrados.has(terminalId)) return;
    this.terminaisEncerrados.add(terminalId);
    if (this.terminaisEncerrados.size > LIMITE_TERMINAIS_ENCERRADOS) {
      const maisAntigo = this.terminaisEncerrados.values().next().value;
      if (maisAntigo !== undefined) this.terminaisEncerrados.delete(maisAntigo);
    }
    const est = this.terminais.get(terminalId);
    if (!est) return;
    for (const a of [...est.ativos.values()]) {
      if (a.encerradoEmitido) continue;
      a.fechando = true;
      this.pararLeitor(a);
      this.emitirEncerrado(est, a, 'terminal');
    }
    this.terminais.delete(terminalId);
    est.ativos.clear();
    est.finalizados.clear();
  }

  listarAtivos(): SubagenteAtivo[] {
    const r: SubagenteAtivo[] = [];
    for (const est of this.terminais.values()) for (const a of est.ativos.values()) if (!a.fechando && !a.dispensado) r.push({ ...a.info });
    return r;
  }

  parar(): void {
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
    const info: SubagenteAtivo = { terminalId: s.terminalId, sessionId: s.sessionId, agentId: s.agentId, agentType: s.agentType, texto: '', entregues: 0, iniciadoEm: s.ts };
    let a: Ativo | undefined;
    const opcoes: OpcoesLeitor = {
      arquivo,
      raiz: this.o.raizProjetos,
      intervaloMs: this.o.intervaloLeitorMs,
      aoTexto: (texto) => {
        if (!a || a.encerradoEmitido) return;
        const inicio = info.entregues;
        info.entregues += texto.length; // conta também o que o limite abaixo deixa fora do snapshot
        if (info.texto.length < LIMITE_TEXTO) info.texto += texto;
        this.seguro(() => this.o.aoDados({ terminalId: s.terminalId, agentId: s.agentId, texto, inicio }), 'aoDados');
      },
    };
    let leitor: Leitor;
    try { leitor = this.o.criarLeitor ? this.o.criarLeitor(opcoes) : new LeitorTranscript(opcoes); } catch (e) {
      this.descartar(`não foi possível criar o leitor do subagente: ${mensagem(e)}`);
      return;
    }
    a = { info, leitor, leitorIniciado: false, dispensado: false, fechando: false, encerradoEmitido: false };
    est.ativos.set(s.agentId, a);
    this.seguro(() => this.o.aoEvento({
      tipo: 'subagente.iniciado', terminalId: s.terminalId, sessionId: s.sessionId, agentId: s.agentId,
      agentType: s.agentType, transcriptPath: arquivo, ts: s.ts,
    }), 'aoEvento');
    // O callback pode ter fechado este agente, o terminal ou a central inteira.
    if (a.fechando || a.dispensado) return;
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
    if (lerResto && a.leitorIniciado && !a.dispensado) {
      try { a.leitor.finalizar(); } catch (e) { this.descartar(`falha ao finalizar o leitor do subagente: ${mensagem(e)}`); this.pararLeitor(a); }
    } else this.pararLeitor(a);
    this.emitirEncerrado(est, a, motivo);
  }

  private emitirEncerrado(est: EstadoTerminal, a: Ativo, motivo: MotivoFimSubagente): void {
    if (a.encerradoEmitido) return;
    a.encerradoEmitido = true;
    if (est.ativos.get(a.info.agentId) === a) est.ativos.delete(a.info.agentId);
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
