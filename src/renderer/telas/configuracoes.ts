// Tela Configurações: o título e, ao lado do conteúdo, o menu interno com as cinco seções (Conta | Tema, Atalhos |
// Parâmetros | Sobre). Uma seção por vez fica montada; Tema e Atalhos são as telas de antes, inteiras (aparencia.ts e atalhos.ts).
import { validarNome } from '../../shared/nome.ts';
import { indiceDaTecla } from '../a11y.ts';
import { lembrarSecao, podeSair, secaoConfiguracoes, type Secao } from '../roteador.ts';
import { avisar } from '../componentes/avisos.ts';
import { el, trocarConteudo } from '../componentes/dom.ts';
import { cpu } from '../cpu-estado.ts';
import { opcaoPaineis } from '../opcao-paineis.ts';
import { opcaoCodex } from '../opcao-codex.ts';
import { opcaoHistorico } from '../opcao-historico.ts';
import { OPCOES_HISTORICO, rotuloDoHistorico } from '../../shared/opcao-historico.ts';
import { opcaoSalvar } from '../arquivos/opcao-salvar.ts';
import { montarAparencia, type ContextoAparencia } from './aparencia.ts';
import { montarAtalhos } from './atalhos.ts';
import type { ContextoBoasVindas } from './boas-vindas.ts';
import { blocoIaDoChat } from './ia-do-chat.ts';
import { blocoComandoAgente } from './comando-agente.ts';
import { blocoSobre } from './sobre.ts';

/** `nomeSalvo` e `ladoALado` são lidos a cada vez que a seção deles abre: quem chama os entrega como getters. */
export type ContextoConfiguracoes = Pick<ContextoBoasVindas, 'nomeSalvo' | 'aoSalvarNome'> & ContextoAparencia & {
  readonly ladoALado: boolean;
  /** Muda na hora; se não gravar, quem chama avisa, e vale até fechar o app. */
  aoMudarLadoALado: (ligada: boolean) => void;
};

const ROTULOS: Readonly<Record<Secao, string>> = { conta: 'Conta', tema: 'Tema', atalhos: 'Atalhos', parametros: 'Parâmetros', sobre: 'Sobre' };
/** O menu interno, de cima para baixo; entre um grupo e o outro, uma linha. */
const GRUPOS: readonly (readonly Secao[])[] = [['conta'], ['tema', 'atalhos'], ['parametros'], ['sobre']];

/** Monta a seção na área e devolve a limpeza dela (Tema solta a pergunta de sair; Atalhos, a escuta das teclas). */
const MONTAR: Readonly<Record<Secao, (area: HTMLElement, ctx: ContextoConfiguracoes) => (() => void) | null>> = {
  conta: (area, ctx) => { area.replaceChildren(secaoSimples('conta', blocoNome(ctx))); return null; },
  tema: (area, ctx) => montarAparencia(area, ctx),
  atalhos: (area) => montarAtalhos(area),
  parametros: (area, ctx) => {
    area.replaceChildren(secaoSimples('parametros', blocoTerminais(ctx), blocoArquivos(), blocoIaDoChat(), blocoComandoAgente()));
    return null;
  },
  sobre: (area) => { const b = blocoSobre(); area.replaceChildren(secaoSimples('sobre', b.raiz)); return b.limpar; },
};

