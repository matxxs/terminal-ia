import type { Projeto } from '../../main/db.ts';
import type { Resp } from '../../shared/api.ts';
import { validarNome } from '../../shared/nome.ts';
import { avisar } from '../componentes/avisos.ts';
import { trocarConteudo } from '../componentes/dom.ts';
import { decidirAbertura } from '../projetos-lista.ts';
import { cartoesLiberados, modeloClis, rotuloBotaoNome, tituloBoasVindas, type CliVisao } from './boas-vindas-modelo.ts';

export interface ContextoBoasVindas {
  nomeSalvo: string;
  aoSalvarNome: (nome: string) => void;
  aoAbrirProjeto: (projeto: Projeto) => Promise<void> | void;
  /** Pasta de um recente sumiu: remove o projeto, recarrega as listas e avisa. false: a pessoa preferiu mantê-lo, e nada mudou. */
  aoRemoverProjeto: (id: number, caminho: string, aviso: string) => Promise<boolean>;
}

const NS = 'http://www.w3.org/2000/svg';
function svg(d: string, classe: string): SVGElement {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', classe);
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
}
const ICONE_TERMINAL = 'M4 5h16v14H4zM7 9l3 3-3 3M12 15h5';
const ICONE_PASTA = 'M3 6a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texto?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

function cartao(numero: string, tituloId: string, titulo: string, descricao: string): { raiz: HTMLElement; corpo: HTMLElement; selo: HTMLElement } {
  const raiz = el('section', 'cartao bv-cartao');
  raiz.setAttribute('aria-labelledby', tituloId);
  const selo = el('span', 'bv-selo', numero);
  selo.setAttribute('aria-hidden', 'true');
  const cab = el('div', 'bv-cab');
  const h = el('h2', undefined, titulo);
  h.id = tituloId;
  cab.append(h, el('p', 'bv-desc', descricao));
  const corpo = el('div', 'bv-corpo');
  const topo = el('div', 'bv-topo');
  topo.append(selo, cab);
  raiz.append(topo, corpo);
  return { raiz, corpo, selo };
}

function itemCli(c: CliVisao): HTMLElement {
  const li = el('li', c.encontrada ? 'bv-cli' : 'bv-cli bv-cli-ausente');
  let logo: HTMLElement;
  if (c.mono) {
    logo = el('span', 'bv-logo bv-logo-mono');
    logo.style.setProperty('mask-image', `url(${c.logo})`);
    logo.style.setProperty('-webkit-mask-image', `url(${c.logo})`);
    logo.setAttribute('aria-hidden', 'true');
  } else {
    const img = el('img', 'bv-logo');
    img.src = c.logo;
    img.alt = '';
    logo = img;
  }
  const texto = el('span', 'bv-cli-texto');
  texto.append(el('span', 'bv-cli-nome', c.nome));
  const sit = el('span', c.encontrada ? 'bv-situacao bv-ok' : 'bv-situacao bv-ausente');
  const marca = el('span', undefined, c.encontrada ? '✓' : '✕');
  marca.setAttribute('aria-hidden', 'true');
  sit.append(marca, document.createTextNode(' ' + c.situacao));
  texto.append(sit);
  if (c.instrucao) texto.append(el('span', 'bv-instrucao', c.instrucao));
  li.append(logo, texto);
  return li;
}

