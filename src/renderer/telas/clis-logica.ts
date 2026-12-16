// Textos e escolhas da tela "CLIs e modelos", sem DOM: testável.
import type { EstadoTerminal, TipoCli } from '../../shared/eventos.ts';
import { contaExtra, ehPrincipal, modeloValido, type Conta, type IaDaTela, type SituacaoConta } from '../../shared/contas.ts';
import { ROTULO_CLI } from '../../shared/nome-terminal.ts';
import { aceitaEntrada } from './terminais-logica.ts';

const PADRAO = 'Padrão da IA';
const maiuscula = (t: string): string => t.charAt(0).toLocaleUpperCase('pt-BR') + t.slice(1);

/** `versao` null: ainda não chegou, ou a IA não disse. */
export function textoInstalada(instalada: boolean, versao: string | null): string {
  if (!instalada) return 'Não instalada';
  return versao === null ? 'Instalada' : `Instalada · versão ${versao}`;
}

/** null: ainda lendo. `quem`: o e-mail e o plano ou, sem conexão, o que fazer. */
export function textoDaSituacao(s: SituacaoConta | null): { rotulo: string; quem: string; mesma: string } {
  if (s === null) return { rotulo: 'Conferindo…', quem: '', mesma: '' };
  if (s.conexao === 'falta-entrar') return { rotulo: 'Falta entrar', quem: 'Use o botão Entrar para conectar esta conta.', mesma: '' };
  if (s.conexao === 'desconhecida') return { rotulo: 'Não deu para conferir', quem: 'Use o botão Atualizar para tentar de novo.', mesma: '' };
  const plano = s.plano === null ? null : maiuscula(s.plano.replace(/[_-]+/g, ' '));
  return {
    rotulo: 'Conectada', quem: [s.email, plano].filter((x) => x !== null).join(' · '),
    mesma: s.mesmaQue === null ? '' : `Esta é a mesma conta da ${s.mesmaQue}.`,
  };
}

/** Os modelos do Claude têm nome curto (opus); os das outras IAs aparecem como elas os escrevem. */
export function rotuloDoModelo(ia: IaDaTela, modelo: string | null): string {
  if (modelo === null) return PADRAO;
  return ia === 'claude' && /^[a-z]+$/.test(modelo) ? maiuscula(modelo) : modelo;
}
/** [valor, rótulo] de cada opção, com '' no padrão; o que vale agora entra no fim se não estiver na lista. "Outro…" é da tela. */
export function opcoesDeModelo(ia: IaDaTela, lista: readonly string[], atual: string | null): [string, string][] {
  const todos = atual === null || lista.includes(atual) ? lista : [...lista, atual];
  return [['', PADRAO], ...todos.map((m): [string, string] => [m, rotuloDoModelo(ia, m)])];
}
export function erroDoModelo(digitado: string): string | null {
  const m = digitado.trim();
  if (m === '') return 'Escreva o nome do modelo.';
  return modeloValido(m) ? null : 'Escreva o nome como a IA usa, sem espaço nem acento (ex.: gpt-5.1-codex).';
}

/** Quantos destes terminais estão abertos na conta. `estado` null: abriu agora. */
export function abertosNaConta(
  conta: Pick<Conta, 'ia' | 'id'>, terminais: readonly { tipo: TipoCli; conta: string | null; estado: EstadoTerminal | null }[],
): number {
  return terminais.filter((t) => t.tipo === conta.ia && contaExtra(t.tipo, t.conta) === contaExtra(conta.ia, conta.id)
    && aceitaEntrada(t.estado)).length;
}

/** `terminais` null: não deu para conferir, e a pergunta diz isso. */
export function perguntaSair(conta: Conta, terminais: number | null): { titulo: string; texto: string[] } {
  const texto = ['Para usar esta conta de novo, será preciso entrar outra vez.'];
  if (ehPrincipal(conta)) texto.unshift(`Isso vale também fora do app: o ${ROTULO_CLI[conta.ia]} deste computador sai desta conta.`);
  if (terminais === null) texto.push('Não foi possível conferir se há terminais abertos nesta conta.');
  else if (terminais === 1) texto.push('Há 1 terminal aberto nesta conta, que pode parar de responder.');
  else if (terminais > 1) texto.push(`Há ${terminais} terminais abertos nesta conta, que podem parar de responder.`);
  return { titulo: `Sair da conta "${conta.nome}"?`, texto };
}

export function avisoDeEntrar(nome: string): { titulo: string; texto: string[] } {
  return {
    titulo: `Entrar na conta "${nome}"`,
    texto: ['O login abre numa aba de terminal do projeto aberto. Siga o que aparecer nela.',
      'O navegador pode entrar direto na conta que já está aberta nele. Para usar outra, saia dela no site ou copie o endereço para uma janela anônima.'],
  };
}
