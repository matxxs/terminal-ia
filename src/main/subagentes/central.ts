import { statSync } from 'node:fs';
import type { DadosSubagente, Evento, MotivoFimSubagente, SubagenteAtivo } from '../../shared/eventos.ts';
import { LeitorTranscript, type Leitor, type OpcoesLeitor } from './leitor-transcript.ts';
import type { SinalSubagente } from './sinais.ts';
import { caminhoTranscriptSubagente } from './transcript.ts';

// Transforma sinais (fila de hooks ou pasta subagents/) em eventos e texto para o renderer.
// Ordem garantida entre as mensagens: iniciado → dados… → encerrado, com um iniciado e um encerrado por execução. O mesmo
// agente pode ter outra execução, com o mesmo id, quando é continuado ou quando o subagente que ele abriu termina.
// A resposta com listarAtivos() não entra nessa ordem: quem a recebe compara `entregues` com o `inicio` de cada trecho.
export interface OpcoesCentral {
  raizProjetos: string;
  /** A pasta das conversas da conta deste terminal: o registro do subagente tem de estar nela. Ausente: raizProjetos para todos. */
  raizDoTerminal?: (terminalId: string) => string;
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
  arquivo: string;
  ultimoSinal: number;        // hora do último SubagentStart ou SubagentStop: um início mais novo é outra execução
  leitor: Leitor;
  leitorIniciado: boolean;
  dispensado: boolean;        // a pessoa fechou o painel: ninguém lê mais o registro, e só falta avisar o fim
  fechando: boolean;          // fechar() já começou; ninguém mais fecha este agente
  encerradoEmitido: boolean;  // o "encerrado" saiu (ou nunca sairá): nada mais deste agente
}
/** Fim de uma execução. `semInicio`: o SubagentStop chegou sem o SubagentStart (cada hook é um processo: podem trocar de ordem). */
interface Finalizado { hora: number; semInicio: boolean; arquivo?: string; bytes?: number }
interface EstadoTerminal { ativos: Map<string, Ativo>; finalizados: Map<string, Finalizado> }

const LIMITE_TEXTO = 200 * 1024;
// Limites de memória numa sessão longa: o mais antigo é esquecido primeiro.
const LIMITE_FINALIZADOS = 500;          // por terminal
const LIMITE_TERMINAIS_ENCERRADOS = 10_000;
/** Quanto o hook do SubagentStart pode atrasar em relação ao que o subagente já fez. */
const ATRASO_HOOK_MS = 5000;

export class CentralSubagentes {
  private readonly o: OpcoesCentral;
  private readonly terminais = new Map<string, EstadoTerminal>();
  private readonly terminaisEncerrados = new Set<string>();
  private parado = false;

  constructor(o: OpcoesCentral) { this.o = o; }

  receber(s: SinalSubagente): void {
    if (this.parado || this.terminaisEncerrados.has(s.terminalId)) return;
    if (s.tipo === 'inicio') this.iniciar(s);
    else if (s.tipo === 'fim') this.terminarAgente(s);
    else {
      const est = this.terminais.get(s.terminalId);
      if (!est) return;
      for (const a of [...est.ativos.values()]) {
        if (a.info.sessionId === s.sessionId && !a.fechando) this.fechar(est, a, a.leitor.fimAvisado ? 'fim' : 'sessao');
      }
    }
  }

