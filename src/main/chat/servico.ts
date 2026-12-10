// Serviço do Chat: conversas, respostas em andamento e os processos do Claude. O histórico do banco é a única fonte; o
// processo só guarda o contexto enquanto vive, e qualquer processo novo recebe a conversa de novo (contexto.ts).
import { randomUUID } from 'node:crypto';
import { mkdirSync, statSync } from 'node:fs';
import type { ConversaChat, EnvioChat, EventoChat, MensagemChat } from '../../shared/chat.ts';
import type { Resp } from '../../shared/api.ts';
import { ARGUMENTOS, acharClaude, ambienteDoChat, lerVersao, montarComando, versaoServe } from './comando.ts';
import type { Ambiente } from './comando.ts';
import { montarContexto } from './contexto.ts';
import { ERRO_GENERICO, ERRO_SEM_CLAUDE, ERRO_VERSAO_ANTIGA, ERRO_VERSAO_ILEGIVEL, explicarErro } from './erros.ts';
import { tituloDaPergunta } from './historico.ts';
import type { ConversaReg, HistoricoChat } from './historico.ts';
import { Montador } from './montador.ts';
import { ProcessoClaude } from './processo.ts';
import type { FimProcesso, OpcoesProcesso, ProcessoDoChat } from './processo.ts';
import type { ItemClaude } from './protocolo.ts';

export const MAX_PROCESSOS = 3;

/** Em milissegundos. */
interface Tempos {
  /** Processo sem pergunta há este tempo encerra. */
  ocioso: number;
  /** Quanto esperar o Claude atender o "Parar". */
  parar: number;
  /** Intervalo das gravações durante a escrita. */
  gravar: number;
  /** Quanto esperar o processo sair sozinho. */
  fechar: number;
  /** Quanto esperar sem sinal de vida da API. */
  silencio: number;
  /** O mesmo durante uma pesquisa, em que o Claude Code não repassa os sinais. */
  pesquisa: number;
  /** O mesmo enquanto ele refaz, num pedido sem stream, uma resposta interrompida por sobrecarga. É o limite do próprio pedido. */
  semStream: number;
  /** Quanto a saída do app pode esperar o Chat. Pedir, matar a árvore e ler o resto levam no máximo 8 s. */
  saida: number;
}
const TEMPOS: Tempos = { ocioso: 5 * 60_000, parar: 3_000, gravar: 2_000, fechar: 2_000, silencio: 60_000, pesquisa: 90_000, semStream: 300_000, saida: 10_000 };
/** Relógio de silêncio que toca com este atraso: o computador dormiu. */
const ATRASO_DE_SONO = 5_000;

export interface OpcoesChat {
  historico: HistoricoChat;
  /** Pasta de trabalho dos processos: neutra e vazia. */
  pasta: string;
  emitir: (e: EventoChat) => void;
  /** Daqui para baixo, só os testes mudam. */
  env?: Ambiente;
  acharClaude?: (env: Ambiente) => string | null;
  comando?: typeof montarComando;
  lerVersao?: typeof lerVersao;
  criarProcesso?: (o: OpcoesProcesso) => ProcessoDoChat;
  tempos?: Tempos;
}

/** Resposta em andamento. */
interface Turno {
  resposta: MensagemChat;
  montador: Montador;
  /** A pergunta já foi para o processo. */
  enviada: boolean;
  /** Repete a pergunta num processo novo. Só enquanto ela está com um processo reaproveitado que ainda não disse nada. */
  repetir: (() => void) | null;
  parar: boolean;
  relogioParar: NodeJS.Timeout | null;
  relogioGravar: NodeJS.Timeout | null;
  relogioSilencio: NodeJS.Timeout | null;
  /** Quando o relógio de silêncio devia tocar. */
  previsto: number;
}

/** Conversa com resposta em andamento, com processo vivo, ou os dois. */
interface Ativa {
  conversa: ConversaReg;
  turno: Turno | null;
  processo: ProcessoDoChat | null;
  relogioOcioso: NodeJS.Timeout | null;
  /** Ordem do último uso: o menor é o parado há mais tempo. */
  uso: number;
}

