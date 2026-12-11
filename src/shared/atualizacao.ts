// Atualização automática (electron-updater, só no app instalado): a situação que o main guarda e a tela mostra, calculada
// pela mesma função dos dois lados, e os textos que a tela usa. Os eventos saem do main em 'atualizacao:evento'.

/** instalado = app do instalador; desenvolvimento = npm start; portatil = o .exe portátil, que não se atualiza sozinho. */
export type ModoAtualizacao = 'instalado' | 'desenvolvimento' | 'portatil';

export type SituacaoAtualizacao =
  | { fase: 'parada' }
  | { fase: 'procurando' }
  | { fase: 'atualizado' }
  | { fase: 'baixando'; versao: string; percentual: number }
  | { fase: 'pronta'; versao: string }
  | { fase: 'erro'; erro: string };

/** erro: null = falha de uma procura automática, que só vai para o log e não muda o que a tela mostra. */
export type EventoAtualizacao =
  | { tipo: 'procurando' }
  | { tipo: 'atualizado' }
  | { tipo: 'baixando'; versao: string }
  | { tipo: 'progresso'; versao: string; percentual: number }
  | { tipo: 'pronta'; versao: string }
  | { tipo: 'erro'; erro: string | null };

/** O que 'atualizacao:estado' devolve. */
export interface EstadoAtualizacao {
  versao: string;
  modo: ModoAtualizacao;
  situacao: SituacaoAtualizacao;
}

/**
 * 'atualizacao:instalar'. terminaisVivos: sem a confirmação, com terminais rodando; a tela pergunta e chama de novo com
 * true. segurado: outra guarda da saída (arquivos não salvos) está perguntando, e instala depois se a pessoa deixar.
 */
export type ResultadoInstalar = { instalando: true } | { terminaisVivos: number } | { segurado: true };

export const ERRO_PROCURAR = 'Não foi possível procurar atualização. Confira a internet e tente de novo.';
export const ERRO_INSTALAR = 'Não foi possível instalar a atualização agora. Tente de novo.';
const MOTIVO_DESLIGADA: Readonly<Record<Exclude<ModoAtualizacao, 'instalado'>, string>> = {
  desenvolvimento: 'A atualização automática só funciona no app instalado.',
  portatil: 'No portátil, baixe a versão nova nas releases do GitHub.',
};

/** Por que "Procurar atualização" está desligado; null no app instalado. */
export function motivoDesligada(modo: ModoAtualizacao): string | null {
  return modo === 'instalado' ? null : MOTIVO_DESLIGADA[modo];
}

const percentual = (p: number): number => Math.min(100, Math.max(0, Math.round(p)));

export function aplicarEvento(s: SituacaoAtualizacao, e: EventoAtualizacao): SituacaoAtualizacao {
  // A versão já baixada continua valendo até o app reiniciar: uma procura nova não a esconde.
  if (s.fase === 'pronta' && !((e.tipo === 'baixando' || e.tipo === 'progresso' || e.tipo === 'pronta') && e.versao !== s.versao)) return s;
  switch (e.tipo) {
    case 'procurando': return s.fase === 'baixando' ? s : { fase: 'procurando' };
    case 'atualizado': return { fase: 'atualizado' };
    case 'baixando': return { fase: 'baixando', versao: e.versao, percentual: 0 };
    case 'progresso': return { fase: 'baixando', versao: e.versao, percentual: percentual(e.percentual) };
    case 'pronta': return { fase: 'pronta', versao: e.versao };
    case 'erro': return e.erro === null ? { fase: 'parada' } : { fase: 'erro', erro: e.erro };
  }
}

/** A linha de situação da seção Sobre. */
export function linhaDaSituacao(modo: ModoAtualizacao, s: SituacaoAtualizacao): string {
  const motivo = motivoDesligada(modo);
  if (motivo) return motivo;
  switch (s.fase) {
    case 'parada': return '';
    case 'procurando': return 'Procurando…';
    case 'atualizado': return 'Você está na versão mais recente.';
    case 'baixando': return `Baixando ${s.percentual}%`;
    case 'pronta': return `Atualização pronta: versão ${s.versao}`;
    case 'erro': return s.erro;
  }
}

export const textoProgresso = (p: number): string => `Baixando atualização ${p}%`;

/** A confirmação antes de reiniciar com terminais rodando: o mesmo aviso de fechar um terminal, no plural quando é mais de um. */
export function perguntaReiniciar(vivos: number): { titulo: string; texto: string } {
  const texto = vivos === 1
    ? '1 terminal está com um programa rodando. Ao reiniciar, ele é encerrado e o que estiver rodando nele para.'
    : `${vivos} terminais estão com um programa rodando. Ao reiniciar, eles são encerrados e o que estiver rodando neles para.`;
  return { titulo: 'Reiniciar para atualizar?', texto };
}

export const avisoImportacao = (n: number): string => `Trouxemos ${n} ${n === 1 ? 'pasta' : 'pastas'} do Terminal IA 0.1.`;

const VERSAO_MAX = 64;
const ERRO_MAX = 300;
const versaoValida = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= VERSAO_MAX;

/** Confere no preload o que chega do main antes de entregar à tela. */
export function eventoAtualizacaoValido(x: unknown): x is EventoAtualizacao {
  if (typeof x !== 'object' || x === null) return false;
  const e = x as Record<string, unknown>;
  switch (e.tipo) {
    case 'procurando': case 'atualizado': return true;
    case 'baixando': case 'pronta': return versaoValida(e.versao);
    case 'progresso': return versaoValida(e.versao) && typeof e.percentual === 'number' && e.percentual >= 0 && e.percentual <= 100;
    case 'erro': return e.erro === null || (typeof e.erro === 'string' && e.erro.length > 0 && e.erro.length <= ERRO_MAX);
    default: return false;
  }
}
