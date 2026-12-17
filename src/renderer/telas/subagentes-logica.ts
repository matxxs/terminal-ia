// Lógica pura (sem DOM) dos painéis de subagente: testada em test/subagentes-logica.test.ts.
import {
  dadosSubagenteValidos, eventoValido, subagenteAtivoValido, type EstadoSubagentes, type SubagenteAtivo,
} from '../../shared/eventos.ts';
import { donaDaCombinacao, falaCombinacao, type MapaAtalhos } from '../../shared/atalhos.ts';
import { limparNome } from '../../shared/nome-terminal.ts';
import { parteNova } from '../../shared/texto-subagente.ts';
import { fraseDaTecla, juntarFrases } from './terminais-logica.ts';

/** Painéis à vista por terminal, ao lado ou embaixo dele; os demais ficam atrás do botão "+N subagentes". */
export const MAX_SUBAGENTES_VISIVEIS = { aoLado: 3, embaixo: 2 } as const;
export const AVISO_SUBAGENTES_INDISPONIVEIS = 'Painéis de subagente indisponíveis';

/** Frase oculta (aria-describedby) do texto do painel, com as teclas configuradas. */
export function dicaDoSubagente(mapa: MapaAtalhos): string {
  // Ctrl+C também copia no painel (teclaDoPainel), se a pessoa não a deu a outra ação.
  const copiar = [donaDaCombinacao(mapa, 'Ctrl+C') ? null : 'Ctrl+C', mapa['terminal.copiar']].filter((c) => c !== null).map(falaCombinacao);
  return juntarFrases([
    'Somente leitura: mostra o que o subagente está fazendo e fecha sozinho quando ele termina',
    ...fraseDaTecla(mapa, 'terminal.sairProximo', 'vai ao próximo painel ou, do último, à aba do Claude'),
    ...fraseDaTecla(mapa, 'terminal.sairAnterior', 'vai ao painel anterior ou, do primeiro, ao terminal do Claude'),
    'Shift mais Page Up e Shift mais Page Down rolam o texto',
    copiar.length ? `${copiar.join(' ou ')} copia a seleção` : '',
  ]);
}

const prefixoDoTerminal = (terminalId: string): string => `sub:${terminalId}:`;
export const idDoPainel = (terminalId: string, agentId: string): string => prefixoDoTerminal(terminalId) + agentId;

/** O tipo vem de fora: sai sem marcas de direção nem caracteres invisíveis, e não aparece se não sobra nada. */
function comTipo(separador: string, agentType: string): string {
  const tipo = limparNome(agentType);
  return tipo === null ? 'Subagente' : `Subagente${separador}${tipo}`;
}

/** À vista, só o tipo: o pai é o terminal ao lado. O leitor de tela ouve também o nome inteiro do pai. */
export function tituloSubagente(agentType: string, tituloPai: string): { visivel: string; falado: string } {
  return { visivel: comTipo(' · ', agentType), falado: `${comTipo(' ', agentType)} de ${tituloPai}` };
}

/** Aviso falado dos que começaram quase juntos: um só. */
export function anuncioSubagentesIniciados(agentTypes: string[]): string | null {
  if (agentTypes.length === 0) return null;
  return agentTypes.length === 1 ? `${comTipo(' ', agentTypes[0]!)} iniciado` : `${agentTypes.length} subagentes iniciados`;
}

export function textoIndisponivel(motivo: string | null): string {
  return motivo ? `${AVISO_SUBAGENTES_INDISPONIVEIS}: ${motivo}` : AVISO_SUBAGENTES_INDISPONIVEIS;
}

export interface SubOrdem { id: string; terminalId: string; iniciadoEm: number }

/** Os subagentes de cada terminal, na ordem em que começaram. */
export function agruparPorTerminal<T extends SubOrdem>(subs: Iterable<T>): Map<string, T[]> {
  const ordenados = [...subs].sort((a, b) => a.iniciadoEm - b.iniciadoEm || (a.id < b.id ? -1 : 1));
  const grupos = new Map<string, T[]>();
  for (const s of ordenados) grupos.set(s.terminalId, [...(grupos.get(s.terminalId) ?? []), s]);
  return grupos;
}

/** Páginas de até `max`, circulares (a página pedida volta ao começo quando deixa de existir). */
export function dividirSubagentes<T>(ordenados: T[], pagina: number, max: number): { visiveis: T[]; ocultos: number; pagina: number; paginas: number } {
  const paginas = Math.max(1, Math.ceil(ordenados.length / max));
  const p = pagina % paginas;
  const visiveis = ordenados.slice(p * max, p * max + max);
  return { visiveis, ocultos: ordenados.length - visiveis.length, pagina: p, paginas };
}

export const textoFaixaSubagentes = (ocultos: number): string => `+${ocultos} ${ocultos === 1 ? 'subagente' : 'subagentes'}`;
export const rotuloFaixaSubagentes = (ocultos: number, pagina: number, paginas: number): string =>
  `Mostrar outros subagentes: ${ocultos} ${ocultos === 1 ? 'oculto' : 'ocultos'} (página ${pagina + 1} de ${paginas})`;

/** Fechou o painel que tinha o foco: volta ao terminal do Claude pai. Senão, o foco fica onde está. */
export function focoAposFecharSubagente(tinhaFoco: boolean): 'pai' | null {
  return tinhaFoco ? 'pai' : null;
}

/**
 * Volta do F6: 'terminal', (na grade) 'faixa', os painéis à vista, 'aba'. `atual` também pode ser 'mais', o botão "+N subagentes",
 * que vem depois dos painéis; qualquer outro lugar da tela conta como a aba. `comFaixa`: a parte tem a faixa com botões (grade
 * ligada); sem ela, o círculo é o de sempre.
 */
