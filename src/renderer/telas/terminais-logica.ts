// Lógica pura (sem DOM) da tela de terminais: testada em test/terminais-logica.test.ts.
import type { CliInfo, Resp } from '../../shared/api.ts';
import type { EstadoTerminal, Evento, TipoCli } from '../../shared/eventos.ts';
import { eventoValido } from '../../shared/eventos.ts';
import { ROTULO_CLI } from '../../shared/nome-terminal.ts';
import { temStatus } from './abas-logica.ts';
import { modeloClis } from './boas-vindas-modelo.ts';

export interface Transicao { id: string; anterior: EstadoTerminal | null; novo: EstadoTerminal }

/**
 * Último estado conhecido de cada terminal. Guarda também ids que a tela ainda não montou
 * (o evento pode chegar antes da resposta de terminal:criar ou antes de a tela montar).
 */
export function criarRegistroEstados() {
  const mapa = new Map<string, EstadoTerminal>();
  return {
    aplicar(e: Evento): Transicao | null {
      if (!eventoValido(e) || e.tipo !== 'terminal.estado') return null;
      const anterior = mapa.get(e.terminalId) ?? null;
      if (anterior === e.estado) return null;
      mapa.set(e.terminalId, e.estado);
      return { id: e.terminalId, anterior, novo: e.estado };
    },
    obter(id: string): EstadoTerminal | null { return mapa.get(id) ?? null; },
    esquecer(id: string): void { mapa.delete(id); },
  };
}
export type RegistroEstados = ReturnType<typeof criarRegistroEstados>;

/**
 * Pedaços de saída que chegaram enquanto `reproduzir` estava pendente. O main manda os dados e a
 * resposta pelo mesmo canal, em ordem: o que chegou antes da resposta já está no fim da reprodução.
 * Descarta o maior prefixo dos pendentes cuja concatenação é sufixo da reprodução e devolve o resto,
 * em ordem (se a ordem não valer, nada se perde).
 */
export function aposReproducao(reproducao: string, pendentes: string[]): string[] {
  for (let k = pendentes.length; k > 0; k--) {
    if (reproducao.endsWith(pendentes.slice(0, k).join(''))) return pendentes.slice(k);
  }
  return pendentes.slice();
}

/**
 * Aviso falado (região polite) quando um terminal passa a pedir resposta ou não consegue iniciar. O terminal comum não
 * tem status, mas a falha ao iniciar é um erro, e vale para ele também.
 */
export function anuncioDeTransicao(
  t: { tipo: TipoCli; titulo: string }, anterior: EstadoTerminal | null, novo: EstadoTerminal,
): string | null {
  if (anterior === novo) return null;
  if (novo === 'pergunta' && temStatus(t.tipo)) return `${t.titulo} precisa da sua resposta`;
  if (novo === 'indisponivel') return `Não foi possível iniciar ${t.titulo}.`;
  return null;
}

/** Aviso dos terminais fora da vista que terminaram sozinhos quase juntos: um só, com os nomes se forem poucos. */
export function avisoDeEncerrados(titulos: string[]): string | null {
  if (titulos.length === 0) return null;
  if (titulos.length === 1) return `${titulos[0]} foi encerrado`;
  const quais = titulos.length <= 3 ? new Intl.ListFormat('pt-BR').format(titulos) : `${titulos.length} terminais`;
  return `${quais} foram encerrados`;
}

/** Explicação mostrada acima do xterm quando o terminal não roda mais (ele ficaria em branco ou parado). */
export function notaDoEstado(e: EstadoTerminal | null): string | null {
  if (e === 'indisponivel') {
    return 'Não foi possível iniciar este terminal. Confira se a CLI está instalada e se a pasta do projeto existe; depois feche este terminal e crie outro.';
  }
  if (e === 'encerrado') {
    return 'Este terminal foi encerrado: o processo terminou ou o app foi fechado. Abra um novo terminal para continuar.';
  }
  return null;
}