const ok = <T>(dados: T): Resp<T> => ({ ok: true, dados });
const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro });
const NAO_ENCONTRADA = falha('Conversa não encontrada.');
const SAINDO = falha('O aplicativo está fechando.');
const RESPONDENDO = falha('Espere a resposta terminar ou clique em Parar.');
const LOTADO = falha('Três conversas já estão respondendo. Espere uma terminar ou pare uma delas e envie de novo.');

const limpar = (r: NodeJS.Timeout | null): null => { if (r) clearTimeout(r); return null; };

export class ServicoChat {
  private o: OpcoesChat;
  private env: Ambiente;
  private tempos: Tempos;
  private ativas = new Map<string, Ativa>();
  private vivos = new Set<ProcessoDoChat>();
  private saindoProcessos = new Set<ProcessoDoChat>();
  private esperandoVaga = 0;
  /** Respostas prontas que o banco recusou: valem no lugar do que está gravado até a gravação dar certo. */
  private naoSalvas = new Map<string, MensagemChat>();
  private versaoBoa: string | null = null;
  /** Leituras da versão em andamento, pelo arquivo: quem pergunta junto espera a mesma. */
  private versoes = new Map<string, Promise<string | null>>();
  private desistir = new AbortController();
  private buscas = 0;
  private usos = 0;
  private saindo = false;

  constructor(o: OpcoesChat) {
    this.o = o;
    this.env = ambienteDoChat(o.env ?? process.env);
    this.tempos = o.tempos ?? TEMPOS;
    try { o.historico.pararInterrompidas(); } catch { /* o app abre mesmo assim */ }
  }

  // ---- consultas

  async disponivel(): Promise<Resp<{ disponivel: boolean; motivo: string | null }>> {
    const v = await this.verificarClaude();
    return ok('motivo' in v ? { disponivel: false, motivo: v.motivo } : { disponivel: true, motivo: null });
  }

  /** Com texto, uma busca por vez: a mais nova derruba a anterior. */
  async listar(busca: string): Promise<Resp<ConversaChat[]>> {
    if (busca.trim() === '') return ok(this.o.historico.listar().map((c) => this.comEstado(c)));
    const esta = ++this.buscas;
    const achadas = await this.o.historico.buscar(busca, () => esta === this.buscas && !this.saindo);
    if (achadas) return ok(achadas.map((c) => this.comEstado(c)));
    return this.saindo ? SAINDO : falha('Uma busca mais nova tomou o lugar desta.');
  }

  abrir(id: string): Resp<{ conversa: ConversaChat; mensagens: MensagemChat[] }> {
    const c = this.o.historico.obter(id);
    return c ? ok({ conversa: this.comEstado(c), mensagens: this.mensagens(id) }) : NAO_ENCONTRADA;
  }

  private comEstado(c: ConversaReg): ConversaChat {
    return { ...c, respondendo: Boolean(this.ativas.get(c.id)?.turno) };
  }

  /** As do banco, com o texto de agora da resposta em andamento. "Escrevendo" sem ninguém respondendo é sobra de uma queda. */
  private mensagens(id: string): MensagemChat[] {
    this.salvarPendentes();
    const t = this.ativas.get(id)?.turno;
    return this.o.historico.mensagens(id).map((m) =>
      (t?.resposta.id === m.id ? { ...t.resposta, texto: t.montador.texto }
        : this.naoSalvas.get(m.id) ?? (m.estado === 'escrevendo' ? { ...m, estado: 'parada' } : m)));
  }

  // ---- ações

