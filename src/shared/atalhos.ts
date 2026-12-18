// Atalhos de teclado configuráveis: as ações, as combinações que servem, os conflitos, o que é gravado e a busca. Lógica pura.
// As teclas estão em teclas.ts e o que cada uma já faz sem ser atalho, em teclas-uso.ts.
import { NOMES, caractere, decompor, falaCombinacao, mesmaCombinacao, partesCombinacao, textoCombinacao, type Combinacao } from './teclas.ts';
import { efeitoNoApp, motivoRecusa, perdaNaCli, usoNoEditor } from './teclas-uso.ts';

export {
  comTecla, falaCombinacao, lerTecla, mesmaCombinacao, partesCombinacao, textoCombinacao, type Combinacao, type Leitura, type TeclaEvento,
} from './teclas.ts';
export { cedeParaInterface, type LocalDoFoco } from './teclas-uso.ts';

/** Chave da tabela config: `{ [id da ação]: combinação | null }`, só com o que difere do padrão; null é "sem atalho". */
export const CHAVE_ATALHOS = 'atalhos';

export type IdAcao =
  | 'terminal.novo' | 'terminal.novoMesmaCli' | 'terminal.fechar' | 'terminal.renomear' | 'terminal.expandir' | 'terminal.recolher'
  | 'aba.proxima' | 'aba.anterior' | 'projeto.outro'
  | 'terminal.sairProximo' | 'terminal.sairAnterior' | 'terminal.copiar' | 'terminal.colar'
  | 'app.abrirPasta' | 'app.novaConversa' | 'app.lateral' | 'app.configuracoes'
  | 'arquivo.proximaMudanca' | 'arquivo.mudancaAnterior';

export interface Acao {
  readonly id: IdAcao;
  readonly grupo: string;
  readonly rotulo: string;
  readonly padrao: Combinacao;
  /** Nunca fica sem tecla. */
  readonly obrigatoria?: true;
  /** Só age com o foco no terminal: fora dele, a tecla continua como antes. */
  readonly soNoTerminal?: true;
  /** Com a tecla segurada, age de novo a cada repetição. */
  readonly repete?: true;
}

export const ACOES: readonly Acao[] = [
  { id: 'terminal.novo', grupo: 'Terminais', rotulo: 'Novo terminal', padrao: 'Ctrl+Shift+N' },
  { id: 'terminal.novoMesmaCli', grupo: 'Terminais', rotulo: 'Novo terminal da mesma CLI', padrao: 'Ctrl+Shift+T' },
  { id: 'terminal.fechar', grupo: 'Terminais', rotulo: 'Fechar o terminal à vista', padrao: 'Ctrl+Shift+W' },
  { id: 'terminal.renomear', grupo: 'Terminais', rotulo: 'Renomear o terminal à vista', padrao: 'F2' },
  // Só com a tela dividida (Parâmetros › "Dividir a tela entre os terminais do projeto"); sem ela, a tecla chega à CLI.
  { id: 'terminal.expandir', grupo: 'Terminais', rotulo: 'Expandir ou restaurar o terminal (tela dividida)', padrao: 'Ctrl+Shift+Enter' },
  // Só com 2 ou mais terminais na tela dividida. M, do "minimizar" do Windows, que é o desenho do botão Recolher da aba: o xterm não
  // manda nada à CLI com Ctrl+Shift+letra, e nenhum campo do app nem o editor de arquivo usam a tecla.
  { id: 'terminal.recolher', grupo: 'Terminais', rotulo: 'Recolher terminal', padrao: 'Ctrl+Shift+M' },
  { id: 'aba.proxima', grupo: 'Abas', rotulo: 'Próxima aba', padrao: 'Ctrl+Tab', repete: true },
  { id: 'aba.anterior', grupo: 'Abas', rotulo: 'Aba anterior', padrao: 'Ctrl+Shift+Tab', repete: true },
  { id: 'projeto.outro', grupo: 'Abas', rotulo: 'Ir para o outro projeto à vista', padrao: 'Ctrl+Shift+P' },
  { id: 'terminal.sairProximo', grupo: 'Dentro do terminal', rotulo: 'Sair do terminal para o próximo', padrao: 'F6', obrigatoria: true },
  { id: 'terminal.sairAnterior', grupo: 'Dentro do terminal', rotulo: 'Sair do terminal para o anterior', padrao: 'Shift+F6', obrigatoria: true },
  { id: 'terminal.copiar', grupo: 'Dentro do terminal', rotulo: 'Copiar no terminal', padrao: 'Ctrl+Shift+C', soNoTerminal: true },
  { id: 'terminal.colar', grupo: 'Dentro do terminal', rotulo: 'Colar no terminal', padrao: 'Ctrl+Shift+V', soNoTerminal: true },
  { id: 'app.abrirPasta', grupo: 'Aplicativo', rotulo: 'Abrir pasta', padrao: 'Ctrl+Shift+O' },
  { id: 'app.novaConversa', grupo: 'Aplicativo', rotulo: 'Nova conversa no Chat', padrao: 'Ctrl+Shift+L' },
  { id: 'app.lateral', grupo: 'Aplicativo', rotulo: 'Recolher ou expandir o menu lateral', padrao: 'Ctrl+Shift+B' },
  { id: 'app.configuracoes', grupo: 'Aplicativo', rotulo: 'Abrir Configurações', padrao: 'Ctrl+,' },
  // Só com o foco numa aba de arquivo que tem mudanças: no terminal e nos campos, a tecla continua como antes.
  { id: 'arquivo.proximaMudanca', grupo: 'Aba de arquivo', rotulo: 'Próxima mudança no arquivo', padrao: 'Ctrl+ArrowDown', repete: true },
  { id: 'arquivo.mudancaAnterior', grupo: 'Aba de arquivo', rotulo: 'Mudança anterior no arquivo', padrao: 'Ctrl+ArrowUp', repete: true },
];