export function destinoF6(paineis: string[], atual: string, voltando: boolean, comFaixa = false): string {
  const volta = ['terminal', ...(comFaixa ? ['faixa'] : []), ...paineis, 'aba'];
  if (atual === 'mais') return volta.at(voltando ? -2 : -1)!;
  const i = volta.includes(atual) ? volta.indexOf(atual) : volta.length - 1;
  return volta.at((i + (voltando ? -1 : 1)) % volta.length)!;
}

export interface TeclaInfo { key: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }

/**
 * Num painel não há o que digitar nem interromper: o xterm dele só rola, e Ctrl+C copia. Os atalhos do app não chegam aqui,
 * e o resto (Tab) passa direto.
 */
export function teclaDoPainel(ev: TeclaInfo): 'rolar' | 'copiar' | null {
  if (ev.key.toLowerCase() === 'c' && ev.ctrlKey && !ev.shiftKey && !ev.altKey && !ev.metaKey) return 'copiar';
  const pagina = ev.key === 'PageUp' || ev.key === 'PageDown';
  return pagina && ev.shiftKey && !ev.ctrlKey && !ev.altKey && !ev.metaKey ? 'rolar' : null;
}

export interface GanchosReceptor {
  /** O terminal está nesta tela (os de outro projeto não estão). */
  temTerminal: (terminalId: string) => boolean;
  /** `aoVivo`: começou com a tela aberta. */
  abrir: (id: string, a: SubagenteAtivo, aoVivo: boolean) => void;
  escrever: (id: string, texto: string) => void;
  fechar: (id: string) => void;
}

export interface Receptor {
  /** De aoEvento e aoDadosSubagente: assine os dois antes de pedir o estado. Até `repor`, o que chega espera. */
  evento(e: unknown): void;
  dados(d: unknown): void;
  /** Uma vez, com a resposta de subagentes.estado() (null: falhou) e os terminais já na tela. */
  repor(estado: EstadoSubagentes | null): void;
  /** O usuário fechou o painel; o subagente continua no Claude. */
  dispensar(id: string): void;
  /** A aba fechou: os painéis dela vão junto. */
  fecharTerminal(terminalId: string): void;
}

/**
 * Decide quando cada painel abre, o que escreve e quando fecha. A resposta do main não tem ordem em relação às mensagens:
 * abre os painéis com ela, repete o que chegou antes e descarta o texto repetido pela posição.
 * `dispensados`: ids que o usuário fechou, com o início da execução escondida; quem chama guarda o mapa, que vale também
 * na próxima vez que a tela abrir. Uma execução mais nova do mesmo id abre outro painel.
 */
export function criarReceptor(g: GanchosReceptor, dispensados: Map<string, number>): Receptor {
  const jaTem = new Map<string, number>(); // painéis abertos: quantos caracteres cada um já cobre
  const inicios = new Map<string, number>(); // painéis abertos: quando começou a execução de cada um
  let fila: (() => void)[] | null = [];
  let aoVivo = false;

  const tratar = (f: () => void): void => { if (fila) fila.push(f); else f(); };
  const abrir = (a: SubagenteAtivo): void => {
    const id = idDoPainel(a.terminalId, a.agentId);
    if (jaTem.has(id) || dispensados.has(id) || !g.temTerminal(a.terminalId)) return;
    jaTem.set(id, a.entregues);
    inicios.set(id, a.iniciadoEm);
    g.abrir(id, a, aoVivo);
    // O main guarda até 200 KB de cada um: se passou disso, uma linha marca o que falta entre o guardado e o que vem agora.
    const falta = a.entregues > a.texto.length ? `${a.texto === '' || a.texto.endsWith('\n') ? '' : '\r\n'}[…]\r\n` : '';
    if (a.texto + falta) g.escrever(id, a.texto + falta);
  };
  const fechar = (id: string): void => { inicios.delete(id); if (jaTem.delete(id)) g.fechar(id); };

  return {
    evento(e) {
      if (!eventoValido(e)) return;
      if (e.tipo === 'subagente.iniciado') {
        const { terminalId, sessionId, agentId, agentType, ts } = e;
        tratar(() => { abrir({ terminalId, sessionId, agentId, agentType, texto: '', entregues: 0, iniciadoEm: ts }); });
      } else if (e.tipo === 'subagente.encerrado') {
        const id = idDoPainel(e.terminalId, e.agentId);
        tratar(() => { dispensados.delete(id); fechar(id); });
      }
    },
    dados(d) {
      if (!dadosSubagenteValidos(d)) return;
      const id = idDoPainel(d.terminalId, d.agentId);
      tratar(() => {
        const antes = jaTem.get(id);
        if (antes === undefined) return;
        const parte = parteNova(antes, d);
        jaTem.set(id, parte.jaTem);
        if (parte.texto) g.escrever(id, parte.texto);
      });
    },
    repor(estado) {
      const espera = fila ?? [];
      fila = null;
      const ativos = (estado?.ativos ?? []).filter(subagenteAtivoValido);
      if (estado) { // os que terminaram com a tela fechada, ou que já estão em outra execução
        const emAndamento = new Map(ativos.map((a) => [idDoPainel(a.terminalId, a.agentId), a.iniciadoEm]));
        for (const [id, inicio] of dispensados) {
          const agora = emAndamento.get(id);
          if (agora === undefined || agora > inicio) dispensados.delete(id);
        }
      }
      for (const a of ativos) abrir(a);
      for (const f of espera) f();
      aoVivo = true;
    },
    dispensar(id) { dispensados.set(id, inicios.get(id) ?? 0); fechar(id); },
    fecharTerminal(terminalId) {
      for (const id of [...jaTem.keys()]) if (id.startsWith(prefixoDoTerminal(terminalId))) fechar(id);
    },
  };
}
