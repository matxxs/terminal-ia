// Aba "Criar o meu": cria um tema a partir de outro ou edita um tema criado no app. Não troca o tema do app
// enquanto edita; só grava o que passa na mesma validação de um arquivo importado.
import { temTextoVisivel } from '../../shared/nome.ts';
import type { CorTema, Tema } from '../../shared/temas.ts';
import { avisar } from '../componentes/avisos.ts';
import { confirmar } from '../componentes/confirmar.ts';
import { botao, el, icone, pilulas } from '../componentes/dom.ts';
import type { ContextoTemas } from './aparencia-biblioteca.ts';
import { AVISO_LIMITE, LIMITE_TEMAS_PESSOAIS, formatarRazao, type TemaPessoal } from './aparencia-logica.ts';
import { legendaTema, pintarTema, previaGrande } from './aparencia-previa.ts';
import {
  GRUPOS_CORES, avaliar, avisoDoTipo, coresMudaram, gerarId, mudarCor, perguntaAoSair, podeFechar, rascunhoDe, rascunhoMudou,
  temaDoRascunho, trocarBase,
  type Avaliacao, type CampoCor, type Rascunho,
} from './editor-tema-logica.ts';
import { guardarPessoal, temaAtivo, todosOsTemas } from './temas-estado.ts';

export interface Editor {
  mudou: () => boolean;
  /** Pergunta antes de perder mudanças; true se pode fechar. */
  podeFechar: () => Promise<boolean>;
  /** Refaz a lista "Começar de" (um tema foi importado com o editor aberto). */
  atualizarBases: () => void;
  focar: () => void;
}

export interface SaidaEditor {
  /** A cada mudança: a tela liga ou desliga a pergunta ao sair. */
  aoMudar: () => void;
  aoSalvar: (t: TemaPessoal) => void;
  aoCancelar: () => void;
}

const SETA = 'M9 6l6 6-6 6';
const SETA_BAIXO = 'M6 9l6 6 6-6';

interface LinhaCor { campo: HTMLInputElement; atualizar: (a: Avaliacao) => void; preencher: () => void }