const POR_ID = new Map(ACOES.map((a) => [a.id, a]));
export function acaoDe(id: IdAcao): Acao { return POR_ID.get(id)!; }

// ---------- classes de combinação ----------

export type Classe =
  | { classe: 'livre' }
  /** Uma CLI usa a tecla: o usuário decide sabendo o que se perde. */
  | { classe: 'confirmar'; perda: string }
  /** O Windows ou o Electron não entrega a tecla, ou faz outra coisa com ela. */
  | { classe: 'recusada'; motivo: string };

const PADROES: ReadonlySet<Combinacao> = new Set(ACOES.map((a) => a.padrao));

/** As ações que o editor de arquivo trata ele mesmo, antes do campo de texto (editor.ts): a tecla dele não pode ser delas. */
const DO_EDITOR: ReadonlySet<IdAcao> = new Set<IdAcao>(['arquivo.proximaMudanca', 'arquivo.mudancaAnterior']);

/** `id` é a ação que vai usar a tecla: o que se perde fora dos terminais depende dela, e a de mudança no arquivo não fica com
 * tecla que o editor usa. */
export function classificar(c: Combinacao, id?: IdAcao): Classe {
  const p = decompor(c);
  const motivo = motivoRecusa(p);
  if (motivo) return { classe: 'recusada', motivo };
  const doEditor = id && DO_EDITOR.has(id) ? usoNoEditor(p) : null;
  if (doEditor) return { classe: 'recusada', motivo: `No editor de arquivo, ${textoCombinacao(c)} ${doEditor}.` };
  const perda = PADROES.has(c) ? null : perdaNaCli(c, p); // os padrões foram escolhidos por não fazerem falta
  if (!perda) return { classe: 'livre' };
  return { classe: 'confirmar', perda: id && acaoDe(id).soNoTerminal ? perda : perda + efeitoNoApp(p) };
}

/** Valor gravado → combinação, ou null se não está na forma que o app grava ou se a tecla nunca chegaria. */
/** `id`: a ação que vai usar a tecla (a de mudança no arquivo recusa as teclas do editor). */
export function validarCombinacao(v: unknown, id?: IdAcao): Combinacao | null {
  if (typeof v !== 'string') return null;
  const { tecla, shift } = decompor(v);
  const simples = /^[^\s\p{C}]$/u.test(tecla) && caractere(tecla, shift) === tecla;
  if (!simples && !NOMES.has(tecla)) return null;
  return classificar(v, id).classe === 'recusada' ? null : v;
}

// ---------- mapa de atalhos ----------

export type MapaAtalhos = Readonly<Record<IdAcao, Combinacao | null>>;

