// "Terminais" e "Arquivos" em Configurações → Parâmetros: as caixas de marcar e a escolha das linhas guardadas. Cada mudança vale e
// é gravada na hora. Os outros blocos da seção têm arquivo próprio (ia-do-chat.ts e comando-agente.ts).
import { OPCOES_HISTORICO, rotuloDoHistorico } from '../../shared/opcao-historico.ts';
import { opcaoSalvar } from '../arquivos/opcao-salvar.ts';
import { avisar } from '../componentes/avisos.ts';
import { el } from '../componentes/dom.ts';
import { cpu } from '../cpu-estado.ts';
import { opcaoHistorico } from '../opcao-historico.ts';
import { opcaoGrade } from '../opcao-grade.ts';
import { opcaoPaineis } from '../opcao-paineis.ts';

/** "Mostrar dois projetos lado a lado" é da tela de terminais: quem chama guarda e avisa. */
export interface LadoALado {
  readonly ladoALado: boolean;
  /** Muda na hora; se não gravar, quem chama avisa, e vale até fechar o app. */
  aoMudarLadoALado: (ligada: boolean) => void;
}

function opcao(id: string, rotulo: string, descricao: string, ligada: boolean, aoMudar: (caixa: HTMLInputElement) => void): HTMLElement {
  const caixa = el('input');
  caixa.id = id;
  caixa.type = 'checkbox';
  caixa.checked = ligada;
  caixa.setAttribute('aria-describedby', `${id}-d`);
  caixa.addEventListener('change', () => { aoMudar(caixa); });
  const linha = el('label', 'cf-opcao');
  linha.append(caixa, rotulo);
  const d = el('p', 'cf-opcao-d', descricao);
  d.id = `${id}-d`;
  const grupo = el('div');
  grupo.append(linha, d);
  return grupo;
}

/** Muda a opção. Se não gravar, a caixa volta ao que vale e a falha é avisada. */
const definirOuVoltar = (definir: (v: boolean) => Promise<string | null>, ligada: () => boolean) => (caixa: HTMLInputElement): void => {
  void definir(caixa.checked).then((erro) => {
    caixa.checked = ligada();
    if (erro) avisar(erro, 'erro');
  });
};

function criarBloco(idTitulo: string, titulo: string, ...opcoes: HTMLElement[]): HTMLElement {
  const bloco = el('section', 'ap-cartao cf-bloco');
  bloco.setAttribute('aria-labelledby', idTitulo);
  const h3 = el('h3', 'cf-bloco-t', titulo);
  h3.id = idTitulo;
  bloco.append(h3, ...opcoes);
  return bloco;
}

export function blocoTerminais(ctx: LadoALado): HTMLElement {
  // As duas caixas de consumo são independentes; com as duas desmarcadas nada é medido.
  const consumo = (definir: (v: boolean) => Promise<string | null>) => (caixa: HTMLInputElement): void => {
    void definir(caixa.checked).then((erro) => { if (erro) avisar(erro, 'erro'); });
  };
  return criarBloco('cf-terminais-t', 'Terminais',
    opcao('cf-cpu-pastas', 'Mostrar consumo nas pastas do menu',
      'Uma faixa com a CPU no lugar do ícone da pasta; a RAM e cada terminal aparecem passando o mouse.',
      cpu.consumo().ligada, consumo((v) => cpu.definirPastas(v))),
    opcao('cf-cpu', 'Mostrar consumo na barra de baixo',
      'CPU e RAM do computador, à direita; passando o mouse, a CPU de cada IA do projeto aberto.',
      cpu.estado().ligada, consumo((v) => cpu.definir(v))),
    opcao('cf-paineis', 'Abrir painéis dos subagentes do Claude', 'Vale para os próximos terminais do Claude que você abrir.', opcaoPaineis.ligada(),
      definirOuVoltar(opcaoPaineis.definir, opcaoPaineis.ligada)), // sem gravar, o próximo Claude abriria como antes
    opcao('cf-lados', 'Mostrar dois projetos lado a lado', 'Na tela de terminais, clique em outro projeto no menu para abrir ao lado.', ctx.ladoALado, (caixa) => {
      ctx.aoMudarLadoALado(caixa.checked);
    }),
    escolhaHistorico(),
  );
}

/** "Linhas guardadas por terminal": o histórico de rolagem de cada terminal, para os novos e os já abertos. */
function escolhaHistorico(): HTMLElement {
  const rotulo = el('label', undefined, 'Linhas guardadas por terminal');
  rotulo.htmlFor = 'cf-historico';
  const campo = el('select');
  campo.id = 'cf-historico';
  campo.setAttribute('aria-describedby', 'cf-historico-d');
  for (const n of OPCOES_HISTORICO) {
    const o = el('option', undefined, rotuloDoHistorico(n));
    o.value = String(n);
    campo.append(o);
  }
  campo.value = String(opcaoHistorico.linhas());
  campo.addEventListener('change', () => {
    void opcaoHistorico.definir(Number(campo.value)).then((erro) => {
      campo.value = String(opcaoHistorico.linhas()); // sem gravar, o campo volta ao que vale
      if (erro) avisar(erro, 'erro'); else avisar(`Linhas guardadas por terminal: ${rotuloDoHistorico(opcaoHistorico.linhas())}.`);
    });
  });
  const linha = el('div', 'cf-campo-linha');
  linha.append(rotulo, campo);
  const d = el('p', 'cf-opcao-d cf-historico-d', 'Mais linhas usam mais memória: até ~25 MB por aba larga com 10.000 e ~120 MB com 50.000. Contam as abas de todas as pastas já abertas. Diminuir descarta as linhas mais antigas.');
  d.id = 'cf-historico-d';
  const grupo = el('div');
  grupo.append(linha, d);
  return grupo;
}

/** Os terminais de um projeto juntos na área, em vez de um por vez (telas/terminais.ts). Vale na hora para as telas já abertas. */
export function blocoGrade(): HTMLElement {
  return criarBloco('cf-grade-t', 'Terminais do projeto',
    opcao('cf-grade', 'Dividir a tela entre os terminais do projeto',
      'Os terminais do projeto aparecem juntos na área, até 6 por vez; os outros ficam nas abas.',
      opcaoGrade.ligada(), definirOuVoltar(opcaoGrade.definir, opcaoGrade.ligada)), // sem gravar, a caixa volta e as telas ficam como estavam
  );
}

/** Arquivos editados nas abas do painel Arquivos: salvar sozinho (desmarcado, Ctrl+S salva e o app pergunta ao fechar). */
export function blocoArquivos(): HTMLElement {
  return criarBloco('cf-arquivos-t', 'Arquivos',
    opcao('cf-salvar-sozinho', 'Salvar sozinho os arquivos editados',
      'Grava o arquivo um segundo depois que você para de digitar e ao trocar de aba. Desmarcado, você salva com Ctrl+S e o app pergunta antes de fechar um arquivo não salvo.',
      opcaoSalvar.ligada(), definirOuVoltar(opcaoSalvar.definir, opcaoSalvar.ligada)),
  );
}