  /** A pessoa fechou o painel, que não volta nesta execução: para de ler o registro. O fim chega pela fila, e não por ele;
   *  um SubagentStart mais novo também o encerra, e abre o painel da execução nova. */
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
      if (!a.fechando && a.leitor.fimAvisado) { this.fechar(est, a, 'fim'); continue; } // o SubagentStop chegou antes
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
    if (!est) { est = { ativos: new Map(), finalizados: new Map() }; this.terminais.set(terminalId, est); }
    return est;
  }

  private lembrarFinalizado(est: EstadoTerminal, agentId: string, f: Finalizado): void {
    est.finalizados.delete(agentId); // volta para o fim da ordem
    est.finalizados.set(agentId, f);
    if (est.finalizados.size > LIMITE_FINALIZADOS) {
      const maisAntigo = est.finalizados.keys().next().value;
      if (maisAntigo !== undefined) est.finalizados.delete(maisAntigo);
    }
  }

  /** O início de uma execução que ainda não tem painel. Os que chegam fora de ordem ou de uma execução em curso não abrem outro. */
  private ehExecucaoNova(est: EstadoTerminal, s: Extract<SinalSubagente, { tipo: 'inicio' }>): boolean {
    const ativo = est.ativos.get(s.agentId);
    if (ativo) {
      if (s.ts <= ativo.ultimoSinal || ativo.fechando) return false;
      if (ativo.dispensado) this.fechar(est, ativo, 'fim'); // painel escondido: a execução dele acabou, e esta abre outro
      else { // nenhum painel novo; só deixa de valer o fim que estava para ser confirmado
        ativo.ultimoSinal = s.ts;
        try { ativo.leitor.recomecar(s.ts); } catch (e) { this.descartar(`falha ao recomeçar o leitor do subagente: ${mensagem(e)}`); }
        return false;
      }
    }
    const anterior = est.finalizados.get(s.agentId);
    if (!anterior) return true;
    if (s.ts <= anterior.hora) return false; // o início da execução que já terminou
    if (anterior.semInicio && s.ts - anterior.hora < ATRASO_HOOK_MS) { anterior.hora = s.ts; anterior.semInicio = false; return false; }
    return true;
  }

  /** A pasta das conversas deste terminal. Sem saber qual é, vazia: nenhum caminho fica dentro dela, e a de outra conta não entra no lugar. */
  raizDe(terminalId: string): string {
    try { return this.o.raizDoTerminal ? this.o.raizDoTerminal(terminalId) : this.o.raizProjetos; } catch { return ''; }
  }

  private iniciar(s: Extract<SinalSubagente, { tipo: 'inicio' }>): void {
    const est = this.estado(s.terminalId);
    if (!this.ehExecucaoNova(est, s)) return;
    const anterior = est.finalizados.get(s.agentId);
    const raiz = this.raizDe(s.terminalId);
    const arquivo = caminhoTranscriptSubagente(s.transcriptPath, s.sessionId, s.agentId, raiz, this.o.plataforma ?? process.platform);
    if (!arquivo) { this.descartar('transcript fora da pasta de projetos do Claude'); return; }
    // Execução nova de um agente já visto: o painel mostra o texto daqui em diante, e só vale a prova de fim mais nova que o início.
    // Na primeira, nada existia no disco antes dela, e o hook pode ter atrasado.
    const aPartirDe = anterior?.arquivo === arquivo ? anterior.bytes : undefined;
    const desde = anterior ? s.ts : s.ts - ATRASO_HOOK_MS;
    const info: SubagenteAtivo = { terminalId: s.terminalId, sessionId: s.sessionId, agentId: s.agentId, agentType: s.agentType, texto: '', entregues: 0, iniciadoEm: s.ts };
    let a: Ativo | undefined;
    const opcoes: OpcoesLeitor = {
      arquivo,
      raiz,
      intervaloMs: this.o.intervaloLeitorMs,
      desde,
      aPartirDe,
      aoFim: () => { if (a && !a.fechando) this.fechar(est, a, 'fim'); },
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
    a = { info, arquivo, ultimoSinal: s.ts, leitor, leitorIniciado: false, dispensado: false, fechando: false, encerradoEmitido: false };
    est.ativos.set(s.agentId, a);
    this.seguro(() => this.o.aoEvento({
      tipo: 'subagente.iniciado', terminalId: s.terminalId, sessionId: s.sessionId, agentId: s.agentId,
      agentType: s.agentType, transcriptPath: arquivo, ts: s.ts,
    }), 'aoEvento');
    // O callback pode ter fechado este agente, o terminal ou a central inteira.
    if (!a.fechando && !a.dispensado) this.ligarLeitor(a);
  }

  private ligarLeitor(a: Ativo): void {
    a.leitorIniciado = true;
    try { a.leitor.iniciar(); } catch (e) {
      this.descartar(`falha ao iniciar o leitor do subagente: ${mensagem(e)}`);
      a.leitorIniciado = false;
      this.pararLeitor(a);
    }
  }

  private terminarAgente(s: Extract<SinalSubagente, { tipo: 'fim' }>): void {
    const est = this.estado(s.terminalId);
    const a = est.ativos.get(s.agentId);
    if (!a) { this.lembrarFinalizado(est, s.agentId, { ...est.finalizados.get(s.agentId), hora: s.ts, semInicio: true }); return; }
    if (a.fechando) return;
    a.ultimoSinal = Math.max(a.ultimoSinal, s.ts);
    if (!a.leitorIniciado || a.dispensado) { this.fechar(est, a, 'fim'); return; } // ninguém lê o registro: vale o aviso
    // Um hook da pessoa pode ter bloqueado este fim: o leitor confirma e chama aoFim.
    try { a.leitor.avisarFim(s.ts); } catch (e) {
      this.descartar(`falha ao confirmar o fim do subagente: ${mensagem(e)}`);
      if (!a.fechando) this.fechar(est, a, 'fim');
    }
  }

  private fechar(est: EstadoTerminal, a: Ativo, motivo: MotivoFimSubagente): void {
    a.fechando = true;
    let bytes = 0;
    try { bytes = statSync(a.arquivo).size; } catch { /* sem registro: uma execução nova lê do começo */ }
    this.lembrarFinalizado(est, a.info.agentId, { hora: a.ultimoSinal, semInicio: false, arquivo: a.arquivo, bytes });
    if (a.leitorIniciado && !a.dispensado) {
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