/** O que o usuário escolheu, sem o que não vale: cada ação com a tecla dela, ou null ("sem atalho"). */
function escolhasGravadas(salvo: unknown): Map<IdAcao, Combinacao | null> {
  const escolhas = new Map<IdAcao, Combinacao | null>();
  if (typeof salvo !== 'object' || salvo === null || Array.isArray(salvo)) return escolhas;
  for (const a of ACOES) {
    if (!Object.hasOwn(salvo, a.id)) continue;
    const v = (salvo as Record<string, unknown>)[a.id];
    if (v === null) { if (!a.obrigatoria) escolhas.set(a.id, null); continue; }
    const c = validarCombinacao(v, a.id);
    if (c) escolhas.set(a.id, c);
  }
  return escolhas;
}

/**
 * Mapa em vigor a partir do valor gravado. Nunca deixa duas ações na mesma tecla, nem "Sair do terminal" sem tecla:
 * 1. as ações obrigatórias ocupam a tecla delas (as duas voltam ao padrão se disputarem a mesma);
 * 2. depois as escolhas do usuário, na ordem da lista; a que encontra a tecla ocupada volta ao padrão;
 * 3. por fim os padrões; se a tecla do padrão foi escolhida para outra ação, esta fica sem atalho.
 */
export function mapaEfetivo(salvo: unknown): MapaAtalhos {
  const escolhas = escolhasGravadas(salvo);
  const mapa: Partial<Record<IdAcao, Combinacao | null>> = {};
  const ocupadas = new Set<Combinacao>();
  const ocupar = (id: IdAcao, c: Combinacao): void => { mapa[id] = c; ocupadas.add(c); };

  const obrigatorias = ACOES.filter((a) => a.obrigatoria);
  const querem = obrigatorias.map((a) => escolhas.get(a.id) ?? a.padrao);
  const disputam = new Set(querem).size < querem.length;
  obrigatorias.forEach((a, i) => ocupar(a.id, disputam ? a.padrao : querem[i]!));

  const outras = ACOES.filter((a) => !a.obrigatoria);
  for (const a of outras) {
    const c = escolhas.get(a.id);
    if (c === null) mapa[a.id] = null;
    else if (c !== undefined && !ocupadas.has(c)) ocupar(a.id, c);
  }
  for (const a of outras) {
    if (a.id in mapa) continue;
    if (ocupadas.has(a.padrao)) mapa[a.id] = null; else ocupar(a.id, a.padrao);
  }
  return mapa as MapaAtalhos;
}

export const MAPA_PADRAO: MapaAtalhos = mapaEfetivo({});

/** Só o que difere do padrão. */
export function diferencas(mapa: MapaAtalhos): Partial<Record<IdAcao, Combinacao | null>> {
  return Object.fromEntries(ACOES.filter((a) => mapa[a.id] !== a.padrao).map((a) => [a.id, mapa[a.id]]));
}

/** O que é gravado: as diferenças e, sem mexer, o que `salvo` tem de ações que só uma versão mais nova conhece. */
export function valorParaGravar(mapa: MapaAtalhos, salvo: unknown): Record<string, unknown> {
  const antes = typeof salvo === 'object' && salvo !== null && !Array.isArray(salvo) ? Object.entries(salvo) : [];
  return { ...Object.fromEntries(antes.filter(([id]) => !POR_ID.has(id as IdAcao))), ...diferencas(mapa) };
}

export function donaDaCombinacao(mapa: MapaAtalhos, c: Combinacao): IdAcao | null {
  return ACOES.find((a) => mesmaCombinacao(mapa[a.id], c))?.id ?? null;
}

export type Proposta =
  | { tipo: 'igual' }
  | { tipo: 'recusada'; motivo: string }
  | { tipo: 'livre'; mapa: MapaAtalhos }
  | { tipo: 'confirmar'; perda: string; mapa: MapaAtalhos }
  /** A tecla é de `outra`, que com a troca fica com `outraFica` (null: sem atalho). */
  | { tipo: 'conflito'; outra: IdAcao; outraFica: Combinacao | null; mapa: MapaAtalhos }
  /** A tecla é de `outra`, que não pode ficar sem, e não há tecla para dar em troca. */
  | { tipo: 'bloqueada'; outra: IdAcao };

