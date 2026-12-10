import { TEMAS, razaoContraste } from '../../shared/temas.ts';
import type { Tema } from '../../shared/temas.ts';
import { validarNome } from '../../shared/nome.ts';
import { aplicarTema } from '../tema.ts';
import { avisar } from '../componentes/avisos.ts';
import { abrirModal } from '../componentes/modal.ts';
import {
  ID_PADRAO, LIMITE_IMPORTACAO, escolherTemaAtivo, executarRemocao, filtrarTemas, interpretarImportacao, serializarImportados,
  type ModoFiltro,
} from './aparencia-logica.ts';
import type { ContextoBoasVindas } from './boas-vindas.ts';

export interface ContextoAparencia extends Pick<ContextoBoasVindas, 'nomeSalvo' | 'aoSalvarNome'> {
  importados: () => Tema[];
  temaAtivoId: () => string;
  /** Guarda no estado do app o tema aplicado e a lista de importados já persistidos. */
  aoMudarTemas: (ativoId: string, importados: Tema[]) => void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

const MODOS: [ModoFiltro, string][] = [['todos', 'Todos'], ['escuros', 'Escuros'], ['claros', 'Claros'], ['importados', 'Importados']];
const CORES_CARTAO: (keyof Tema)[] = ['fundo', 'painel', 'principal', 'borda', 'texto', 'suave', 'acento', 'verde', 'amarelo', 'vermelho'];

async function salvar(chave: string, valor: unknown, falha: string): Promise<boolean> {
  try {
    const r = await window.api.config.salvar(chave, valor);
    if (!r.ok) { avisar(r.erro || falha, 'erro'); return false; }
    return true;
  } catch {
    avisar(falha, 'erro');
    return false;
  }
}

function previa(): HTMLElement {
  const p = el('div', 'ap-previa');
  p.setAttribute('aria-hidden', 'true');
  const lateral = el('div', 'ap-previa-lateral');
  lateral.append(el('span', 'ap-barra ap-barra-acento'), el('span', 'ap-barra'), el('span', 'ap-barra'));
  const corpo = el('div', 'ap-previa-corpo');
  corpo.append(el('span', 'ap-linha ap-linha-suave'), el('span', 'ap-linha ap-linha-verde'), el('span', 'ap-linha ap-linha-amarela'), el('span', 'ap-linha ap-linha-vermelha'));
  p.append(lateral, corpo);
  return p;
}

function cartaoTema(t: Tema, ativo: boolean, importado: boolean, aoAplicar: () => void, aoRemover: () => void): HTMLElement {
  const li = el('li', ativo ? 'ap-cartao ap-ativo' : 'ap-cartao');
  for (const k of CORES_CARTAO) li.style.setProperty(`--t-${k}`, t[k] as string);
  const nome = el('h3', 'ap-nome', t.nome);
  const selos = el('span', 'ap-selos');
  selos.append(el('span', 'ap-selo', t.escuro ? 'Escuro' : 'Claro'));
  if (importado) selos.append(el('span', 'ap-selo', 'Importado'));
  if (ativo) selos.append(el('span', 'ap-selo ap-selo-ativo', 'Ativo'));
  const topo = el('div', 'ap-topo');
  topo.append(nome, selos);
  const pontos = el('span', 'ap-pontos');
  pontos.setAttribute('aria-hidden', 'true');
  for (const c of ['acento', 'verde', 'amarelo', 'vermelho']) pontos.append(el('span', `ap-ponto ap-ponto-${c}`));
  const razao = razaoContraste(t.texto, t.painel).toFixed(1).replace('.', ',');
  const meta = el('p', 'ap-meta', `por ${t.autor} · Contraste do texto ${razao}:1`);
  const rodape = el('div', 'ap-acoes');
  const aplicar = el('button', 'btn ap-aplicar', 'Aplicar');
  aplicar.type = 'button';
  aplicar.dataset.foco = `apl-${t.id}`;
  aplicar.setAttribute('aria-label', `Aplicar tema ${t.nome}`);
  aplicar.setAttribute('aria-pressed', String(ativo));
  aplicar.addEventListener('click', aoAplicar);
  rodape.append(aplicar);
  if (importado) {
    const rem = el('button', 'btn btn-ghost', 'Remover');
    rem.type = 'button';
    rem.dataset.foco = `rem-${t.id}`;
    rem.setAttribute('aria-label', `Remover tema ${t.nome}`);
    rem.addEventListener('click', aoRemover);
    rodape.append(rem);
  }
  li.append(previa(), topo, meta, rodape);
  li.querySelector('.ap-topo')!.append(pontos);
  return li;
}

export function montarAparencia(raiz: HTMLElement, ctx: ContextoAparencia): void {
  let nomeSalvo = ctx.nomeSalvo.trim();
  let importados = ctx.importados();
  let ativoId = ctx.temaAtivoId();
  let modo: ModoFiltro = 'todos';
  let busca = '';
  let salvandoNome = false;
  let ocupado = false; // aplicar, remover e importar não se atropelam

  const secao = el('section', 'ap');
  secao.setAttribute('aria-labelledby', 'ap-titulo');
  const cabeca = el('header', 'ap-cabeca');
  const h1 = el('h1', undefined, 'Aparência e temas');
  h1.id = 'ap-titulo';
  cabeca.append(h1, el('p', 'bv-sub', 'Escolha o visual do app, importe um arquivo de tema e ajuste como devemos chamar você.'));

  // Nome
  const blocoNome = el('section', 'cartao ap-bloco');
  blocoNome.setAttribute('aria-labelledby', 'ap-nome-t');
  const hNome = el('h2', undefined, 'Seu nome');
  hNome.id = 'ap-nome-t';
  const form = el('form', 'bv-form');
  form.noValidate = true;
  const rotuloNome = el('label', undefined, 'Nome');
  rotuloNome.htmlFor = 'ap-nome';
  const entrada = el('input');
  entrada.id = 'ap-nome';
  entrada.type = 'text';
  entrada.maxLength = 40;
  entrada.autocomplete = 'name';
  entrada.value = nomeSalvo;
  const botaoNome = el('button', 'btn btn-primario', 'Salvar nome');
  botaoNome.type = 'submit';
  const linhaNome = el('div', 'bv-linha');
  linhaNome.append(entrada, botaoNome);
  const erroNome = el('p', 'bv-erro');
  erroNome.id = 'ap-nome-erro';
  erroNome.setAttribute('role', 'alert');
  form.append(rotuloNome, linhaNome, erroNome);
  blocoNome.append(hNome, form);

  // Biblioteca
  const blocoBib = el('section', 'ap-bloco');
  blocoBib.setAttribute('aria-labelledby', 'ap-bib-t');
  const cabBib = el('div', 'ap-bib-cab');
  const hBib = el('h2', undefined, 'Biblioteca de temas');
  hBib.id = 'ap-bib-t';
  const importar = el('button', 'btn', 'Importar tema (JSON)');
  importar.type = 'button';
  importar.dataset.foco = 'ap-importar';
  const arquivo = el('input', 'so-leitor');
  arquivo.type = 'file';
  arquivo.accept = '.json,application/json';
  arquivo.tabIndex = -1;
  arquivo.setAttribute('aria-hidden', 'true');
  cabBib.append(hBib, importar, arquivo);
  const errosImport = el('div', 'ap-erros');
  errosImport.id = 'ap-erros';
  errosImport.setAttribute('role', 'alert');

  const barra = el('div', 'ap-barra-filtros');
  const grupo = el('fieldset', 'ap-seg');
  grupo.append(el('legend', 'so-leitor', 'Mostrar temas'));
  for (const [valor, rotulo] of MODOS) {
    const l = el('label', 'ap-seg-item');
    const r = el('input', 'ap-seg-radio');
    r.type = 'radio';
    r.name = 'ap-modo';
    r.value = valor;
    r.checked = valor === modo;
    r.addEventListener('change', () => { modo = valor; desenhar(); });
    l.append(r, el('span', undefined, rotulo));
    grupo.append(l);
  }
  const campoBusca = el('div', 'ap-busca');
  const rotuloBusca = el('label', undefined, 'Buscar tema');
  rotuloBusca.htmlFor = 'ap-busca';
  const busque = el('input');
  busque.id = 'ap-busca';
  busque.type = 'search';
  busque.autocomplete = 'off';
  busque.addEventListener('input', () => { busca = busque.value; desenhar(); });
  campoBusca.append(rotuloBusca, busque);
  barra.append(grupo, campoBusca);

  const contagem = el('p', 'ap-contagem');
  contagem.setAttribute('role', 'status');
  contagem.setAttribute('aria-live', 'polite');
  const lista = el('ul', 'ap-grade');
  lista.setAttribute('aria-label', 'Temas disponíveis');
  const vazio = el('p', 'bv-desc', 'Nenhum tema encontrado. Mude o filtro ou a busca.');
  vazio.hidden = true;
  blocoBib.append(cabBib, errosImport, barra, contagem, lista, vazio);

  secao.append(cabeca, blocoNome, blocoBib);
  raiz.replaceChildren(secao);

  const todos = (): Tema[] => [...TEMAS, ...importados];

  function desenhar(): void {
    const foco = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.foco : undefined;
    const ids = new Set(importados.map((t) => t.id));
    const visiveis = filtrarTemas(todos(), ids, modo, busca);
    lista.replaceChildren(...visiveis.map((t) => cartaoTema(t, t.id === ativoId, ids.has(t.id), () => { void aplicar(t); }, () => { void remover(t); })));
    lista.hidden = visiveis.length === 0;
    vazio.hidden = visiveis.length > 0;
    const texto = `${visiveis.length} ${visiveis.length === 1 ? 'tema' : 'temas'}`;
    if (contagem.textContent !== texto) contagem.textContent = texto;
    if (foco) lista.querySelector<HTMLElement>(`[data-foco="${CSS.escape(foco)}"]`)?.focus();
  }

  async function aplicar(t: Tema): Promise<void> {
    if (ocupado) return;
    ocupado = true;
    try {
      if (t.id === ativoId) { avisar(`Tema ${t.nome} já está em uso.`); return; }
      if (!(await salvar('tema', t.id, 'Não foi possível salvar o tema.'))) return;
      aplicarTema(t);
      ativoId = t.id;
      ctx.aoMudarTemas(ativoId, importados);
      desenhar();
      avisar(`Tema ${t.nome} aplicado.`);
    } finally { ocupado = false; }
  }

  async function remover(t: Tema): Promise<void> {
    if (ocupado) return;
    const corpo = el('p', undefined, `O tema "${t.nome}" será removido da biblioteca.${t.id === ativoId ? ' Ele está em uso; o app volta para o tema Grafite.' : ''}`);
    let confirmado = false;
    await abrirModal({
      titulo: 'Remover tema?',
      corpo,
      acoes: [
        { rotulo: 'Cancelar', aoClicar: () => {} },
        { rotulo: 'Remover tema', primaria: true, aoClicar: () => { confirmado = true; } },
      ],
    });
    if (!confirmado) { lista.querySelector<HTMLElement>(`[data-foco="rem-${CSS.escape(t.id)}"]`)?.focus(); return; }
    ocupado = true;
    try {
      const restantes = importados.filter((x) => x.id !== t.id);
      const eraAtivo = t.id === ativoId;
      const cartoes = [...lista.querySelectorAll<HTMLElement>('.ap-cartao')];
      const i = cartoes.findIndex((c) => c.querySelector(`[data-foco="rem-${CSS.escape(t.id)}"]`));
      const vizinho = (cartoes[i + 1] ?? cartoes[i - 1])?.querySelector<HTMLElement>('[data-foco^="apl-"]')?.dataset.foco;
      const r = await executarRemocao(eraAtivo, (chave, valor) => salvar(chave, valor,
        chave === 'tema' ? 'O tema foi removido, mas não foi possível gravar o tema padrão.' : 'Não foi possível remover o tema.'), restantes);
      if (!r.removido) return;
      importados = restantes;
      if (r.grafiteAplicado) { ativoId = ID_PADRAO; aplicarTema(escolherTemaAtivo(ID_PADRAO, TEMAS)); }
      ctx.aoMudarTemas(ativoId, importados);
      desenhar();
      (vizinho ? lista.querySelector<HTMLElement>(`[data-foco="${CSS.escape(vizinho)}"]`) : null)?.focus();
      if (!lista.contains(document.activeElement)) importar.focus();
      avisar(`Tema ${t.nome} removido.`);
    } finally { ocupado = false; }
  }

  function mostrarErrosImport(erros: string[]): void {
    errosImport.replaceChildren();
    if (erros.length === 0) return;
    const ul = el('ul');
    for (const e of erros) ul.append(el('li', undefined, e));
    errosImport.append(el('p', 'ap-erros-t', 'Não foi possível importar o tema:'), ul);
  }

  async function importarArquivo(f: File): Promise<void> {
    if (ocupado) return;
    ocupado = true;
    try {
      mostrarErrosImport([]);
      if (f.size > LIMITE_IMPORTACAO) { mostrarErrosImport(['O arquivo passa de 64 KB. Um arquivo de tema é bem menor que isso.']); return; }
      let texto: string;
      try { texto = await f.text(); } catch { mostrarErrosImport(['Não foi possível ler o arquivo.']); return; }
      const r = interpretarImportacao(texto, todos());
      if (!r.ok) { mostrarErrosImport(r.erros); return; }
      const novos = [...importados, r.tema];
      if (!(await salvar('temas.importados', serializarImportados(novos), 'Não foi possível salvar o tema importado.'))) return;
      importados = novos;
      ctx.aoMudarTemas(ativoId, importados);
      modo = 'todos';
      busca = '';
      busque.value = '';
      for (const r2 of grupo.querySelectorAll<HTMLInputElement>('input')) r2.checked = r2.value === 'todos';
      desenhar();
      avisar(`Tema ${r.tema.nome} importado. Use Aplicar para usá-lo.`);
    } finally { ocupado = false; }
  }

  importar.addEventListener('click', () => { arquivo.click(); });
  arquivo.addEventListener('change', () => {
    const f = arquivo.files?.[0];
    if (f) void importarArquivo(f).finally(() => { arquivo.value = ''; });
  });

  // Nome: mesma regra e mesmo callback da tela de boas-vindas.
  const mostrarErro = (msg: string): void => {
    erroNome.textContent = msg;
    if (msg) { entrada.setAttribute('aria-invalid', 'true'); entrada.setAttribute('aria-describedby', 'ap-nome-erro'); }
    else { entrada.removeAttribute('aria-invalid'); entrada.removeAttribute('aria-describedby'); }
  };
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (salvandoNome) return;
    const r = validarNome(entrada.value);
    if (!r.ok) { mostrarErro(r.erro); entrada.focus(); return; }
    salvandoNome = true;
    botaoNome.disabled = true;
    void (async () => {
      try {
        let res;
        try { res = await window.api.config.salvar('usuario.nome', r.nome); }
        catch { res = { ok: false as const, erro: 'Não foi possível salvar o nome.' }; }
        if (!res.ok) { mostrarErro(res.erro); return; }
        mostrarErro('');
        nomeSalvo = r.nome;
        entrada.value = r.nome;
        ctx.aoSalvarNome(r.nome);
        avisar('Nome salvo.');
      } finally { salvandoNome = false; botaoNome.disabled = false; }
    })();
  });
  entrada.addEventListener('input', () => { if (erroNome.textContent) mostrarErro(''); });

  desenhar();
}
