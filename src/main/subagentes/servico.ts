import path from 'node:path';
import { ID_TERMINAL, type DadosSubagente, type EstadoSubagentes, type Evento } from '../../shared/eventos.ts';
import { prepararArgumentos, type ContextoLancamento, type ExtrasLancamento } from '../pty-manager.ts';
import { CentralSubagentes } from './central.ts';
import { apagarFilasVelhas, ObservadorFila } from './fila.ts';
import { pastaDaFila, prepararHooks, VAR_TERMINAL } from './hooks-config.ts';
import { raizServe } from './transcript.ts';

// Painéis de subagente por hooks: prepara <userData>/hooks/, passa --settings a cada Claude aberto pelo app,
// lê a fila e entrega eventos/texto. Nada em ~/.claude é criado ou alterado.
// Nenhuma falha daqui chega a quem chama: o Claude abre como abriria sem o recurso e estado() diz por quê.
export interface OpcoesServico {
  pastaUserData: string;
  fonteHook: string;
  /** A da conta Principal. */
  raizProjetos: string;
  /** A da conta em que cada terminal abriu. Ausente: raizProjetos para todos. */
  raizDoTerminal?: (terminalId: string) => string;
  nodeDisponivel: boolean;
  /** A opção de Configurações, lida ao criar o serviço e a cada Claude. Se lançar, vale ligada. */
  ligado?: () => boolean;
  aoEvento: (e: Evento) => void;
  aoDados: (d: DadosSubagente) => void;
  /** SessionStart de um Claude aberto pelo app, com ou sem os painéis: o código da conversa daquele terminal. */
  aoConversa?: (terminalId: string, conversa: string) => void;
  intervaloFilaMs?: number;
  intervaloLeitorMs?: number;
  shimAceitaArgumentos?: boolean;
  log?: (m: string) => void;
  /** Por que as conversas do Claude não ficam guardadas (o main põe "[retomada]" na frente). Só log: nada muda na tela. */
  logRetomada?: (m: string) => void;
}
export interface ServicoSubagentes {
  extrasClaude(ctx: ContextoLancamento): ExtrasLancamento | null;
  aoTerminalEncerrado(id: string): void;
  /** A pessoa fechou o painel deste subagente. */
  dispensar(terminalId: string, agentId: string): void;
  estado(): EstadoSubagentes;
  parar(): void;
}

/** Verificação 2 (docs/superpowers/subagentes-verificacao.md): o shim .cmd repassa --settings com espaço? */
export const SHIM_ACEITA_ARGUMENTOS = true;

const MOTIVO_SHIM_SEM_ARGUMENTOS = 'O Claude instalado (atalho .cmd) não aceita argumentos com espaço.';
const MOTIVO_SHIM_CAMINHO = 'O Claude instalado (atalho .cmd) não aceita o caminho da pasta de dados do app: ele tem um caractere como ! ou %.';
const MOTIVO_RAIZ = 'A pasta de projetos do Claude não é um caminho comum do disco (precisa ser absoluto, com unidade, sem caminho de rede).';
/** Um hook que chega depois do fechamento recria a fila do terminal: esta segunda limpeza a apaga de novo. */
const ATRASO_LIMPEZA_MS = 5000;

/** Sem a parte depois de ": ": é onde ficam mensagens de erro do sistema, que trazem caminhos da pessoa. */
const semDetalhe = (m: string): string => m.split(': ')[0]!.slice(0, 120);
const codigoDe = (e: unknown): string => {
  const c = (e as { code?: unknown } | null)?.code;
  return typeof c === 'string' && /^[A-Z0-9_]{2,30}$/.test(c) ? c : 'desconhecido';
};
/** Motivo mostrado à pessoa: parte fixa em português + código do erro, sem a mensagem do sistema nem caminhos. */
function motivoLimpo(m: string): string {
  if (!m.includes(': ')) return m;
  const codigo = /\b(E[A-Z0-9]{2,})\b/.exec(m)?.[1];
  return `${semDetalhe(m)}${codigo ? ` (código ${codigo})` : ''}.`;
}