export function montarEditor(raiz: HTMLElement, ctx: ContextoTemas, saida: SaidaEditor, editado: TemaPessoal | null): Editor {
  let base: Tema = editado ?? temaAtivo(ctx.estado());
  const nomeInicial = editado?.nome ?? '';
  let rascunho: Rascunho = rascunhoDe(base, nomeInicial);
  let gravando: Promise<void> | null = null;

  const form = el('form', 'ed');
  form.noValidate = true;
  form.setAttribute('aria-labelledby', 'ed-titulo');
  const cabeca = el('div', 'ed-cabeca');
  const titulo = el('h2', 'ed-titulo', editado ? `Editar ${editado.nome}` : 'Novo tema');
  titulo.id = 'ed-titulo';
  cabeca.append(titulo, el('p', 'ed-sub', 'A prévia muda na hora. O app continua com o tema de agora até você salvar e aplicar.'));

  const grupo = (texto: string, id: string): HTMLElement => {
    const g = el('section', 'ap-cartao ed-grupo');
    const h = el('h3', 'ed-grupo-t', texto);
    h.id = id;
    g.setAttribute('role', 'group');
    g.setAttribute('aria-labelledby', id);
    g.append(h);
    return g;
  };

  // Base: de onde começa, nome e modo
  const gBase = grupo('Base', 'ed-g-base');
  const linhaBase = el('div', 'ed-base');
  const campo = (rotulo: string, controle: HTMLElement, id: string): HTMLElement => {
    const c = el('div', 'ed-campo');
    const l = el('label', 'ed-rotulo', rotulo);
    l.htmlFor = id;
    c.append(l, controle);
    return c;
  };
  const nome = el('input');
  nome.id = 'ed-nome';
  nome.type = 'text';
  nome.maxLength = 40;
  nome.autocomplete = 'off';
  nome.value = nomeInicial;
  nome.setAttribute('aria-required', 'true');
  nome.setAttribute('aria-describedby', 'ed-motivo'); // a barra de Salvar diz que falta o nome
  nome.addEventListener('input', () => { rascunho = { ...rascunho, nome: nome.value }; atualizar(); });
  linhaBase.append(campo('Nome do tema', nome, 'ed-nome'));

  const bases = el('select');
  bases.id = 'ed-base';
  const preencherBases = (): void => {
    bases.replaceChildren(...todosOsTemas(ctx.estado()).map((t) => {
      const o = el('option', undefined, t.nome);
      o.value = t.id;
      return o;
    }));
    bases.value = base.id;
  };
  if (!editado) {
    preencherBases();
    const caixa = el('div', 'ed-select');
    caixa.append(bases, icone(SETA_BAIXO));
    linhaBase.prepend(campo('Começar de', caixa, 'ed-base'));
    bases.addEventListener('change', () => { void mudarBase(); });
  }
  const modo = pilulas('Tipo do tema', 'ed-modo', [['escuro', 'Escuro'], ['claro', 'Claro']] as const, rascunho.escuro ? 'escuro' : 'claro',
    (m) => { rascunho = { ...rascunho, escuro: m === 'escuro' }; atualizar(); });
  const campoModo = el('div', 'ed-campo');
  const rotuloModo = el('span', 'ed-rotulo', 'Tipo');
  rotuloModo.setAttribute('aria-hidden', 'true'); // a legenda do grupo já diz
  campoModo.append(rotuloModo, modo.raiz);
  linhaBase.append(campoModo);
  const avisoTipo = el('p', 'ed-aviso');
  avisoTipo.setAttribute('role', 'status');
  gBase.append(linhaBase, avisoTipo);

  // As 13 cores
  const linhas = new Map<CorTema, LinhaCor>();
  function linhaCor({ cor, rotulo, ajuda, ajudaClaro = ajuda }: CampoCor): HTMLElement {
    const id = `ed-cor-${cor}`;
    const li = el('div', 'ed-cor');
    const amostra = el('input', 'ed-amostra');
    amostra.type = 'color';
    amostra.setAttribute('aria-label', `Escolher a cor: ${rotulo}`);
    const textos = el('div', 'ed-cor-textos');
    const l = el('label', 'ed-cor-nome', rotulo);
    l.htmlFor = id;
    const dica = el('span', 'ed-cor-ajuda', ajuda);
    dica.id = `${id}-ajuda`;
    textos.append(l, dica);
    const nota = el('span', 'ed-cor-nota');
    nota.id = `${id}-nota`;
    const hex = el('input', 'ed-hex');
    hex.id = id;
    hex.type = 'text';
    hex.maxLength = 9; // "#rrggbb" e um espaço colado em cada ponta
    hex.autocomplete = 'off';
    hex.spellcheck = false;
    hex.setAttribute('aria-describedby', `${dica.id} ${nota.id}`);
    let reclamar = false; // o erro de formato só aparece ao sair do campo, não a cada tecla
    const mudar = (texto: string): void => { rascunho = mudarCor(rascunho, cor, texto); atualizar(); };
    amostra.addEventListener('input', () => { reclamar = false; hex.value = amostra.value; mudar(amostra.value); });
    hex.addEventListener('input', () => {
      mudar(hex.value);
      if (!rascunho.invalidas.includes(cor)) amostra.value = rascunho.cores[cor];
    });
    hex.addEventListener('change', () => {
      reclamar = rascunho.invalidas.includes(cor);
      if (!reclamar) hex.value = rascunho.cores[cor]; // "1E1F23" vira "#1e1f23"
      atualizar();
    });
    const linha: LinhaCor = {
      campo: hex,
      preencher: () => { reclamar = false; hex.value = rascunho.cores[cor]; amostra.value = rascunho.cores[cor]; },
      atualizar: (a) => {
        dica.textContent = rascunho.escuro ? ajuda : ajudaClaro;
        const invalida = rascunho.invalidas.includes(cor);
        if (!invalida) reclamar = false;
        const razao = a.razoes[cor];
        const baixo = a.falhas.some((f) => f.cor === cor);
        const erro = invalida && reclamar;
        if (erro) nota.textContent = 'Use #rrggbb';
        else if (razao === undefined) nota.textContent = '';
        else nota.replaceChildren(el('span', 'so-leitor', 'Contraste '), `${formatarRazao(razao)}${baixo ? ' baixo' : ''}`);
        nota.classList.toggle('ed-cor-nota-erro', erro || baixo);
        if (erro || baixo) hex.setAttribute('aria-invalid', 'true'); else hex.removeAttribute('aria-invalid');
      },
    };
    linhas.set(cor, linha);
    li.append(amostra, textos, nota, hex);
    return li;
  }
  const controles = el('div', 'ed-controles');
  controles.append(gBase);
  GRUPOS_CORES.forEach((g, i) => {
    const s = grupo(g.titulo, `ed-g-${i}`);
    s.append(...g.cores.map(linhaCor));
    controles.append(s);
  });

  // Prévia e contraste ficam à vista enquanto os controles rolam; a barra de Salvar, sempre.
  const cartaoPrevia = el('div', 'ap-cartao ap-tema ed-previa');
  const legenda = el('div', 'ed-legenda');
  cartaoPrevia.append(previaGrande(), legenda);

  const contraste = el('section', 'ap-cartao ed-contraste');
  contraste.setAttribute('aria-labelledby', 'ed-contraste-t');
  const tContraste = el('h3', 'ed-grupo-t', 'Contraste mínimo');
  tContraste.id = 'ed-contraste-t';
  const resumo = el('p', 'ed-resumo');
  resumo.setAttribute('role', 'status');
  const falhas = el('ul', 'ed-falhas');
  contraste.append(tContraste, resumo, falhas);

  const salvar = el('button', 'btn btn-primario', 'Salvar tema');
  salvar.type = 'submit';
  salvar.setAttribute('aria-describedby', 'ed-motivo');
  const motivo = el('p', 'ed-motivo');
  motivo.id = 'ed-motivo';
  const botoes = el('div', 'ed-botoes');
  botoes.append(botao('btn', 'Cancelar', () => saida.aoCancelar()), salvar);
  const barra = el('div', 'ap-cartao ed-barra');
  barra.append(motivo, botoes);

  const lado = el('div', 'ed-lado');
  lado.append(cartaoPrevia, contraste);
  const grade = el('div', 'ed-grade');
  grade.append(controles, lado);
  form.append(cabeca, grade, barra);
  raiz.replaceChildren(form);

  const mudou = (): boolean => rascunhoMudou(rascunho, base, nomeInicial);
  const focarCor = (cor: CorTema): void => { const c = linhas.get(cor)!.campo; c.focus(); c.select(); };
  /** O que impede salvar agora, ou null. */
  function impedimento(a: Avaliacao): string | null {
    if (a.motivo) return a.motivo;
    if (editado) return mudou() ? null : 'Nenhuma mudança para salvar.';
    return ctx.estado().pessoais.length >= LIMITE_TEMAS_PESSOAIS ? AVISO_LIMITE : null;
  }

  // Só refaz a lista quando ela muda: clicar num item tira o foco do campo, que atualiza a tela; se o item
  // fosse trocado nesse momento, o clique se perderia.
  let falhasNaTela = '';
  function desenharFalhas(lista: Avaliacao['falhas']): void {
    const agora = JSON.stringify(lista);
    if (agora === falhasNaTela) return;
    falhasNaTela = agora;
    falhas.replaceChildren(...lista.map((f) => {
      const b = botao('ed-falha', '', () => focarCor(f.cor));
      const textos = el('span', 'ed-falha-textos');
      textos.append(el('span', 'ed-falha-nome', f.rotulo), el('span', 'so-leitor', ': '), el('span', 'ed-falha-detalhe', f.detalhe));
      b.append(textos, icone(SETA));
      const li = el('li');
      li.append(b);
      return li;
    }));
  }

  function atualizar(): void {
    const a = avaliar(rascunho);
    const visto: Tema = {
      ...rascunho.cores, id: 'rascunho', nome: rascunho.nome.trim() || 'Sem nome', autor: ctx.nomeUsuario() || 'Você', escuro: rascunho.escuro,
    };
    pintarTema(cartaoPrevia, visto);
    legenda.replaceChildren(...legendaTema(visto, { titulo: 'p' }));
    for (const l of linhas.values()) l.atualizar(a);
    const n = a.falhas.length;
    const metade = rascunho.invalidas.length > 0;
    const texto = n > 0 ? `${n} ${n === 1 ? 'cor abaixo' : 'cores abaixo'} do mínimo. Escolha uma para corrigir:`
      : metade ? 'O resultado aparece quando todas as cores estiverem completas.' : '✓ Todas as cores passam no mínimo (AA).';
    if (resumo.textContent !== texto) resumo.textContent = texto;
    resumo.classList.toggle('ed-resumo-ok', n === 0 && !metade);
    const tipo = avisoDoTipo(rascunho) ?? '';
    if (avisoTipo.textContent !== tipo) avisoTipo.textContent = tipo;
    if (temTextoVisivel(rascunho.nome)) nome.removeAttribute('aria-invalid');
    desenharFalhas(a.falhas);
    const i = impedimento(a);
    motivo.textContent = i ?? 'Pronto para salvar. O tema entra em Instalados.';
    if (i) salvar.setAttribute('aria-disabled', 'true'); else salvar.removeAttribute('aria-disabled');
    saida.aoMudar();
  }

  function preencherCores(): void {
    modo.marcar(rascunho.escuro ? 'escuro' : 'claro');
    for (const l of linhas.values()) l.preencher();
    atualizar();
  }

  async function mudarBase(): Promise<void> {
    const nova = todosOsTemas(ctx.estado()).find((t) => t.id === bases.value);
    if (!nova) return;
    if (coresMudaram(rascunho, base) && !(await confirmar({
      titulo: 'Trocar as cores?', texto: `As cores que você mudou dão lugar às do tema ${nova.nome}.`,
      sim: 'Trocar as cores', nao: 'Manter as minhas',
    }))) { bases.value = base.id; return; }
    base = nova;
    rascunho = trocarBase(rascunho, nova);
    preencherCores();
  }

  /** Com algo faltando, o botão leva ao primeiro campo a resolver. */
  function irAoProblema(a: Avaliacao): void {
    if (!temTextoVisivel(rascunho.nome)) { nome.setAttribute('aria-invalid', 'true'); nome.focus(); return; }
    const cor = GRUPOS_CORES.flatMap((g) => g.cores).map((c) => c.cor)
      .find((c) => rascunho.invalidas.includes(c)) ?? a.falhas[0]?.cor;
    if (cor) focarCor(cor);
  }

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const a = avaliar(rascunho);
    if (impedimento(a)) { irAoProblema(a); return; }
    const p = ctx.exclusivo(async () => {
      const id = editado?.id ?? gerarId(rascunho.nome, new Set(todosOsTemas(ctx.estado()).map((t) => t.id)));
      const t = temaDoRascunho(rascunho, id, ctx.nomeUsuario());
      if (!t.ok) { avisar('O tema não passou na validação. Confira as cores.', 'erro'); return; }
      // Parado enquanto grava: o que fosse digitado agora não entraria no tema salvo.
      const foco = document.activeElement;
      form.inert = true;
      const r = await guardarPessoal(ctx.estado(), t.tema, ctx.salvar).finally(() => { form.inert = false; });
      if (!r.ok) {
        // Parado, o formulário solta o foco para a página em volta. Se a pessoa já foi a outro lugar, fica lá.
        if (document.activeElement?.contains(form) && foco instanceof HTMLElement) foco.focus();
        avisar('Não foi possível salvar o tema. Nada foi perdido: tente de novo.', 'erro');
        return;
      }
      ctx.mudar(r.estado);
      // Salvo: não há mais o que perguntar ao sair.
      base = t.tema;
      rascunho = rascunhoDe(t.tema, nomeInicial);
      saida.aoSalvar(t.tema);
    });
    gravando = p.finally(() => { gravando = null; });
  });

  preencherCores();

  return {
    mudou,
    podeFechar: () => podeFechar(gravando, () => perguntaAoSair(rascunho, base, nomeInicial), confirmar),
    atualizarBases: () => { if (!editado) preencherBases(); atualizar(); },
    focar: () => { nome.focus(); },
  };
}