/** O que acontece se a ação passar a usar a combinação. Restaurar o padrão é propor o padrão. */
export function propor(mapa: MapaAtalhos, id: IdAcao, c: Combinacao): Proposta {
  const atual = mapa[id];
  if (mesmaCombinacao(atual, c)) return { tipo: 'igual' };
  const classe = classificar(c, id);
  if (classe.classe === 'recusada') return { tipo: 'recusada', motivo: classe.motivo };
  const novo = { ...mapa, [id]: c };
  const outra = donaDaCombinacao(mapa, c);
  if (outra) {
    // Em troca, a outra ação recebe a tecla desta; se esta não tinha (ou a outra não pode ficar com ela: a de mudança no
    // arquivo e uma tecla do editor), volta ao padrão dela, se estiver livre.
    const padrao = acaoDe(outra).padrao;
    const daTroca = atual !== null && classificar(atual, outra).classe !== 'recusada' ? atual : null;
    const outraFica = daTroca ?? (donaDaCombinacao(novo, padrao) ? null : padrao);
    if (outraFica === null && acaoDe(outra).obrigatoria) return { tipo: 'bloqueada', outra };
    return { tipo: 'conflito', outra, outraFica, mapa: { ...novo, [outra]: outraFica } };
  }
  return classe.classe === 'confirmar' ? { tipo: 'confirmar', perda: classe.perda, mapa: novo } : { tipo: 'livre', mapa: novo };
}

export const MOTIVO_OBRIGATORIA = 'Sempre tem uma tecla: é a saída do terminal pelo teclado.';

export function remover(mapa: MapaAtalhos, id: IdAcao): { ok: true; mapa: MapaAtalhos } | { ok: false; motivo: string } {
  return acaoDe(id).obrigatoria ? { ok: false, motivo: MOTIVO_OBRIGATORIA } : { ok: true, mapa: { ...mapa, [id]: null } };
}

// ---------- busca ----------

const normalizar = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Ações cujo nome contém a busca, ou cujo atalho atual tem todas as teclas digitadas ("ctrl n", "shift+f6", "vírgula"). */
/** A busca de Configurações › Atalhos: pelo nome da ação, ou pelas teclas de alguma das combinações dela. */
function achada(busca: string, rotulo: string, combinacoes: readonly (Combinacao | null)[]): boolean {
  const termo = normalizar(busca);
  if (termo === '' || normalizar(rotulo).includes(termo)) return true;
  const digitadas = termo.split(/[\s+]+/).filter(Boolean);
  return digitadas.length > 0 && combinacoes.some((c) => {
    const nomes = c === null ? 'sem atalho' : `${partesCombinacao(c).join(' ')} ${falaCombinacao(c)} ${decompor(c).tecla}`;
    const teclas = normalizar(nomes).split(/\s+/);
    // Uma letra só vale como a tecla inteira: "n" é a tecla N, e não toda tecla que começa com n.
    return digitadas.every((d) => teclas.some((t) => (d.length === 1 ? t === d : t.startsWith(d))));
  });
}

export function filtrarAcoes(mapa: MapaAtalhos, busca: string): Acao[] {
  return ACOES.filter((a) => achada(busca, a.rotulo, [mapa[a.id]]));
}

/** Uma tecla do editor de arquivo: fixa, como no VS Code, e por isso só mostrada em Configurações › Atalhos. */
export interface TeclaFixa {
  readonly rotulo: string;
  readonly teclas: readonly Combinacao[];
}

/** As teclas do editor de arquivo (arquivos/editor.ts e historico.ts). Lá dentro, nenhum atalho do app as toma (cedeParaInterface). */
export const TECLAS_DO_EDITOR: readonly TeclaFixa[] = [
  { rotulo: 'Salvar o arquivo', teclas: ['Ctrl+S'] },
  { rotulo: 'Desfazer', teclas: ['Ctrl+Z'] },
  { rotulo: 'Refazer', teclas: ['Ctrl+Y', 'Ctrl+Shift+Z'] },
  { rotulo: 'Procurar no arquivo', teclas: ['Ctrl+F'] },
];

export function filtrarFixas(busca: string): TeclaFixa[] {
  return TECLAS_DO_EDITOR.filter((t) => achada(busca, t.rotulo, t.teclas));
}