export function criarServicoSubagentes(o: OpcoesServico): ServicoSubagentes {
  const shimOk = o.shimAceitaArgumentos ?? SHIM_ACEITA_ARGUMENTOS;
  const ligado = (): boolean => { try { return o.ligado?.() ?? true; } catch { return true; } };
  let parado = false;

  // Log com limite: as 3 primeiras vezes de cada mensagem e depois só na 10ª, 100ª… (uma fila ruim não inunda o log).
  const contagem = new Map<string, number>();
  const registrar = (mensagem: string, log: ((m: string) => void) | undefined = o.log): void => {
    try {
      const chave = semDetalhe(mensagem);
      const n = (contagem.get(chave) ?? 0) + 1;
      contagem.set(chave, n);
      if (n <= 3 || /^10+$/.test(String(n))) log?.(n > 3 ? `${chave} (${n} vezes)` : chave);
    } catch { /* o log nunca atrapalha */ }
  };
  // Sem o gancho do SessionStart, a aba do Claude não volta com a conversa ao reabrir o app: o log diz por quê.
  const semCapturaAqui = (m: string): void => { registrar(`a conversa deste Claude não fica guardada - ${m}`, o.logRetomada); };

  let central: CentralSubagentes | null = null;
  let fila: ObservadorFila | null = null;
  let motivo: string | null = null;           // por que o recurso não começou
  let motivoLancamento: string | null = null; // por que o último Claude abriu sem painéis
  const limpezas = new Set<ReturnType<typeof setTimeout>>();

  /** `onde`: em que contas o motivo vale; vazio, em todas. */
  const avisarInicio = (m: string, onde = ''): void => {
    registrar(`painéis de subagente indisponíveis${onde} - ${m}`);
    registrar(`as conversas do Claude${onde} não ficam guardadas - ${m}`, o.logRetomada);
  };
  const falhaInicio = (m: string): void => { motivo = m; avisarInicio(m); };
  const semPaineisAqui = (m: string): void => { motivoLancamento = m; registrar(`painéis de subagente indisponíveis neste lançamento - ${m}`); };
  const falhaLancamento = (m: string): null => {
    semPaineisAqui(m);
    semCapturaAqui(m);
    return null;
  };

  /** Prepara os arquivos e liga a central e a fila. Pode ser repetida: só age enquanto a fila não existe. */
  const iniciar = (): void => {
    if (fila || parado) return;
    motivo = null;
    let pastaFila: string;
    try {
      const h = prepararHooks({ pastaUserData: o.pastaUserData, fonteHook: o.fonteHook, nodeDisponivel: o.nodeDisponivel });
      if (!h.ok) { falhaInicio(motivoLimpo(h.motivo)); return; }
      pastaFila = h.pastaFila;
    } catch (e) {
      falhaInicio(`Não foi possível preparar os hooks (código ${codigoDe(e)}).`);
      return;
    }
    try {
      // Raiz que a central recusaria: só a Principal fica sem o recurso. As contas extras têm a delas, conferida em cada lançamento.
      if (!raizServe(o.raizProjetos, process.platform)) { motivoLancamento = MOTIVO_RAIZ; avisarInicio(MOTIVO_RAIZ, ' na conta Principal'); }
      const c = new CentralSubagentes({
        raizProjetos: o.raizProjetos, raizDoTerminal: o.raizDoTerminal, aoEvento: o.aoEvento, aoDados: o.aoDados, intervaloLeitorMs: o.intervaloLeitorMs,
        aoDescartar: (m) => registrar(m),
      });
      central = c;
      const f = new ObservadorFila({
        pasta: pastaFila, intervaloMs: o.intervaloFilaMs, aoSinal: (s) => c.receber(s),
        aoConversa: (id, conversa) => {
          try { o.aoConversa?.(id, conversa); } catch (e) { registrar(`falha ao guardar a conversa (código ${codigoDe(e)})`); }
        },
        aoDescartar: (m) => registrar(`linha da fila descartada (${m})`),
      });
      fila = f;
      f.iniciar();
    } catch (e) {
      try { fila?.parar(); } catch { /* ignora */ }
      try { central?.parar(); } catch { /* ignora */ }
      fila = null;
      central = null;
      falhaInicio(`Não foi possível observar a fila de hooks (código ${codigoDe(e)}).`);
    }
  };
  try { apagarFilasVelhas(pastaDaFila(o.pastaUserData)); } catch { /* pasta de dados inválida: iniciar() diz por quê */ }
  // Sempre, com ou sem os painéis: o SessionStart de cada Claude guarda o código da conversa da aba (retomada ao reabrir).
  iniciar();

  return {
    extrasClaude(ctx) {
      try {
        if (parado) return null;
        // Desligada: sem os painéis, mas com o gancho que guarda o código da conversa (claude-sessao.json).
        const paineis = ligado();
        if (!fila) iniciar(); // uma falha passageira (pasta ocupada, antivírus) não dura até o app reiniciar
        if (!fila || !central) return null;
        if (!ID_TERMINAL.test(ctx.terminalId)) {
          registrar('id de terminal inválido para os painéis de subagente');
          semCapturaAqui('id de terminal inválido');
          return null;
        }
        // Sem a pasta desta conta não há painel, e o estado diz por quê. O gancho da conversa não depende dela: a conta extra o mantém.
        const raiz = central.raizDe(ctx.terminalId);
        const semPasta = !raizServe(raiz, process.platform);
        if (semPasta && raiz === o.raizProjetos) return falhaLancamento(MOTIVO_RAIZ); // a Principal abre sem extras, como sempre
        const ext = path.extname(ctx.comando).toLowerCase();
        if (!shimOk && (ext === '.cmd' || ext === '.bat')) return falhaLancamento(MOTIVO_SHIM_SEM_ARGUMENTOS);
        // O app pode ficar dias aberto: uma limpeza ou um antivírus pode ter apagado os arquivos. Só regrava o que mudou.
        const h = prepararHooks({ pastaUserData: o.pastaUserData, fonteHook: o.fonteHook, nodeDisponivel: o.nodeDisponivel });
        if (!h.ok) return falhaLancamento(motivoLimpo(h.motivo));
        const args = ['--settings', paineis && !semPasta ? h.arquivoSettings : h.arquivoSessao];
        // O gerenciador também confere: se ele recusasse, o Claude abriria sem painéis e o estado diria "disponível".
        if (prepararArgumentos(ctx.comando, args) === null) return falhaLancamento(MOTIVO_SHIM_CAMINHO);
        motivoLancamento = null;
        if (semPasta) semPaineisAqui(MOTIVO_RAIZ);
        return { args, env: { [VAR_TERMINAL]: ctx.terminalId } };
      } catch (e) {
        registrar(`falha ao preparar o lançamento (código ${codigoDe(e)})`);
        semCapturaAqui(`falha ao preparar o lançamento (código ${codigoDe(e)})`);
        return null;
      }
    },
    aoTerminalEncerrado(id) {
      if (parado) return;
      // O fim do subagente pode ter chegado agora mesmo: lê a fila antes de encerrar o que sobrou como "terminal".
      try { fila?.varrerAgora(); } catch (e) { registrar(`falha ao ler a fila (código ${codigoDe(e)})`); }
      try { central?.encerrarTerminal(id); } catch (e) { registrar(`falha ao encerrar o terminal (código ${codigoDe(e)})`); }
      try { fila?.esquecerTerminal(id); } catch (e) { registrar(`falha ao limpar a fila (código ${codigoDe(e)})`); }
      if (!fila || parado) return; // os avisos acima podem ter chamado parar()
      const t = setTimeout(() => {
        limpezas.delete(t);
        try { fila?.esquecerTerminal(id); } catch { /* ignora */ }
      }, ATRASO_LIMPEZA_MS);
      t.unref?.();
      limpezas.add(t);
    },
    dispensar(terminalId, agentId) {
      if (!parado) central?.dispensar(terminalId, agentId);
    },
    estado() {
      let ativos: EstadoSubagentes['ativos'] = [];
      try { ativos = central && !parado ? central.listarAtivos() : []; } catch { ativos = []; }
      const m = ligado() ? motivo ?? motivoLancamento : null; // desligada pela pessoa não é falha: sem aviso
      return { disponivel: m === null, motivo: m, ativos };
    },
    parar() {
      if (parado) return;
      parado = true;
      for (const t of limpezas) clearTimeout(t);
      limpezas.clear();
      try { fila?.parar(); } catch { /* ignora */ }
      try { central?.parar(); } catch { /* ignora */ }
    },
  };
}