  async enviar(id: string | null, texto: string): Promise<Resp<EnvioChat>> {
    const v = await this.verificarClaude();
    // Daqui ao fim não há espera: dois envios juntos não passam os dois pelas conferências.
    const conversa = id === null ? null : this.o.historico.obter(id);
    const recusa = id !== null && !conversa ? NAO_ENCONTRADA : this.recusar(id, v);
    if (recusa || 'motivo' in v) return recusa ?? SAINDO;
    const agora = Date.now();
    const c: ConversaReg = conversa ? { ...conversa, atualizadaEm: agora }
      : { id: randomUUID(), titulo: tituloDaPergunta(texto), criadaEm: agora, atualizadaEm: agora };
    const comum = { conversaId: c.id, erro: null, criadaEm: agora };
    const pergunta: MensagemChat = { ...comum, id: randomUUID(), papel: 'pessoa', texto, estado: 'completa' };
    const resposta: MensagemChat = { ...comum, id: randomUUID(), papel: 'claude', texto: '', estado: 'escrevendo' };
    let anteriores: MensagemChat[] = [];
    try {
      if (conversa) {
        anteriores = this.mensagens(c.id);
        this.o.historico.acrescentar(pergunta, resposta);
      } else {
        this.o.historico.criar(c, pergunta, resposta);
      }
    } catch {
      return falha('Não foi possível salvar a pergunta.');
    }
    return ok(this.comecar(c, pergunta, resposta, anteriores, v.caminho));
  }

  /** Sempre num processo novo: o vivo já conhece a pergunta e a resposta que não serviu. */
  async tentarDeNovo(id: string): Promise<Resp<EnvioChat>> {
    const v = await this.verificarClaude();
    const conversa = this.o.historico.obter(id);
    const recusa = conversa ? this.recusar(id, v) : NAO_ENCONTRADA;
    if (recusa || !conversa || 'motivo' in v) return recusa ?? SAINDO;
    const todas = this.mensagens(id);
    const pergunta = todas.at(-2);
    const ultima = todas.at(-1);
    if (pergunta?.papel !== 'pessoa' || ultima?.papel !== 'claude' || (ultima.estado !== 'erro' && ultima.estado !== 'parada')) {
      return falha('Não há resposta para tentar de novo.');
    }
    const agora = Date.now();
    const resposta: MensagemChat = { ...ultima, texto: '', estado: 'escrevendo', erro: null, criadaEm: agora };
    try {
      this.o.historico.refazer(resposta);
    } catch {
      return falha('Não foi possível salvar a conversa.');
    }
    this.naoSalvas.delete(resposta.id);
    const a = this.ativas.get(id);
    if (a) this.soltar(a);
    return ok(this.comecar({ ...conversa, atualizadaEm: agora }, pergunta, resposta, todas.slice(0, -2), v.caminho));
  }

  parar(id: string): Resp<null> {
    const a = this.ativas.get(id);
    const t = a?.turno;
    if (!a || !t || t.parar) return ok(null);
    t.parar = true;
    if (!t.enviada || !a.processo) {
      this.concluir(a, t, 'parada', null);
      return ok(null);
    }
    a.processo.interromper();
    t.relogioParar = setTimeout(() => {
      if (a.turno !== t) return;
      this.soltar(a, 0);
      this.concluir(a, t, 'parada', null);
    }, this.tempos.parar);
    return ok(null);
  }

  renomear(id: string, titulo: string): Resp<ConversaChat> {
    const c = this.o.historico.renomear(id, titulo);
    if (!c) return NAO_ENCONTRADA;
    const a = this.ativas.get(id);
    if (a) a.conversa = c;
    this.emitir({ tipo: 'conversa', conversa: this.comEstado(c) });
    return ok(this.comEstado(c));
  }

  /** O banco primeiro: se ele falhar, nada muda. */
  apagar(id: string): Resp<null> {
    this.o.historico.apagar(id);
    for (const m of this.naoSalvas.values()) if (m.conversaId === id) this.naoSalvas.delete(m.id);
    const a = this.ativas.get(id);
    if (a) {
      if (a.turno) this.pararRelogios(a.turno);
      a.turno = null;
      this.soltar(a);
    }
    this.emitir({ tipo: 'apagada', conversaId: id });
    return ok(null);
  }