/** Frase oculta (aria-describedby) do xterm: como digitar e como sair, que só é dito aqui; só leitura se ele não roda. */
export function dicaDoTerminal(aceitaDigitacao: boolean): string {
  const f6 = 'F6 sai do terminal para a aba dele.';
  return aceitaDigitacao
    ? `Digite direto no terminal. ${f6} Ctrl+Shift+C copia a seleção e Ctrl+Shift+V cola.`
    : `Terminal somente leitura: a digitação é ignorada. ${f6} Ctrl+Shift+C copia a seleção.`;
}

/** Terminal que não roda mais (encerrado ou que não iniciou): a digitação no xterm é descartada. */
export function aceitaEntrada(e: EstadoTerminal | null): boolean {
  return e !== 'encerrado' && e !== 'indisponivel';
}

export function precisaConfirmarFechar(e: EstadoTerminal | null): boolean {
  return aceitaEntrada(e);
}

export interface TeclaInfo { type: string; key: string; code: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }

/**
 * Ctrl+Shift+C / Ctrl+Shift+V no xterm são do app (copiar a seleção / colar); Ctrl+C e Ctrl+V seguem
 * para a CLI (interromper etc.). Vale a tecla física (code) ou a letra, para layouts diferentes.
 */
export function atalhoAreaTransferencia(ev: TeclaInfo): 'copiar' | 'colar' | null {
  if (!ev.ctrlKey || !ev.shiftKey || ev.altKey || ev.metaKey) return null;
  const letra = ev.key.toLowerCase();
  if (ev.code === 'KeyC' || letra === 'c') return 'copiar';
  if (ev.code === 'KeyV' || letra === 'v') return 'colar';
  return null;
}

export interface OpcaoTerminal { tipo: TipoCli; nome: string; disponivel: boolean; situacao: 'não encontrada' | null }

/**
 * `detectadas` null: a procura pelas CLIs não terminou. Todas podem ser escolhidas; se a CLI não existir, o próprio
 * terminal diz que não iniciou e por quê.
 */
export function opcoesNovoTerminal(detectadas: CliInfo[] | null): OpcaoTerminal[] {
  const clis = modeloClis(detectadas ?? []).map((c): OpcaoTerminal => {
    const disponivel = detectadas === null || c.encontrada;
    return { tipo: c.tipo, nome: c.nome, disponivel, situacao: disponivel ? null : 'não encontrada' };
  });
  return [...clis, { tipo: 'comum', nome: ROTULO_CLI.comum, disponivel: true, situacao: null }];
}

export interface Tamanho { cols: number; rows: number }

export function deveRedimensionar(anterior: Tamanho | null, novo: Tamanho): boolean {
  const valido = (n: number) => Number.isFinite(n) && n >= 1;
  if (!valido(novo.cols) || !valido(novo.rows)) return false;
  return !anterior || anterior.cols !== novo.cols || anterior.rows !== novo.rows;
}

/** Estado ao montar o terminal: o instantâneo de `reproduzir` (lido no main junto com os dados) vence. */
export function estadoAoMontar(atual: EstadoTerminal | null, instantaneo: EstadoTerminal | null): EstadoTerminal | null {
  return instantaneo ?? atual;
}

/** Texto do ramo git no rodapé; qualquer falha (canal, leitura) vira "sem git", sem aviso. */
export function textoRamo(r: Resp<string | null> | null): string {
  return r && r.ok && r.dados ? `ramo ${r.dados}` : 'sem git';
}

// Respostas que o próprio xterm gera ao processar perguntas na saída: posição do cursor (CSI…R),
// atributos do dispositivo (CSI ?…c / CSI >…c), status (CSI…n), modos (CSI ?…$y), teclado (CSI ?…u),
// cores e afins (OSC … BEL/ST).
const RESPOSTA = /(?:\x1b\[[\d;]*R|\x1b\[[?>][\d;]*c|\x1b\[\d*n|\x1b\[\?[\d;]*\$y|\x1b\[\?[\d;]*u|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\))/y;

/** true se `d` é só uma (ou mais) respostas automáticas do terminal, sem nada digitado junto. */
export function ehRespostaAutomatica(d: string): boolean {
  if (d === '') return false;
  RESPOSTA.lastIndex = 0;
  let i = 0;
  while (i < d.length) {
    RESPOSTA.lastIndex = i;
    const m = RESPOSTA.exec(d);
    if (!m || m[0].length === 0) return false;
    i += m[0].length;
  }
  return true;
}
