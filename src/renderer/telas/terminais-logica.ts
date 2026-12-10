// Lógica pura (sem DOM) da tela de terminais: testada em test/terminais-logica.test.ts.
import type { CliInfo, Resp } from '../../shared/api.ts';
import type { EstadoTerminal, Evento, TipoCli } from '../../shared/eventos.ts';
import { eventoValido } from '../../shared/eventos.ts';
import { ROTULO_CLI } from '../../shared/nome-terminal.ts';
import { modeloClis } from './boas-vindas-modelo.ts';

export interface Transicao { id: string; anterior: EstadoTerminal | null; novo: EstadoTerminal }

/**
 * Último estado conhecido de cada terminal. Guarda também ids que a tela ainda não montou
 * (o evento pode chegar antes da resposta de terminal:criar ou antes de a tela montar).
 * `aoMudar` é chamado só nas transições.
 */
export function criarRegistroEstados(aoMudar?: (t: Transicao) => void) {
  const mapa = new Map<string, EstadoTerminal>();
  return {
    aplicar(e: Evento): Transicao | null {
      if (!eventoValido(e) || e.tipo !== 'terminal.estado') return null;
      const anterior = mapa.get(e.terminalId) ?? null;
      if (anterior === e.estado) return null;
      mapa.set(e.terminalId, e.estado);
      const t = { id: e.terminalId, anterior, novo: e.estado };
      aoMudar?.(t);
      return t;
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

export function contarEmExecucao(estados: (EstadoTerminal | null)[]): number {
  return estados.filter((e) => e === 'ocupado' || e === 'pergunta').length;
}

/**
 * Contagens da barra de status: terminais, quantos deles em execução e painéis recolhidos. O nome do projeto já
 * está no h1: aqui ocuparia o espaço da dica do F6.
 */
export function textoRodape(c: { total: number; emExecucao: number; recolhidos: number }): string {
  if (c.total === 0) return 'Nenhum terminal';
  const terminais = `${c.total} ${c.total === 1 ? 'terminal' : 'terminais'}`;
  const recolhidos = `${c.recolhidos} ${c.recolhidos === 1 ? 'painel recolhido' : 'painéis recolhidos'}`;
  return `${terminais} · ${c.emExecucao} em execução · ${recolhidos}`;
}

/** Aviso falado (região polite) quando um terminal passa a pedir resposta ou não consegue iniciar. */
export function anuncioDeTransicao(titulo: string, anterior: EstadoTerminal | null, novo: EstadoTerminal): string | null {
  if (anterior === novo) return null;
  if (novo === 'pergunta') return `${titulo} precisa da sua resposta`;
  if (novo === 'indisponivel') return `Não foi possível iniciar ${titulo}.`;
  return null;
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

/** Dica do F6 na barra de status: o F6 é a única saída do xterm pelo teclado, nunca some. */
export const DICA_F6_RODAPE = 'F6 sai do terminal para o próximo cartão ou Novo terminal';

/** Frase oculta (aria-describedby) do xterm: como digitar e como sair; só leitura se o terminal não roda. */
export function dicaDoTerminal(aceitaDigitacao: boolean): string {
  const f6 = 'F6 sai do terminal para o cabeçalho do próximo cartão ou para Novo terminal, e Shift+F6 para o cabeçalho deste.';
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

export interface OpcaoTerminal {
  tipo: TipoCli; nome: string; logo: string | null; mono: boolean;
  disponivel: boolean; situacao: 'não encontrada' | null;
}

export function opcoesNovoTerminal(detectadas: CliInfo[]): OpcaoTerminal[] {
  const clis: OpcaoTerminal[] = modeloClis(detectadas).map((c) => ({
    tipo: c.tipo, nome: c.nome, logo: c.logo, mono: c.mono, disponivel: c.encontrada,
    situacao: c.encontrada ? null : 'não encontrada',
  }));
  return [...clis, { tipo: 'comum', nome: ROTULO_CLI.comum, logo: null, mono: false, disponivel: true, situacao: null }];
}

export interface Tamanho { cols: number; rows: number }

export function deveRedimensionar(anterior: Tamanho | null, novo: Tamanho): boolean {
  const valido = (n: number) => Number.isFinite(n) && n >= 1;
  if (!valido(novo.cols) || !valido(novo.rows)) return false;
  return !anterior || anterior.cols !== novo.cols || anterior.rows !== novo.rows;
}

/** Índice onde inserir um item de `ordem` numa lista já ordenada (a ordem das CLIs nos painéis). */
export function posicaoDeInsercao(ordens: number[], ordem: number): number {
  const i = ordens.findIndex((o) => o > ordem);
  return i === -1 ? ordens.length : i;
}

/** Depois de fechar `removido` (terminal do painel ou painel da tela): o seguinte, senão o anterior. */
export function proximoFoco(ids: string[], removido: string): string | null {
  const i = ids.indexOf(removido);
  if (i === -1) return null;
  return ids[i + 1] ?? ids[i - 1] ?? null;
}

/** Estado ao montar o terminal: o instantâneo de `reproduzir` (lido no main junto com os dados) vence. */
export function estadoAoMontar(atual: EstadoTerminal | null, instantaneo: EstadoTerminal | null): EstadoTerminal | null {
  return instantaneo ?? atual;
}

/** Texto do ramo git no cabeçalho do projeto; qualquer falha (canal, leitura) vira "sem git", sem aviso. */
export function textoRamo(r: Resp<string | null> | null): string {
  return r && r.ok && r.dados ? `ramo ${r.dados}` : 'sem git';
}

/**
 * Ir a um terminal do painel `alvo`: expande o painel recolhido e sai do modo maximizado quando outro
 * painel maximizado o esconde; o próprio painel maximizado continua assim.
 */
export function acoesParaFocar(alvo: string, s: { recolhido: boolean; maximizado: string | null }): { expandir: boolean; restaurar: boolean } {
  return { expandir: s.recolhido, restaurar: s.maximizado !== null && s.maximizado !== alvo };
}

/** Onde está o foco quando a lista termina de carregar (`foco`: o data-foco do elemento, se tiver). */
export type FocoAtual = { local: 'principal' | 'nenhum' } | { local: 'elemento'; foco?: string };

/**
 * Pedido de foco que esperou a tela carregar: só vale se ninguém mexeu no foco desde o clique na barra
 * lateral. Ele está no conteúdo principal (navegação), no item clicado ou em lugar nenhum (redesenho).
 */
export function atendeFocoPendente(pendente: string | null, atual: FocoAtual): boolean {
  if (pendente === null) return false;
  return atual.local !== 'elemento' || atual.foco === focoDoTerminal(pendente);
}

/** data-foco do terminal na lista da barra lateral. */
export function focoDoTerminal(id: string): string {
  return `lt-term-${id}`;
}

/** Muda quando um terminal é criado, fechado ou renomeado (a barra lateral só redesenha nesses casos). */
export function assinaturaTerminais(ts: { id: string; nome: string | null }[]): string {
  return JSON.stringify(ts.map((t) => [t.id, t.nome ?? null]));
}

export function rotuloRecolher(titulo: string, recolhido: boolean): string {
  return `${recolhido ? 'Expandir' : 'Recolher'} ${titulo}`;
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

// F6 / Shift+F6: saída do xterm (que fica com Tab) e caminho entre os painéis (`id`: chave do painel).
export type LocalFoco = { tipo: 'pagina' } | { tipo: 'fora' } | { tipo: 'cab' | 'xterm'; id: string };
export type AlvoF6 = { tipo: 'pagina' } | { tipo: 'cab' | 'xterm'; id: string };

/**
 * Paradas em ordem: cabeçalho da página e, para cada painel visível, o cabeçalho e (se aberto) o terminal
 * à vista. Do terminal, F6 vai ao cabeçalho do próximo painel (do último, ao cabeçalho da página) e
 * Shift+F6 ao cabeçalho do mesmo painel. Circular nos dois sentidos.
 */
export function destinoF6(paineis: { id: string; recolhido: boolean }[], atual: LocalFoco, voltando: boolean): AlvoF6 {
  const paradas: AlvoF6[] = [{ tipo: 'pagina' }];
  for (const p of paineis) {
    paradas.push({ tipo: 'cab', id: p.id });
    if (!p.recolhido) paradas.push({ tipo: 'xterm', id: p.id });
  }
  const chave = (p: LocalFoco): string => (p.tipo === 'pagina' || p.tipo === 'fora' ? p.tipo : `${p.tipo}:${p.id}`);
  let i = paradas.findIndex((p) => chave(p) === chave(atual));
  // Terminal de um painel recolhido (o foco ficou lá ao recolher): vale o cabeçalho dele.
  if (i === -1 && atual.tipo === 'xterm') i = paradas.findIndex((p) => chave(p) === `cab:${atual.id}`);
  const n = paradas.length;
  if (i === -1) return paradas[voltando ? n - 1 : Math.min(1, n - 1)]!; // fora das paradas
  return paradas[voltando ? (i - 1 + n) % n : (i + 1) % n]!;
}

export interface LayoutGrade {
  /** grid-template-columns */
  colunas: string;
  /** grid-template-rows */
  linhas: string;
  /** grid-template-areas ('none' quando a posição é automática) */
  areas: string;
  /** Área de cada painel aberto, na ordem do DOM (vazio: posição automática). */
  nomes: string[];
  /** grid-auto-rows */
  linhasAuto: string;
}

const COLUNA = 'minmax(0, 1fr)';
const DUAS = `repeat(2, ${COLUNA})`;

/**
 * Grade dos painéis abertos, ocupando a área toda: 1 inteiro; 2 lado a lado; 3 com o primeiro alto à
 * esquerda e dois empilhados à direita; 4 em 2x2; 5 ou mais em colunas automáticas (mínimo 360px) e
 * linhas iguais (mínimo 160px; abaixo disso a lista rola).
 */
export function layoutGrade(n: number): LayoutGrade {
  const q = Number.isFinite(n) ? Math.max(1, Math.floor(n)) : 1;
  const fixo = (colunas: string, linhas: string, areas: string, nomes: string[]): LayoutGrade =>
    ({ colunas, linhas, areas, nomes, linhasAuto: COLUNA });
  if (q === 1) return fixo(COLUNA, COLUNA, '"a"', ['a']);
  if (q === 2) return fixo(DUAS, COLUNA, '"a b"', ['a', 'b']);
  if (q === 3) return fixo(DUAS, DUAS, '"a b" "a c"', ['a', 'b', 'c']);
  if (q === 4) return fixo(DUAS, DUAS, '"a b" "c d"', ['a', 'b', 'c', 'd']);
  return {
    colunas: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', linhas: 'none', areas: 'none', nomes: [],
    linhasAuto: 'minmax(160px, 1fr)',
  };
}
