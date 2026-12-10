// Lógica pura (sem DOM) do editor "Criar o meu": rascunho, o que falta para salvar e id do tema novo.
import { CORES_TEMA, PARES_CONTRASTE, falhasContraste, razaoContraste, validarTema } from '../../shared/temas.ts';
import type { CorTema, Tema } from '../../shared/temas.ts';
import { temTextoVisivel } from '../../shared/nome.ts';
import { formatarRazao, idLivre, normalizarBusca, type TemaPessoal } from './aparencia-logica.ts';

/** `ajudaClaro`: nos temas claros, quando a cor aparece em outro lugar do app. */
export interface CampoCor { cor: CorTema; rotulo: string; ajuda: string; ajudaClaro?: string }

export const GRUPOS_CORES: readonly { titulo: string; cores: readonly CampoCor[] }[] = [
  { titulo: 'Superfícies', cores: [
    { cor: 'principal', rotulo: 'Fundo da tela', ajuda: 'Atrás dos cartões' },
    { cor: 'painel', rotulo: 'Cartões', ajuda: 'Também menu lateral e janelas', ajudaClaro: 'Também janelas e avisos' },
    { cor: 'fundo', rotulo: 'Fundo do terminal', ajuda: 'Também campos', ajudaClaro: 'Também menu lateral e campos' },
    { cor: 'borda', rotulo: 'Bordas', ajuda: 'Cartões e divisórias' },
    { cor: 'bordaCampo', rotulo: 'Borda dos campos', ajuda: 'Campos e etiquetas' },
  ] },
  { titulo: 'Texto', cores: [
    { cor: 'texto', rotulo: 'Texto', ajuda: 'Títulos, textos e terminal' },
    { cor: 'suave', rotulo: 'Texto secundário', ajuda: 'Descrições e legendas' },
  ] },
  { titulo: 'Destaque', cores: [
    { cor: 'acento', rotulo: 'Cor de destaque', ajuda: 'Botão principal e seleção' },
    { cor: 'sobreAcento', rotulo: 'Texto sobre o destaque', ajuda: 'Dentro do botão principal' },
    { cor: 'acentoTexto', rotulo: 'Destaque em textos', ajuda: 'Contorno do foco e azul do terminal' },
  ] },
  { titulo: 'Cores do terminal', cores: [
    { cor: 'verde', rotulo: 'Verde', ajuda: 'Sucesso' },
    { cor: 'amarelo', rotulo: 'Amarelo', ajuda: 'Atenção' },
    { cor: 'vermelho', rotulo: 'Vermelho', ajuda: 'Erro' },
  ] },
];

const ROTULO = Object.fromEntries(GRUPOS_CORES.flatMap((g) => g.cores).map((c) => [c.cor, c.rotulo])) as Record<CorTema, string>;
const ONDE: Partial<Record<CorTema, string>> = {
  fundo: 'no fundo do terminal', painel: 'nos cartões', principal: 'no fundo da tela', acento: 'na cor de destaque',
};

export interface Rascunho {
  nome: string;
  escuro: boolean;
  /** Última cor válida de cada campo (é o que a prévia mostra). */
  cores: Readonly<Record<CorTema, string>>;
  /** Campos com um texto que ainda não é uma cor. */
  invalidas: readonly CorTema[];
}

const coresDe = (t: Tema): Record<CorTema, string> => Object.fromEntries(CORES_TEMA.map((c) => [c, t[c]])) as Record<CorTema, string>;
const limparNome = (nome: string): string => nome.trim().replace(/\s+/g, ' ');

export function rascunhoDe(base: Tema, nome = ''): Rascunho {
  return { nome, escuro: base.escuro, cores: coresDe(base), invalidas: [] };
}

export function trocarBase(r: Rascunho, base: Tema): Rascunho {
  return rascunhoDe(base, r.nome);
}

export function coresMudaram(r: Rascunho, base: Tema): boolean {
  return r.escuro !== base.escuro || r.invalidas.length > 0 || CORES_TEMA.some((c) => r.cores[c] !== base[c]);
}

export function rascunhoMudou(r: Rascunho, base: Tema, nomeInicial = ''): boolean {
  return limparNome(r.nome) !== limparNome(nomeInicial) || coresMudaram(r, base);
}

export function normalizarHex(texto: string): string | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(texto.trim());
  return m ? `#${m[1]!.toLowerCase()}` : null;
}

export function mudarCor(r: Rascunho, cor: CorTema, texto: string): Rascunho {
  const hex = normalizarHex(texto);
  const outras = r.invalidas.filter((c) => c !== cor);
  return hex ? { ...r, cores: { ...r.cores, [cor]: hex }, invalidas: outras } : { ...r, invalidas: [...outras, cor] };
}

