import path from 'node:path';
import { ID_TERMINAL, type DadosSubagente, type EstadoSubagentes, type Evento } from '../../shared/eventos.ts';
import { prepararArgumentos, type ContextoLancamento, type ExtrasLancamento } from '../pty-manager.ts';
import { CentralSubagentes } from './central.ts';
import { ObservadorFila } from './fila.ts';
import { prepararHooks, VAR_TERMINAL, type ResultadoHooks } from './hooks-config.ts';

// Painéis de subagente por hooks: prepara <userData>/hooks/, passa --settings a cada Claude aberto pelo app,
// lê a fila e entrega eventos/texto. Nada em ~/.claude é criado ou alterado.
// Nenhuma falha daqui chega a quem chama: o Claude abre como abriria sem o recurso e estado() diz por quê.
export interface OpcoesServico {
  pastaUserData: string;
  fonteHook: string;
  raizProjetos: string;
  nodeDisponivel: boolean;
  aoEvento: (e: Evento) => void;
  aoDados: (d: DadosSubagente) => void;
  intervaloFilaMs?: number;
  intervaloLeitorMs?: number;
  shimAceitaArgumentos?: boolean;
  log?: (m: string) => void;
}
export interface ServicoSubagentes {
  extrasClaude(ctx: ContextoLancamento): ExtrasLancamento | null;
  aoTerminalEncerrado(id: string): void;
  estado(): EstadoSubagentes;
  parar(): void;
}

/** Verificação 2 (docs/superpowers/subagentes-verificacao.md): o shim .cmd repassa --settings com espaço? */
export const SHIM_ACEITA_ARGUMENTOS = true;

const MOTIVO_SHIM_SEM_ARGUMENTOS = 'O Claude instalado (atalho .cmd) não aceita argumentos com espaço.';
const MOTIVO_SHIM_CAMINHO = 'O Claude instalado (atalho .cmd) não aceita o caminho da pasta de dados do app: ele tem um caractere como ! ou %.';
const MAX_CHAVES_LOG = 100;

/** Sem a parte depois de ": ": é onde ficam mensagens de erro do sistema, que trazem caminhos da pessoa. */
const semDetalhe = (m: string): string => m.split(': ')[0]!.slice(0, 120);

export function criarServicoSubagentes(o: OpcoesServico): ServicoSubagentes {
  const shimOk = o.shimAceitaArgumentos ?? SHIM_ACEITA_ARGUMENTOS;
  let parado = false;

  // Log com limite: as 3 primeiras vezes de cada mensagem e depois só na 10ª, 100ª… (uma fila ruim não inunda o log).
  const contagem = new Map<string, number>();
  const registrar = (mensagem: string): void => {
    try {
      const chave = semDetalhe(mensagem);
      const n = (contagem.get(chave) ?? 0) + 1;
      if (!contagem.has(chave) && contagem.size >= MAX_CHAVES_LOG) return;
      contagem.set(chave, n);
      if (n <= 3 || /^10+$/.test(String(n))) o.log?.(n > 3 ? `${chave} (${n} vezes)` : chave);
    } catch { /* o log nunca atrapalha */ }
  };

  let hooks: ResultadoHooks | null = null;
  let central: CentralSubagentes | null = null;
  let fila: ObservadorFila | null = null;
  let motivo: string | null = null;           // por que o recurso não começou
  let motivoLancamento: string | null = null; // por que o último Claude abriu sem painéis

  try {
    hooks = prepararHooks({ pastaUserData: o.pastaUserData, fonteHook: o.fonteHook, nodeDisponivel: o.nodeDisponivel });
    if (!hooks.ok) motivo = hooks.motivo;
  } catch (e) {
    hooks = null;
    motivo = `Não foi possível preparar os hooks: ${(e as Error).message}`;
  }
  if (hooks?.ok) {
    try {
      const c = new CentralSubagentes({
        raizProjetos: o.raizProjetos, aoEvento: o.aoEvento, aoDados: o.aoDados, intervaloLeitorMs: o.intervaloLeitorMs,
        aoDescartar: (m) => registrar(m),
      });
      central = c;
      const f = new ObservadorFila({
        pasta: hooks.pastaFila, intervaloMs: o.intervaloFilaMs, aoSinal: (s) => c.receber(s),
        aoDescartar: (m) => registrar(`linha da fila descartada (${m})`),
      });
      fila = f;
      f.iniciar();
    } catch (e) {
      try { fila?.parar(); } catch { /* ignora */ }
      try { central?.parar(); } catch { /* ignora */ }
      fila = null;
      central = null;
      motivo = `Não foi possível observar a fila de hooks: ${(e as Error).message}`;
    }
  }
  if (motivo) registrar(`painéis de subagente indisponíveis: ${motivo}`);

  return {
    extrasClaude(ctx) {
      try {
        if (parado || !hooks?.ok || !fila || !central) return null;
        if (!ID_TERMINAL.test(ctx.terminalId)) { registrar('id de terminal inválido para os painéis de subagente'); return null; }
        const ext = path.extname(ctx.comando).toLowerCase();
        if (!shimOk && (ext === '.cmd' || ext === '.bat')) {
          motivoLancamento = MOTIVO_SHIM_SEM_ARGUMENTOS;
          return null;
        }
        const args = ['--settings', hooks.arquivoSettings];
        // O gerenciador também confere: se ele recusasse, o Claude abriria sem painéis e o estado diria "disponível".
        if (prepararArgumentos(ctx.comando, args) === null) {
          motivoLancamento = MOTIVO_SHIM_CAMINHO;
          registrar(`painéis de subagente indisponíveis: ${MOTIVO_SHIM_CAMINHO}`);
          return null;
        }
        motivoLancamento = null;
        return { args, env: { [VAR_TERMINAL]: ctx.terminalId } };
      } catch (e) {
        registrar(`falha ao preparar o lançamento: ${(e as Error).message}`);
        return null;
      }
    },
    aoTerminalEncerrado(id) {
      if (parado) return;
      // O fim do subagente pode ter chegado agora mesmo: lê a fila antes de encerrar o que sobrou como "terminal".
      try { fila?.varrerAgora(); } catch (e) { registrar(`falha ao ler a fila: ${(e as Error).message}`); }
      try { central?.encerrarTerminal(id); } catch (e) { registrar(`falha ao encerrar o terminal: ${(e as Error).message}`); }
      try { fila?.esquecerTerminal(id); } catch (e) { registrar(`falha ao limpar a fila: ${(e as Error).message}`); }
    },
    estado() {
      let ativos: EstadoSubagentes['ativos'] = [];
      try { ativos = central && !parado ? central.listarAtivos() : []; } catch { ativos = []; }
      const m = motivo ?? motivoLancamento;
      return { disponivel: m === null, motivo: m, ativos };
    },
    parar() {
      if (parado) return;
      parado = true;
      try { fila?.parar(); } catch { /* ignora */ }
      try { central?.parar(); } catch { /* ignora */ }
    },
  };
}
