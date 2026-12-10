import type { CliInfo } from '../../shared/api.ts';
import type { TipoCli } from '../../shared/eventos.ts';
import { saudacao } from '../../shared/nome.ts';

export type TipoIa = Exclude<TipoCli, 'comum'>;
export interface CliVisao {
  tipo: TipoIa; nome: string; logo: string; mono: boolean;
  encontrada: boolean; situacao: 'encontrada' | 'não encontrada'; instrucao: string | null;
}

const ORDEM: { tipo: TipoIa; nome: string }[] = [
  { tipo: 'claude', nome: 'Claude Code' }, { tipo: 'codex', nome: 'Codex' },
  { tipo: 'gemini', nome: 'Gemini CLI' }, { tipo: 'opencode', nome: 'OpenCode' },
];
// Logos de uma cor só: seguem a cor do tema via máscara CSS.
export const MARCA_MONO: ReadonlySet<TipoIa> = new Set<TipoIa>(['codex', 'opencode']);
export const INSTRUCAO_INSTALAR = 'Instale a CLI e reabra o app';

export function modeloClis(detectadas: CliInfo[]): CliVisao[] {
  return ORDEM.map(({ tipo, nome }) => {
    const achada = detectadas.find((c) => c.tipo === tipo);
    const encontrada = !!achada && achada.caminho !== null;
    return {
      tipo, nome, logo: `assets/ias/${tipo}.svg`, mono: MARCA_MONO.has(tipo), encontrada,
      situacao: encontrada ? 'encontrada' : 'não encontrada',
      instrucao: encontrada ? null : INSTRUCAO_INSTALAR,
    };
  });
}

export const TITULO_PRIMEIRO_USO = 'Bem-vindo ao Terminal IA';

/** Título do Início: boas-vindas no primeiro uso; com nome salvo, a saudação pela hora local. */
export function tituloBoasVindas(nomeSalvo: string, hora: number): string {
  return cartoesLiberados(nomeSalvo) ? saudacao(nomeSalvo, hora) : TITULO_PRIMEIRO_USO;
}

export function cartoesLiberados(nomeSalvo: string): boolean { return nomeSalvo.trim() !== ''; }
export function rotuloBotaoNome(nomeSalvo: string): 'Continuar' | 'Salvar' {
  return cartoesLiberados(nomeSalvo) ? 'Salvar' : 'Continuar';
}
