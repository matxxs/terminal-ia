// Aba "Criar o meu": cria um tema a partir de outro ou edita um tema criado no app. Não troca o tema do app
// enquanto edita; só grava o que passa na mesma validação de um arquivo importado.
import { temTextoVisivel } from '../../shared/nome.ts';
import type { CorTema, Tema } from '../../shared/temas.ts';
import { avisar } from '../componentes/avisos.ts';
import { confirmar } from '../componentes/confirmar.ts';
import { el, pilulas } from '../componentes/dom.ts';
import type { ContextoTemas } from './aparencia-biblioteca.ts';
import { criarBarra, criarContraste, criarGrupo, criarGrupoBase, criarLinhaCor, criarNome, type EmEdicao, type LinhaCor } from './aparencia-editor-pecas.ts';
import { AVISO_LIMITE, LIMITE_TEMAS_PESSOAIS, type TemaPessoal } from './aparencia-logica.ts';
import { legendaTema, pintarTema, previaGrande } from './aparencia-previa.ts';
import {
  GRUPOS_CORES, avaliar, avisoDoTipo, coresMudaram, gerarId, mudarCor, perguntaAoSair, podeFechar, rascunhoDe, rascunhoMudou,
  temaDoRascunho, trocarBase,
  type Avaliacao, type Rascunho,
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

/** O alto do editor: o que está sendo feito e que nada muda no app até salvar. */
function criarCabeca(texto: string): HTMLElement {
  const cabeca = el('div', 'ed-cabeca');
  const titulo = el('h3', 'ed-titulo', texto);
  titulo.id = 'ed-titulo';
  cabeca.append(titulo, el('p', 'ed-sub', 'A prévia muda na hora. O app continua com o tema de agora até você salvar e aplicar.'));
  return cabeca;
}

export function montarEditor(raiz: HTMLElement, ctx: ContextoTemas, saida: SaidaEditor, editado: TemaPessoal | null): Editor {
  let base: Tema = editado ?? temaAtivo(ctx.estado());
  const nomeInicial = editado?.nome ?? '';
  let rascunho: Rascunho = rascunhoDe(base, nomeInicial);
  let gravando: Promise<void> | null = null;

  // ---- Controles: a base, o nome, o modo e as 13 cores ----
  const nome = criarNome(nomeInicial);
  nome.addEventListener('input', () => { rascunho = { ...rascunho, nome: nome.value }; atualizar(); });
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
    bases.addEventListener('change', () => { void mudarBase(); });
  }
  const modo = pilulas('Tipo do tema', 'ed-modo', [['escuro', 'Escuro'], ['claro', 'Claro']] as const, rascunho.escuro ? 'escuro' : 'claro',
    (m) => { rascunho = { ...rascunho, escuro: m === 'escuro' }; atualizar(); });
  const grupoBase = criarGrupoBase(editado ? null : bases, nome, modo.raiz);

  const linhas = new Map<CorTema, LinhaCor>();
  const emEdicao: EmEdicao = {
    rascunho: () => rascunho, atualizar,
    mudarCor(cor, texto) { rascunho = mudarCor(rascunho, cor, texto); atualizar(); },
  };
  const controles = el('div', 'ed-controles');
  controles.append(grupoBase.el);
  GRUPOS_CORES.forEach((g, i) => {
    const s = criarGrupo(g.titulo, `ed-g-${i}`);
    for (const c of g.cores) { const l = criarLinhaCor(c, emEdicao); linhas.set(c.cor, l); s.append(l.el); }
    controles.append(s);
  });

  // ---- Prévia e contraste ficam à vista enquanto os controles rolam; a barra de Salvar, sempre ----
  const cartaoPrevia = el('div', 'ap-cartao ap-tema ed-previa');
  const legenda = el('div', 'ed-legenda');
  cartaoPrevia.append(previaGrande(), legenda);
  const focarCor = (cor: CorTema): void => { const c = linhas.get(cor)!.campo; c.focus(); c.select(); };
  const contraste = criarContraste(focarCor);
  const barra = criarBarra(() => saida.aoCancelar());

  const lado = el('div', 'ed-lado');
  lado.append(cartaoPrevia, contraste.el);
  const grade = el('div', 'ed-grade');
  grade.append(controles, lado);
  const form = el('form', 'ed');
  form.noValidate = true;
  form.setAttribute('aria-labelledby', 'ed-titulo');
  form.append(criarCabeca(editado ? `Editar ${editado.nome}` : 'Novo tema'), grade, barra.el);
  raiz.replaceChildren(form);

  const mudou = (): boolean => rascunhoMudou(rascunho, base, nomeInicial);
  /** O que impede salvar agora, ou null. */
  function impedimento(a: Avaliacao): string | null {
    if (a.motivo) return a.motivo;
    if (editado) return mudou() ? null : 'Nenhuma mudança para salvar.';
    return ctx.estado().pessoais.length >= LIMITE_TEMAS_PESSOAIS ? AVISO_LIMITE : null;
  }

  function atualizar(): void {
    const a = avaliar(rascunho);
    const visto: Tema = {
      ...rascunho.cores, id: 'rascunho', nome: rascunho.nome.trim() || 'Sem nome', autor: ctx.nomeUsuario() || 'Você', escuro: rascunho.escuro,
    };
    pintarTema(cartaoPrevia, visto);
    legenda.replaceChildren(...legendaTema(visto, { titulo: 'p' }));
    for (const l of linhas.values()) l.atualizar(a);
    contraste.pintarResumo(a.falhas.length, rascunho.invalidas.length === 0);
    const tipo = avisoDoTipo(rascunho) ?? '';
    if (grupoBase.avisoTipo.textContent !== tipo) grupoBase.avisoTipo.textContent = tipo;
    if (temTextoVisivel(rascunho.nome)) nome.removeAttribute('aria-invalid');
    contraste.pintarLista(a.falhas);
    barra.pintar(impedimento(a));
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

  async function gravar(): Promise<void> {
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
  }
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const a = avaliar(rascunho);
    if (impedimento(a)) { irAoProblema(a); return; }
    gravando = ctx.exclusivo(gravar).finally(() => { gravando = null; });
  });

  preencherCores();

  return {
    mudou,
    podeFechar: () => podeFechar(gravando, () => perguntaAoSair(rascunho, base, nomeInicial), confirmar),
    atualizarBases: () => { if (!editado) preencherBases(); atualizar(); },
    focar: () => { nome.focus(); },
  };
}
