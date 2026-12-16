import type { CliInfo } from '../../shared/api.ts';
import type { TipoCli } from '../../shared/eventos.ts';
import { saudacao } from '../../shared/nome.ts';
import { ROTULO_CLI } from '../../shared/nome-terminal.ts';

export type TipoIa = Exclude<TipoCli, 'comum'>;
export interface CliVisao {
  tipo: TipoIa; nome: string; logo: string; mono: boolean;
  encontrada: boolean; situacao: 'encontrada' | 'não encontrada' | typeof EM_DUVIDA; instrucao: string | null;
}

const ORDEM: TipoIa[] = ['claude', 'codex', 'gemini', 'opencode'];
// Logos de uma cor só: seguem a cor do tema via máscara CSS.
export const MARCA_MONO: ReadonlySet<TipoIa> = new Set<TipoIa>(['codex', 'opencode']);
export const INSTRUCAO_INSTALAR = 'Instale a CLI e reabra o app';
/** A procura ficou incompleta, e a IA pode estar na pasta que não respondeu: nunca "não encontrada". */
export const EM_DUVIDA = 'não deu para conferir';
export const SEM_RESPOSTA = 'Uma pasta do PATH não respondeu';

export function modeloClis(detectadas: CliInfo[]): CliVisao[] {
  return ORDEM.map((tipo) => {
    const achada = detectadas.find((c) => c.tipo === tipo);
    const encontrada = !!achada && achada.caminho !== null;
    return {
      tipo, nome: ROTULO_CLI[tipo], logo: `assets/ias/${tipo}.svg`, mono: MARCA_MONO.has(tipo), encontrada,
      ...(encontrada ? { situacao: 'encontrada', instrucao: null }
        : achada?.emDuvida ? { situacao: EM_DUVIDA, instrucao: SEM_RESPOSTA } : { situacao: 'não encontrada', instrucao: INSTRUCAO_INSTALAR }),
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
