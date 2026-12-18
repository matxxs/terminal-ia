// O que cada atalho faz, conforme a tela aberta, a aba à vista e o foco. Lógica pura: quem executa é o app.ts e a tela de
// terminais.
import { ACOES, type IdAcao } from '../shared/atalhos.ts';
import type { TerminalReg } from '../main/db.ts';
import type { TipoCli } from '../shared/eventos.ts';
import { nomeAutomatico } from '../shared/nome-terminal.ts';
import type { RegistroAtalhos } from './atalhos-registro.ts';
import type { Tela } from './roteador.ts';

export interface SituacaoTerminais {
  /** CLI da aba à vista; null: não há abas. */
  vista: TipoCli | null;
  /** No xterm à vista, no texto de um painel de subagente, em outro lugar da tela, ou fora dela (barra lateral). */
  foco: 'xterm' | 'painel' | 'tela' | 'fora';
  /** O terminal à vista ainda recebe o que se digita. */
  vivo: boolean;
  /** No terminal à vista; com o foco num painel, nele. */
  selecao: boolean;
  /** À vista do outro lado: num painel ou, com o foco num painel, no terminal ou em outro painel. */
  selecaoAoLado: boolean;
  /** O foco está numa aba de arquivo que tem mudanças desde o último commit para percorrer. */
  mudancas?: boolean;
  /** A tela está dividida (grade) e há um terminal à vista nela: o atalho de expandir age. */
  grade?: boolean;
  /** Na tela dividida, 2 ou mais terminais estão na tela (nenhum expandido): o atalho de recolher age no que tem o foco. */
  podeRecolher?: boolean;
}

export interface Situacao {
  tela: Tela | null;
  projeto: boolean;
  /** A tecla de copiar é Ctrl+C, que no terminal também interrompe o programa. */
  copiaComCtrlC: boolean;
  /** A tela de terminais do projeto, quando é a que está aberta; com dois à vista, a do lado em uso. */
  terminais: SituacaoTerminais | null;
  /** Há dois projetos à vista, lado a lado. */
  doisLados?: boolean;
}

/** Feito pela tela de terminais. */
export type EfeitoTerminais =
  | 'abrirMenuNovo' | 'criarIgual' | 'fechar' | 'renomear' | 'avisarNomeAutomatico' | 'proximaAba' | 'abaAnterior'
  | 'sairProximo' | 'sairAnterior' | 'copiar' | 'colar' | 'proximaMudanca' | 'mudancaAnterior' | 'expandir' | 'recolher';
/** Feito pelo app, em qualquer tela. 'nada': a tecla é do app, mas não há o que fazer. */
export type EfeitoApp = 'irAoOutroLado' | 'irParaNovo' | 'avisarSemProjeto' | 'abrirPasta' | 'novaConversa' | 'alternarLateral' | 'abrirConfiguracoes' | 'nada';
export type Efeito = EfeitoTerminais | EfeitoApp;

/** O que a tela de terminais aberta oferece aos atalhos. */
export interface ControleTerminais {
  situacao(): SituacaoTerminais;
  /** `repetida`: veio da tecla segurada, não de um aperto novo. */
  fazer: Record<EfeitoTerminais, (repetida: boolean) => void>;
  /** Foco no terminal à vista ou, sem terminais, no que abre um; com a lista ainda carregando, assim que ela chegar. */
  focar(): void;
  /** Aba que o main já criou por outro caminho (o login de uma conta): entra no fim e fica à vista. */
  receber(reg: TerminalReg): void;
}

/** null: o atalho não se aplica, e a tecla segue o caminho normal. */
export function efeitoDoAtalho(id: IdAcao, s: Situacao): Efeito | null {
  const t = s.terminais;
  const comAba = (e: Efeito): Efeito | null => (t?.vista ? e : null);
  const naTela = (e: Efeito): Efeito | null => (t && t.foco !== 'fora' ? e : null);
  switch (id) {
    case 'terminal.novo': return !s.projeto ? 'avisarSemProjeto' : t ? 'abrirMenuNovo' : 'irParaNovo';
    case 'terminal.novoMesmaCli': return s.tela !== 'terminais' ? null : comAba('criarIgual') ?? efeitoDoAtalho('terminal.novo', s);
    case 'terminal.fechar': return comAba('fechar');
    case 'terminal.renomear': return comAba(t?.vista && nomeAutomatico(t.vista) ? 'avisarNomeAutomatico' : 'renomear');
    case 'terminal.expandir': return t?.grade ? 'expandir' : null; // sem a grade, a tecla segue para o terminal
    case 'terminal.recolher': return t?.podeRecolher ? 'recolher' : null; // com 1 só na tela, a tecla segue o caminho normal
    case 'aba.proxima': return comAba('proximaAba');
    case 'aba.anterior': return comAba('abaAnterior');
    case 'projeto.outro': return t && s.doisLados ? 'irAoOutroLado' : null;
    case 'terminal.sairProximo': return naTela('sairProximo');
    case 'terminal.sairAnterior': return naTela('sairAnterior');
    // Sem seleção, a tecla chega à CLI: quem escolhe Ctrl+C para copiar ainda consegue interromper, mesmo com texto marcado num painel.
    case 'terminal.copiar': {
      if (t?.foco !== 'xterm' && t?.foco !== 'painel') return null;
      return t.selecao || (t.selecaoAoLado && !(t.foco === 'xterm' && s.copiaComCtrlC)) ? 'copiar' : null;
    }
    // No painel não há onde colar, e a tecla para nele: se o painel fechasse no meio do pedido, o texto iria para o Claude.
    case 'terminal.colar': return t?.foco === 'painel' ? 'nada' : t?.foco === 'xterm' && t.vivo ? 'colar' : null;
    case 'app.abrirPasta': return 'abrirPasta';
    case 'app.novaConversa': return 'novaConversa';
    case 'app.lateral': return 'alternarLateral';
    case 'app.configuracoes': return s.tela === 'configuracoes' ? 'nada' : 'abrirConfiguracoes';
    case 'arquivo.proximaMudanca': return t?.mudancas ? 'proximaMudanca' : null;
    case 'arquivo.mudancaAnterior': return t?.mudancas ? 'mudancaAnterior' : null;
  }
}

export function ligarAcoes(registrar: RegistroAtalhos['registrar'], situacao: () => Situacao, fazer: (e: Efeito, repetida: boolean) => void): void {
  for (const { id } of ACOES) {
    const efeito = (): Efeito | null => efeitoDoAtalho(id, situacao());
    registrar(id, (tecla) => { const e = efeito(); if (e) fazer(e, tecla.repeat); }, () => efeito() !== null);
  }
}