  /** Saída do app: grava já o que veio e espera os processos saírem, até o limite. Depois disso o banco pode fechar. */
  async encerrar(): Promise<void> {
    this.saindo = true;
    for (const a of [...this.ativas.values()]) {
      const t = a.turno;
      this.soltar(a);
      if (t) this.concluir(a, t, 'parada', null);
    }
    this.salvarPendentes();
    this.desistir.abort();
    let relogio: NodeJS.Timeout | undefined;
    const limite = new Promise<void>((r) => { relogio = setTimeout(r, this.tempos.saida); });
    await Promise.race([Promise.allSettled([...[...this.vivos].map((p) => p.encerrar()), ...this.versoes.values()]), limite]);
    clearTimeout(relogio);
  }

  // ---- resposta

  private recusar(id: string | null, v: { caminho: string } | { motivo: string }): { ok: false; erro: string } | null {
    if (this.saindo) return SAINDO;
    if (id !== null && this.ativas.get(id)?.turno) return RESPONDENDO;
    if ('motivo' in v) return falha(v.motivo);
    return [...this.ativas.values()].filter((a) => a.turno).length >= MAX_PROCESSOS ? LOTADO : null;
  }

  private comecar(c: ConversaReg, pergunta: MensagemChat, resposta: MensagemChat, anteriores: MensagemChat[], caminho: string): EnvioChat {
    const a: Ativa = this.ativas.get(c.id) ?? { conversa: c, turno: null, processo: null, relogioOcioso: null, uso: 0 };
    const t: Turno = { resposta, montador: new Montador(), enviada: false, repetir: null, parar: false, relogioParar: null, relogioGravar: null, relogioSilencio: null, previsto: Infinity };
    this.ativas.set(c.id, a);
    a.conversa = c;
    a.turno = t;
    a.uso = ++this.usos;
    a.relogioOcioso = limpar(a.relogioOcioso);
    const conversa = this.comEstado(c);
    this.emitir({ tipo: 'conversa', conversa });
    this.emitir({ tipo: 'atividade', conversaId: c.id, mensagemId: resposta.id, atividade: t.montador.atividade });
    this.agendar(a, t, pergunta.texto, anteriores, caminho);
    return { conversa, pergunta, resposta };
  }

  /** setImmediate: a resposta da chamada sai antes dos eventos do Claude. */
  private agendar(a: Ativa, t: Turno, pergunta: string, anteriores: MensagemChat[], caminho: string): void {
    setImmediate(() => {
      this.perguntar(a, t, pergunta, anteriores, caminho).catch(() => {
        if (a.turno !== t) return;
        this.soltar(a);
        this.concluir(a, t, 'erro', ERRO_GENERICO);
      });
    });
  }

  private async perguntar(a: Ativa, t: Turno, pergunta: string, anteriores: MensagemChat[], caminho: string): Promise<void> {
    if (a.turno !== t) return;
    let contexto: string | null = null;
    t.repetir = a.processo && ((): void => this.agendar(a, t, pergunta, anteriores, caminho));
    if (!a.processo) {
      this.esperandoVaga++;
      try {
        while (a.turno === t && this.vivos.size >= MAX_PROCESSOS) await this.umaSaida();
      } finally {
        this.esperandoVaga--;
      }
      // Sem espera entre achar a vaga e abrir o processo: outra pergunta na fila tomaria a mesma vaga.
      if (a.turno !== t) return; // parada, apagada ou app saindo
      contexto = montarContexto(anteriores);
      this.abrirProcesso(a, caminho);
    }
    t.enviada = true;
    t.montador.ultimoSinal = Date.now();
    t.previsto = Infinity;
    this.vigiar(a, t);
    a.processo?.perguntar(pergunta, contexto);
  }