export interface ItemFalha { cor: CorTema; rotulo: string; detalhe: string }
export interface Avaliacao {
  /** Uma linha por cor que não chega ao contraste mínimo em alguma superfície. */
  falhas: ItemFalha[];
  /** Menor razão de cada cor que tem mínimo. Pares com uma cor pela metade ficam de fora: o valor seria o da cor anterior. */
  razoes: Partial<Record<CorTema, number>>;
  /** O que falta para salvar; null quando pode. */
  motivo: string | null;
}

function enumerar(partes: readonly string[]): string {
  return partes.length < 2 ? partes.join('') : `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`;
}
const contarCores = (n: number): string => `${n} ${n === 1 ? 'cor' : 'cores'}`;

export function avaliar(r: Rascunho): Avaliacao {
  const razoes: Partial<Record<CorTema, number>> = {};
  const inteiro = ({ cor, sobre }: { cor: CorTema; sobre: CorTema }): boolean => !r.invalidas.includes(cor) && !r.invalidas.includes(sobre);
  for (const { cor, sobre } of PARES_CONTRASTE.filter(inteiro)) razoes[cor] = Math.min(razoes[cor] ?? Infinity, razaoContraste(r.cores[cor], r.cores[sobre]));
  const brutas = falhasContraste(r.cores).filter(inteiro);
  const falhas = [...new Set(brutas.map((f) => f.cor))].map((cor) => {
    const desta = brutas.filter((f) => f.cor === cor);
    const onde = enumerar(desta.map((f) => `${formatarRazao(f.razao)} ${ONDE[f.sobre]}`));
    return { cor, rotulo: ROTULO[cor], detalhe: `${onde}; o mínimo é ${String(desta[0]!.minimo).replace('.', ',')}:1` };
  });
  const falta: string[] = [];
  if (!temTextoVisivel(r.nome)) falta.push('dar um nome ao tema');
  if (r.invalidas.length > 0) falta.push(`corrigir ${contarCores(r.invalidas.length)} fora do formato #rrggbb`);
  if (falhas.length > 0) {
    const quais = falhas.slice(0, 3).map((f) => f.rotulo).join(', ') + (falhas.length > 3 ? '…' : '');
    falta.push(`acertar o contraste de ${contarCores(falhas.length)} (${quais})`);
  }
  return { falhas, razoes, motivo: falta.length > 0 ? `Para salvar, falta ${enumerar(falta)}.` : null };
}

/** O tipo decide coisas como a cor do menu lateral: se não combina com o fundo, avisa (e deixa salvar). */
export function avisoDoTipo(r: Rascunho): string | null {
  const { principal } = r.cores;
  const fundoEscuro = razaoContraste(principal, '#ffffff') > razaoContraste(principal, '#000000');
  if (fundoEscuro === r.escuro || r.invalidas.includes('principal')) return null;
  return `O fundo da tela é ${fundoEscuro ? 'escuro' : 'claro'}. Confira se o tipo é mesmo ${r.escuro ? 'Escuro' : 'Claro'}.`;
}

export interface Pergunta { titulo: string; texto: string; sim: string; nao: string }

/** A pergunta antes de fechar o editor, ou null se não há nada a perder. */
export function perguntaAoSair(r: Rascunho, base: Tema, nomeInicial: string): Pergunta | null {
  if (!rascunhoMudou(r, base, nomeInicial)) return null;
  const qual = r.nome.trim() ? `no tema "${r.nome.trim()}"` : 'no tema novo';
  return {
    titulo: 'Sair sem salvar?', texto: `As mudanças ${qual} ainda não foram salvas e serão perdidas.`,
    sim: 'Sair sem salvar', nao: 'Continuar editando',
  };
}

/** Espera a gravação em andamento e só então vê se há o que perguntar: um tema que acabou de ser salvo não pergunta. */
export async function podeFechar(
  gravando: Promise<void> | null, pergunta: () => Pergunta | null, confirmar: (p: Pergunta) => Promise<boolean>,
): Promise<boolean> {
  await gravando;
  const p = pergunta();
  return p === null || confirmar(p);
}

export function gerarId(nome: string, usados: ReadonlySet<string>): string {
  const base = normalizarBusca(nome).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return idLivre(base === '' ? 'tema' : base.length < 2 ? `tema-${base}` : base, usados);
}

/** Monta o tema e passa pela mesma validação de um arquivo importado. */
export function temaDoRascunho(r: Rascunho, id: string, autor: string): { ok: true; tema: TemaPessoal } | { ok: false } {
  if (r.invalidas.length > 0 || !temTextoVisivel(r.nome)) return { ok: false };
  const v = validarTema({ ...r.cores, id, nome: limparNome(r.nome), autor: autor.trim() || 'Você', escuro: r.escuro });
  return v.ok ? { ok: true, tema: { ...v.tema, proprio: true } } : { ok: false };
}