/** Abre na seção lembrada pelo roteador (a última usada, ou a que pediram). Devolve a limpeza da seção à vista. */
export function montarConfiguracoes(raiz: HTMLElement, ctx: ContextoConfiguracoes): () => void {
  const tela = el('section', 'cf');
  tela.setAttribute('aria-labelledby', 'cf-titulo');
  const h1 = el('h1', undefined, 'Configurações');
  h1.id = 'cf-titulo';
  const textos = el('div', 'tela-textos');
  textos.append(h1); // sem frase aqui: cada seção tem a sua, e na janela pequena o conteúdo sobe
  const cabeca = el('header', 'tela-cabeca');
  cabeca.append(textos);

  const menu = el('nav', 'cf-menu');
  menu.setAttribute('aria-label', 'Seções de Configurações');
  const botoes = new Map<Secao, HTMLButtonElement>();
  GRUPOS.forEach((grupo, i) => {
    if (i > 0) menu.append(el('hr', 'cf-menu-linha'));
    for (const s of grupo) {
      const b = el('button', 'cf-menu-item', ROTULOS[s]);
      b.type = 'button';
      b.dataset.secao = s;
      b.addEventListener('click', () => { void abrir(s); });
      botoes.set(s, b);
      menu.append(b);
    }
  });
  // Setas, Home e End levam o foco de um item a outro (Tab também passa por todos); Enter e Espaço abrem.
  menu.addEventListener('keydown', (ev) => {
    const lista = [...botoes.values()];
    const i = lista.indexOf(ev.target as HTMLButtonElement);
    if (i < 0 || ev.ctrlKey || ev.altKey || ev.metaKey || ev.shiftKey) return;
    const destino = indiceDaTecla(ev.key, i, lista.length);
    if (destino === null) return;
    ev.preventDefault();
    lista[destino]!.focus();
  });

  const conteudo = el('div', 'cf-conteudo');
  const corpo = el('div', 'cf-corpo');
  corpo.append(menu, conteudo);
  tela.append(cabeca, corpo);
  trocarConteudo(raiz, tela);

  let atual: Secao | null = null;
  let limpar: (() => void) | null = null;
  function mostrar(s: Secao): void {
    limpar?.();
    limpar = null;
    atual = s;
    lembrarSecao(s);
    for (const [x, b] of botoes) {
      if (x === s) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
    limpar = MONTAR[s](conteudo, ctx);
    raiz.scrollTop = 0; // a seção nova começa do alto, com o menu à vista
  }
  /** Com o editor de tema mudado, pergunta antes ("Sair sem salvar?"); quem fica continua na seção de antes. */
  async function abrir(s: Secao): Promise<void> {
    if (s === atual) return;
    if (!(await podeSair()) || !tela.isConnected) return;
    mostrar(s);
  }
  mostrar(secaoConfiguracoes());
  return () => { limpar?.(); limpar = null; };
}

/** Seção sem ação no cabeçalho: só o título, como o de Tema e o de Atalhos. */
function secaoSimples(s: 'conta' | 'parametros' | 'sobre', ...blocos: HTMLElement[]): HTMLElement {
  const secao = el('section', 'cf-secao');
  secao.setAttribute('aria-labelledby', `cf-${s}-titulo`);
  const h2 = el('h2', undefined, ROTULOS[s]);
  h2.id = `cf-${s}-titulo`;
  const textos = el('div', 'tela-textos');
  textos.append(h2);
  const cabeca = el('header', 'tela-cabeca');
  cabeca.append(textos);
  secao.append(cabeca, ...blocos);
  return secao;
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

function blocoTerminais(ctx: ContextoConfiguracoes): HTMLElement {
  const bloco = el('section', 'ap-cartao cf-bloco');
  bloco.setAttribute('aria-labelledby', 'cf-terminais-t');
  const h3 = el('h3', 'cf-bloco-t', 'Terminais');
  h3.id = 'cf-terminais-t';
  // As duas caixas de consumo são independentes; com as duas desmarcadas nada é medido.
  const consumo = (definir: (v: boolean) => Promise<string | null>) => (caixa: HTMLInputElement): void => {
    void definir(caixa.checked).then((erro) => { if (erro) avisar(erro, 'erro'); });
  };
  bloco.append(
    h3,
    opcao('cf-cpu-pastas', 'Mostrar consumo nas pastas do menu',
      'Uma faixa com a CPU no lugar do ícone da pasta; a RAM e cada terminal aparecem passando o mouse.',
      cpu.consumo().ligada, consumo((v) => cpu.definirPastas(v))),
    opcao('cf-cpu', 'Mostrar consumo na barra de baixo',
      'CPU e RAM do computador, à direita; passando o mouse, a CPU de cada IA do projeto aberto.',
      cpu.estado().ligada, consumo((v) => cpu.definir(v))),
    opcao('cf-paineis', 'Abrir painéis dos subagentes do Claude', 'Vale para os próximos terminais do Claude que você abrir.', opcaoPaineis.ligada(), (caixa) => {
      void opcaoPaineis.definir(caixa.checked).then((erro) => {
        caixa.checked = opcaoPaineis.ligada(); // sem gravar, o próximo Claude abriria como antes
        if (erro) avisar(erro, 'erro');
      });
    }),
    opcao('cf-lados', 'Mostrar dois projetos lado a lado', 'Na tela de terminais, clique em outro projeto no menu para abrir ao lado.', ctx.ladoALado, (caixa) => {
      ctx.aoMudarLadoALado(caixa.checked);
    }),
    escolhaHistorico(),
    opcao('cf-codex-tela-cheia', 'Abrir o Codex em tela cheia',
      'Desligado, a conversa do Codex fica no histórico do terminal e a roda do mouse rola como no Claude. Vale para os próximos terminais. Se o seu Codex não abrir, ligue esta opção.',
      opcaoCodex.telaCheia(), (caixa) => {
        void opcaoCodex.definir(caixa.checked).then((erro) => {
          caixa.checked = opcaoCodex.telaCheia(); // sem gravar, o próximo Codex abriria como antes
          if (erro) avisar(erro, 'erro');
        });
      }),
  );
  return bloco;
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

/** Arquivos editados nas abas do painel Arquivos: salvar sozinho (desmarcado, Ctrl+S salva e o app pergunta ao fechar). */
function blocoArquivos(): HTMLElement {
  const bloco = el('section', 'ap-cartao cf-bloco');
  bloco.setAttribute('aria-labelledby', 'cf-arquivos-t');
  const h3 = el('h3', 'cf-bloco-t', 'Arquivos');
  h3.id = 'cf-arquivos-t';
  bloco.append(
    h3,
    opcao('cf-salvar-sozinho', 'Salvar sozinho os arquivos editados',
      'Grava o arquivo um segundo depois que você para de digitar e ao trocar de aba. Desmarcado, você salva com Ctrl+S e o app pergunta antes de fechar um arquivo não salvo.',
      opcaoSalvar.ligada(), (caixa) => {
        void opcaoSalvar.definir(caixa.checked).then((erro) => {
          caixa.checked = opcaoSalvar.ligada();
          if (erro) avisar(erro, 'erro');
        });
      }),
  );
  return bloco;
}

// Mesma regra e mesmo callback da tela de boas-vindas.
function blocoNome(ctx: ContextoConfiguracoes): HTMLElement {
  const bloco = el('section', 'ap-cartao cf-bloco');
  bloco.setAttribute('aria-labelledby', 'cf-nome-t');
  const h3 = el('h3', 'cf-bloco-t', 'Seu nome');
  h3.id = 'cf-nome-t';
  const form = el('form', 'bv-form');
  form.noValidate = true;
  const rotulo = el('label', undefined, 'Nome');
  rotulo.htmlFor = 'cf-nome';
  const entrada = el('input');
  entrada.id = 'cf-nome';
  entrada.type = 'text';
  entrada.maxLength = 40;
  entrada.autocomplete = 'name';
  entrada.value = ctx.nomeSalvo.trim();
  const salvar = el('button', 'btn btn-primario', 'Salvar nome');
  salvar.type = 'submit';
  const linha = el('div', 'bv-linha');
  linha.append(entrada, salvar);
  const erro = el('p', 'bv-erro');
  erro.id = 'cf-nome-erro';
  erro.setAttribute('role', 'alert');
  form.append(rotulo, linha, erro);
  bloco.append(h3, el('p', 'tela-sub', 'Aparece na saudação, no menu lateral e como autor dos temas que você criar.'), form);

  const mostrarErro = (msg: string): void => {
    erro.textContent = msg;
    if (msg) { entrada.setAttribute('aria-invalid', 'true'); entrada.setAttribute('aria-describedby', 'cf-nome-erro'); }
    else { entrada.removeAttribute('aria-invalid'); entrada.removeAttribute('aria-describedby'); }
  };
  let salvando = false; // Enter ou clique duplo não grava (nem avisa) duas vezes
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (salvando) return;
    const r = validarNome(entrada.value);
    if (!r.ok) { mostrarErro(r.erro); entrada.focus(); return; }
    salvando = true;
    void (async () => {
      try {
        let res;
        try { res = await window.api.config.salvar('usuario.nome', r.nome); }
        catch { res = { ok: false as const, erro: 'Não foi possível salvar o nome.' }; }
        if (!res.ok) { mostrarErro(res.erro); return; }
        mostrarErro('');
        entrada.value = r.nome;
        ctx.aoSalvarNome(r.nome);
        avisar('Nome salvo.');
      } finally { salvando = false; }
    })();
  });
  entrada.addEventListener('input', () => { if (erro.textContent) mostrarErro(''); });
  return bloco;
}