export function montarBoasVindas(raiz: HTMLElement, aoConcluir: () => void, ctx: ContextoBoasVindas): void {
  let nomeSalvo = ctx.nomeSalvo.trim();
  const secao = el('section', 'bv');
  secao.setAttribute('aria-labelledby', 'bv-titulo');

  const cabeca = el('header', 'bv-cabeca');
  const logo = el('span', 'bv-marca');
  logo.append(svg(ICONE_TERMINAL, 'bv-marca-icone'));
  const h1 = el('h1', undefined, tituloBoasVindas(nomeSalvo, new Date().getHours()));
  h1.id = 'bv-titulo';
  cabeca.append(logo, h1, el('p', 'bv-sub', 'Suas CLIs de IA, terminais reais e o contexto do projeto num só lugar.'));
  secao.append(cabeca);

  // 1. Nome
  const c1 = cartao('1', 'bv-t1', 'Como devemos chamar você?', 'Usamos o seu nome para cumprimentar você aqui no app.');
  const form = el('form', 'bv-form');
  form.noValidate = true;
  const label = el('label', undefined, 'Seu nome');
  label.htmlFor = 'bv-nome';
  const entrada = el('input');
  entrada.id = 'bv-nome';
  entrada.type = 'text';
  entrada.maxLength = 40;
  entrada.autocomplete = 'name';
  entrada.value = nomeSalvo;
  const botaoNome = el('button', 'btn btn-primario', rotuloBotaoNome(nomeSalvo));
  botaoNome.type = 'submit';
  const linha = el('div', 'bv-linha');
  linha.append(entrada, botaoNome);
  const erro = el('p', 'bv-erro');
  erro.id = 'bv-nome-erro';
  erro.setAttribute('role', 'alert');
  form.append(label, linha, erro);
  c1.corpo.append(form);

  // 2. CLIs
  const c2 = cartao('2', 'bv-t2', 'CLIs encontradas no seu computador', 'Usamos as suas contas. Nenhum modelo vem embutido no app.');
  const listaClis = el('ul', 'bv-clis');
  listaClis.setAttribute('aria-label', 'CLIs de IA');
  const notaClis = el('p', 'bv-desc', 'Procurando as CLIs…');
  c2.corpo.append(notaClis, listaClis);

  // 3. Pasta
  const c3 = cartao('3', 'bv-t3', 'Abra a pasta de um projeto', 'Os agentes trabalham nos arquivos dessa pasta.');
  const zona = el('div', 'bv-zona');
  zona.append(svg(ICONE_PASTA, 'bv-zona-icone'), el('p', undefined, 'Arraste uma pasta aqui ou'));
  const botaoPasta = el('button', 'btn btn-primario', 'Escolher pasta…');
  botaoPasta.type = 'button';
  zona.append(botaoPasta);
  const tituloRecentes = el('h3', 'bv-recentes-t', 'Recentes');
  const listaRecentes = el('ul', 'bv-recentes');
  listaRecentes.setAttribute('aria-label', 'Projetos recentes');
  const vazio = el('p', 'bv-desc');
  c3.corpo.append(zona, tituloRecentes, listaRecentes, vazio);

  secao.append(c1.raiz, c2.raiz, c3.raiz);
  trocarConteudo(raiz, secao);

  const aplicarLiberacao = (): void => {
    const liberado = cartoesLiberados(nomeSalvo);
    for (const c of [c2.raiz, c3.raiz]) {
      if (liberado) c.removeAttribute('aria-disabled'); else c.setAttribute('aria-disabled', 'true');
      c.classList.toggle('bv-bloqueado', !liberado);
    }
    for (const b of c3.corpo.querySelectorAll('button')) b.disabled = !liberado;
    c1.selo.textContent = liberado ? '✓' : '1';
    botaoNome.textContent = rotuloBotaoNome(nomeSalvo);
    h1.textContent = tituloBoasVindas(nomeSalvo, new Date().getHours());
  };

  const mostrarErro = (msg: string): void => {
    erro.textContent = msg;
    if (msg) { entrada.setAttribute('aria-invalid', 'true'); entrada.setAttribute('aria-describedby', 'bv-nome-erro'); }
    else { entrada.removeAttribute('aria-invalid'); entrada.removeAttribute('aria-describedby'); }
  };

  let salvandoNome = false; // Enter/clique duplo não grava (nem avisa) duas vezes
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
        aplicarLiberacao();
        avisar('Nome salvo.');
      } finally { salvandoNome = false; botaoNome.disabled = false; }
    })();
  });
  entrada.addEventListener('input', () => { if (erro.textContent) mostrarErro(''); });

  // `recente`: projeto salvo que foi clicado; se a pasta dele sumiu, sai dos recentes.
  let abrindo = false; // clique duplo não abre (nem remove) duas vezes
  const abrir = async (obter: () => Promise<Resp<Projeto | null>>, recente: Projeto | null = null): Promise<void> => {
    if (!cartoesLiberados(nomeSalvo) || abrindo) return;
    abrindo = true;
    try {
      let r: Resp<Projeto | null>;
      try { r = await obter(); } catch { avisar('Não foi possível abrir a pasta.', 'erro'); return; }
      const d = decidirAbertura(r, recente);
      if (d.acao === 'nada') return; // diálogo cancelado
      if (d.acao === 'avisar') { avisar(d.aviso, 'erro'); return; }
      if (d.acao === 'remover') {
        if (!(await ctx.aoRemoverProjeto(d.id, d.caminho, d.aviso))) return;
        if (!raiz.contains(secao)) return; // a tela foi trocada enquanto removia
        await carregarRecentes();
        botaoPasta.focus(); // o botão clicado saiu da lista
        return;
      }
      await ctx.aoAbrirProjeto(d.projeto);
      aoConcluir();
    } finally { abrindo = false; }
  };

  botaoPasta.addEventListener('click', () => { void abrir(() => window.api.projetos.escolher()); });

  zona.addEventListener('dragover', (ev) => {
    ev.preventDefault();
    if (cartoesLiberados(nomeSalvo)) zona.classList.add('bv-zona-sobre');
  });
  zona.addEventListener('dragleave', () => zona.classList.remove('bv-zona-sobre'));
  zona.addEventListener('drop', (ev) => {
    ev.preventDefault();
    zona.classList.remove('bv-zona-sobre');
    const arquivo = ev.dataTransfer?.files[0];
    if (!arquivo) return;
    let caminho = '';
    try { caminho = window.api.caminhoDoArquivo(arquivo); } catch { caminho = ''; }
    if (!caminho) { avisar('Não foi possível ler o caminho da pasta solta.', 'erro'); return; }
    void abrir(() => window.api.projetos.adicionar(caminho));
  });

  // Detecção das CLIs e recentes são independentes; falha de uma não derruba a tela.
  void (async () => {
    try {
      const visoes = modeloClis(await window.api.clis.detectar());
      notaClis.remove();
      listaClis.replaceChildren(...visoes.map(itemCli));
    } catch {
      notaClis.textContent = 'Não foi possível verificar as CLIs agora. Abra a tela de novo para tentar outra vez.';
      notaClis.classList.add('bv-erro-nota');
    }
  })();
  async function carregarRecentes(): Promise<void> {
    let projetos: Projeto[] = [];
    let falhou = false;
    try { projetos = await window.api.projetos.listar(); } catch { falhou = true; }
    vazio.textContent = falhou ? 'Não foi possível ler os projetos.' : 'Nenhum projeto recente ainda.';
    vazio.classList.toggle('bv-erro-nota', falhou);
    vazio.hidden = projetos.length > 0;
    tituloRecentes.hidden = projetos.length === 0;
    listaRecentes.replaceChildren(...projetos.slice(0, 5).map((p) => {
      const li = el('li');
      const b = el('button', 'bv-recente');
      b.type = 'button';
      b.disabled = !cartoesLiberados(nomeSalvo);
      b.append(el('span', 'bv-recente-nome', p.nome), el('span', 'bv-recente-caminho', p.caminho));
      b.addEventListener('click', () => { void abrir(() => window.api.projetos.adicionar(p.caminho), p); });
      li.append(b);
      return li;
    }));
  }
  void carregarRecentes();

  aplicarLiberacao();
}
