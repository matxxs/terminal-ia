// Texto da caixa de erro nativa quando o main não consegue iniciar (ex.: banco corrompido ou travado).
import { NOME_VISIVEL } from '../shared/marca.ts';

export const TITULO_FALHA_INICIO = `${NOME_VISIVEL} não conseguiu iniciar`;

export function mensagemFalhaInicio(erro: unknown, caminhoBanco: string): string {
  const bruto = erro instanceof Error ? erro.message : erro === undefined || erro === null ? '' : String(erro);
  const detalhe = bruto.trim() || 'Erro desconhecido.';
  return `${detalhe}\n\nBanco de dados: ${caminhoBanco}\n\n`
    + 'Se o erro continuar, feche o app e verifique esse arquivo (outro programa usando, disco cheio ou arquivo corrompido).';
}