  /**
   * Servidor que não responde: o Claude Code insiste por minutos sem dizer nada. Com o limite, a pessoa recebe uma explicação
   * e o "Tentar de novo". Raciocínio longo não é silêncio: a API manda sinais enquanto pensa.
   */
  private vigiar(a: Ativa, t: Turno): void {
    t.relogioSilencio = limpar(t.relogioSilencio);
    if (t.parar) return; // o "Parar" tem o prazo dele
    const agora = Date.now();
    if (agora - t.previsto > ATRASO_DE_SONO) t.montador.ultimoSinal = agora; // ninguém falou porque estava tudo parado: mais um período
    const falta = t.montador.ultimoSinal + this.limite(t) - agora;
    if (falta > 0) {
      t.previsto = agora + falta;
      t.relogioSilencio = setTimeout(() => this.vigiar(a, t), falta);
      return;
    }
    this.soltar(a);
    this.concluir(a, t, 'erro', explicarErro(t.montador.desistir()));
  }

  private limite(t: Turno): number {
    if (t.montador.semStream) return this.tempos.semStream;
    return t.montador.atividade?.tipo === 'pesquisando' ? this.tempos.pesquisa : this.tempos.silencio;
  }

  private aoItem(a: Ativa, i: ItemClaude): void {
    const t = a.turno;
    if (!t?.enviada) return;
    t.repetir = null;
    const de = { conversaId: a.conversa.id, mensagemId: t.resposta.id };
    const limite = this.limite(t);
    for (const m of t.montador.receber(i)) {
      this.emitir({ ...de, ...m });
      if (m.tipo === 'texto') t.relogioGravar ??= setTimeout(() => this.gravarParcial(a, t), this.tempos.gravar);
    }
    const fim = t.montador.fim;
    if (!fim) {
      // Acabou a pesquisa ou o pedido sem stream: sem isto, o relógio deles, maior, valeria para o que vem depois.
      if (this.limite(t) < limite) this.vigiar(a, t);
      return;
    }
    if (fim.ok) {
      this.concluir(a, t, 'completa', null);
    } else if (t.parar) {
      this.concluir(a, t, 'parada', null);
    } else {
      this.soltar(a); // depois de um erro, a próxima pergunta começa num processo novo
      this.concluir(a, t, 'erro', explicarErro(fim));
    }
  }

  private gravarParcial(a: Ativa, t: Turno): void {
    t.relogioGravar = null;
    if (a.turno !== t) return;
    try {
      this.o.historico.gravarResposta({ ...t.resposta, texto: t.montador.texto });
    } catch {
      /* a gravação do fim diz à pessoa se não deu */
    }
  }

  private pararRelogios(t: Turno): void {
    t.relogioParar = limpar(t.relogioParar);
    t.relogioGravar = limpar(t.relogioGravar);
    t.relogioSilencio = limpar(t.relogioSilencio);
  }

  private concluir(a: Ativa, t: Turno, estado: 'completa' | 'parada' | 'erro', erro: string | null): void {
    this.pararRelogios(t);
    a.turno = null;
    const mensagem: MensagemChat = { ...t.resposta, texto: t.montador.texto, estado, erro };
    let salva = true;
    try {
      this.o.historico.gravarResposta(mensagem);
    } catch {
      salva = false;
      this.naoSalvas.set(mensagem.id, mensagem);
    }
    if (t.montador.atividade) this.emitir({ tipo: 'atividade', conversaId: mensagem.conversaId, mensagemId: mensagem.id, atividade: null });
    this.emitir({ tipo: 'mensagem', mensagem, salva });
    this.emitir({ tipo: 'conversa', conversa: this.comEstado(a.conversa) });
    if (a.processo) a.relogioOcioso = setTimeout(() => this.soltar(a), this.tempos.ocioso);
    else this.esquecer(a);
  }

  private salvarPendentes(): void {
    for (const m of [...this.naoSalvas.values()]) {
      try {
        this.o.historico.gravarResposta(m);
        this.naoSalvas.delete(m.id);
      } catch {
        return;
      }
    }
  }

  private emitir(e: EventoChat): void {
    try { this.o.emitir(e); } catch { /* janela fechando */ }
  }

  // ---- processos

