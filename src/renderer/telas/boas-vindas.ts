import type { Projeto } from '../../main/db.ts';
import type { Resp } from '../../shared/api.ts';
import { validarNome } from '../../shared/nome.ts';
import { avisar } from '../componentes/avisos.ts';
import { el, trocarConteudo } from '../componentes/dom.ts';
import { decidirAbertura } from '../projetos-lista.ts';
import { cartaoClis, cartaoNome, cartaoPasta, criarCabeca } from './boas-vindas-cartoes.ts';
import { cartoesLiberados, rotuloBotaoNome, tituloBoasVindas } from './boas-vindas-modelo.ts';

export interface ContextoBoasVindas {
  nomeSalvo: string;
  aoSalvarNome: (nome: string) => void;
  aoAbrirProjeto: (projeto: Projeto) => Promise<void> | void;
  /** Pasta de um recente sumiu: remove o projeto, recarrega as listas e avisa. false: a pessoa preferiu mantê-lo, e nada mudou. */
  aoRemoverProjeto: (id: number, caminho: string, aviso: string) => Promise<boolean>;
}

/** Pasta solta em cima da zona. `pode`: sem o nome salvo, a zona não se acende. */
function ouvirPastaSolta(zona: HTMLElement, pode: () => boolean, aoSoltar: (caminho: string) => void): void {
  zona.addEventListener('dragover', (ev) => {
    ev.preventDefault();
    if (pode()) zona.classList.add('bv-zona-sobre');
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
    aoSoltar(caminho);
  });
}

export function montarBoasVindas(raiz: HTMLElement, aoConcluir: () => void, ctx: ContextoBoasVindas): void {
  let nomeSalvo = ctx.nomeSalvo.trim();
  const secao = el('section', 'bv');
  secao.setAttribute('aria-labelledby', 'bv-titulo');
  const { cabeca, h1 } = criarCabeca(tituloBoasVindas(nomeSalvo, new Date().getHours()));
  const nome = cartaoNome(nomeSalvo);
  const clis = cartaoClis();
  const pasta = cartaoPasta(
    () => { void abrir(() => window.api.projetos.escolher()); },
    (p) => { void abrir(() => window.api.projetos.adicionar(p.caminho), p); },
  );
  secao.append(cabeca, nome.raiz, clis.raiz, pasta.raiz);
  trocarConteudo(raiz, secao);

  const aplicarLiberacao = (): void => {
    const liberado = cartoesLiberados(nomeSalvo);
    for (const c of [clis.raiz, pasta.raiz]) {
      if (liberado) c.removeAttribute('aria-disabled'); else c.setAttribute('aria-disabled', 'true');
      c.classList.toggle('bv-bloqueado', !liberado);
    }
    for (const b of pasta.raiz.querySelectorAll('button')) b.disabled = !liberado;
    nome.selo.textContent = liberado ? '✓' : '1';
    nome.botaoNome.textContent = rotuloBotaoNome(nomeSalvo);
    h1.textContent = tituloBoasVindas(nomeSalvo, new Date().getHours());
  };

  let salvandoNome = false; // Enter/clique duplo não grava (nem avisa) duas vezes
  nome.form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (salvandoNome) return;
    const r = validarNome(nome.entrada.value);
    if (!r.ok) { nome.mostrarErro(r.erro); nome.entrada.focus(); return; }
    void salvarNome(r.nome);
  });
  async function salvarNome(novo: string): Promise<void> {
    salvandoNome = true;
    nome.botaoNome.disabled = true;
    try {
      let res;
      try { res = await window.api.config.salvar('usuario.nome', novo); }
      catch { res = { ok: false as const, erro: 'Não foi possível salvar o nome.' }; }
      if (!res.ok) { nome.mostrarErro(res.erro); return; }
      nome.mostrarErro('');
      nomeSalvo = novo;
      nome.entrada.value = novo;
      ctx.aoSalvarNome(novo);
      aplicarLiberacao();
      avisar('Nome salvo.');
    } finally { salvandoNome = false; nome.botaoNome.disabled = false; }
  }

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
        pasta.botaoPasta.focus(); // o botão clicado saiu da lista
        return;
      }
      await ctx.aoAbrirProjeto(d.projeto);
      aoConcluir();
    } finally { abrindo = false; }
  };
  ouvirPastaSolta(pasta.zona, () => cartoesLiberados(nomeSalvo), (caminho) => { void abrir(() => window.api.projetos.adicionar(caminho)); });

  async function carregarRecentes(): Promise<void> {
    let projetos: Projeto[] | null = null;
    try { projetos = await window.api.projetos.listar(); } catch { /* fica null: o cartão diz que não deu */ }
    pasta.pintarRecentes(projetos, cartoesLiberados(nomeSalvo));
  }

  // Detecção das CLIs e recentes são independentes; falha de uma não derruba a tela.
  void clis.procurar();
  void carregarRecentes();
  aplicarLiberacao();
}
