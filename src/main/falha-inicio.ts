// Texto da caixa de erro nativa quando o main não consegue iniciar (ex.: banco corrompido ou travado).

/** `nome`: o do app, que muda entre o instalado e o `npm start` (src/main/identidade.ts). */
export function tituloFalhaInicio(nome: string): string {
  return `${nome} não conseguiu iniciar`;
}

export function mensagemFalhaInicio(erro: unknown, caminhoBanco: string): string {
  const bruto = erro instanceof Error ? erro.message : erro === undefined || erro === null ? '' : String(erro);
  const detalhe = bruto.trim() || 'Erro desconhecido.';
  return `${detalhe}\n\nBanco de dados: ${caminhoBanco}\n\n`
    + 'Se o erro continuar, feche o app e verifique esse arquivo (outro programa usando, disco cheio ou arquivo corrompido).';
}