  /** Programa e versão. A versão boa é lembrada enquanto o arquivo não muda; a ruim é lida de novo, porque a pessoa pode atualizar. */
  private async verificarClaude(): Promise<{ caminho: string } | { motivo: string }> {
    if (this.saindo) return { motivo: SAINDO.erro };
    const caminho = (this.o.acharClaude ?? acharClaude)(this.env);
    if (!caminho) return { motivo: ERRO_SEM_CLAUDE };
    const s = statSync(caminho, { throwIfNoEntry: false });
    const arquivo = `${caminho}|${s?.mtimeMs}|${s?.size}`;
    if (arquivo === this.versaoBoa) return { caminho };
    try { mkdirSync(this.o.pasta, { recursive: true }); } catch { /* a leitura da versão ou a abertura do processo falha e avisa */ }
    let leitura = this.versoes.get(arquivo);
    if (!leitura) {
      leitura = (this.o.lerVersao ?? lerVersao)((this.o.comando ?? montarComando)(caminho, ['--version'], this.env), this.o.pasta, undefined, this.desistir.signal)
        .finally(() => this.versoes.delete(arquivo));
      this.versoes.set(arquivo, leitura);
    }
    const versao = await leitura;
    if (versao === null) return { motivo: ERRO_VERSAO_ILEGIVEL };
    if (!versaoServe(versao)) return { motivo: ERRO_VERSAO_ANTIGA };
    this.versaoBoa = arquivo;
    return { caminho };
  }

  private abrirProcesso(a: Ativa, caminho: string): void {
    mkdirSync(this.o.pasta, { recursive: true });
    const criar = this.o.criarProcesso ?? ((x: OpcoesProcesso): ProcessoDoChat => new ProcessoClaude(x));
    const p = criar({
      comando: (this.o.comando ?? montarComando)(caminho, ARGUMENTOS, this.env), pasta: this.o.pasta, prazoFechar: this.tempos.fechar,
      aoItem: (i) => { if (a.processo === p) this.aoItem(a, i); },
      aoFim: (f) => { if (a.processo === p) this.aoFimProcesso(a, f); },
    });
    a.processo = p;
    this.vivos.add(p);
    void p.terminou.then(() => { this.vivos.delete(p); this.saindoProcessos.delete(p); });
  }

  private aoFimProcesso(a: Ativa, f: FimProcesso): void {
    a.processo = null;
    a.relogioOcioso = limpar(a.relogioOcioso);
    const t = a.turno;
    if (t?.enviada && t.repetir && !t.parar) {
      this.pararRelogios(t);
      t.enviada = false;
      t.repetir();
      return;
    }
    // Saiu antes de receber a pergunta: perguntar() abre outro.
    if (t?.enviada) this.concluir(a, t, t.parar ? 'parada' : 'erro', t.parar ? null : f.opcaoDesconhecida ? ERRO_VERSAO_ANTIGA : ERRO_GENERICO);
    else if (!t) this.esquecer(a);
  }

  /** Separa o processo da conversa e o encerra: o que ele ainda disser não conta. */
  private soltar(a: Ativa, prazo?: number): void {
    a.relogioOcioso = limpar(a.relogioOcioso);
    const p = a.processo;
    a.processo = null;
    if (p) {
      this.saindoProcessos.add(p);
      void p.encerrar(prazo);
    }
    if (!a.turno) this.esquecer(a);
  }

  private esquecer(a: Ativa): void {
    if (this.ativas.get(a.conversa.id) === a) this.ativas.delete(a.conversa.id);
  }

  /** Com 3 vivos, encerra o parado há mais tempo, um para cada pergunta esperando, e termina quando algum sai. */
  private umaSaida(): Promise<void> {
    if (this.saindoProcessos.size < this.esperandoVaga) {
      const parados = [...this.ativas.values()].filter((x) => x.processo && !x.turno).sort((x, y) => x.uso - y.uso);
      if (parados[0]) this.soltar(parados[0]);
    }
    if (this.saindoProcessos.size === 0) throw new Error('sem vaga'); // recusar() não deixa chegar aqui
    return Promise.race([...this.saindoProcessos].map((p) => p.terminou));
  }
}
