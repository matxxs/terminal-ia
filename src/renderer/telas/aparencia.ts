// Seção Tema de Configurações (antes, a tela "Aparência e temas"): cabeçalho, importação e as três abas. O conteúdo de cada
// aba está em aparencia-biblioteca.ts (Explorar e Instalados) e aparencia-editor.ts (Criar o meu).
import { indiceDaTecla } from '../a11y.ts';
import { guardarSaida } from '../roteador.ts';
import { aplicarTema } from '../tema.ts';
import { avisar } from '../componentes/avisos.ts';
import { ICONE_BAIXAR, botao, el, icone } from '../componentes/dom.ts';
import { umPorVez } from '../componentes/gravacao.ts';
import { montarBiblioteca, type ContextoTemas } from './aparencia-biblioteca.ts';
import { montarEditor, type Editor } from './aparencia-editor.ts';
import { LIMITE_IMPORTACAO, interpretarImportacao, type TemaPessoal } from './aparencia-logica.ts';
import { guardarPessoal, temaAtivo, temasInstalados, todosOsTemas, type EstadoTemas } from './temas-estado.ts';

export interface ContextoAparencia {
  nomeUsuario: () => string;
  temas: () => EstadoTemas;
  /** Guarda no app o estado que acabou de ser gravado. */
  aoMudarTemas: (e: EstadoTemas) => void;
}

/** Grava uma chave de config; false se o main recusou ou não respondeu. */
export async function salvarConfig(chave: string, valor: unknown): Promise<boolean> {
  try { return (await window.api.config.salvar(chave, valor)).ok; } catch { return false; }
}

type Aba = 'explorar' | 'instalados' | 'criar';
const ABAS: readonly Aba[] = ['explorar', 'instalados', 'criar'];

function criarCabeca(aoImportar: (f: File) => Promise<void>): HTMLElement {
  const h2 = el('h2', undefined, 'Tema');
  h2.id = 'ap-titulo';
  const textos = el('div', 'tela-textos');
  textos.append(h2, el('p', 'tela-sub', 'Escolha o visual do app. Baixe temas da biblioteca, importe um arquivo ou crie o seu.'));
  const arquivo = el('input');
  arquivo.type = 'file';
  arquivo.accept = '.json,application/json';
  arquivo.hidden = true;
  arquivo.addEventListener('change', () => {
    const f = arquivo.files?.[0];
    if (f) void aoImportar(f).finally(() => { arquivo.value = ''; });
  });
  const importar = botao('btn ap-importar', '', () => { arquivo.click(); });
  importar.append(icone(ICONE_BAIXAR), 'Importar arquivo de tema…');
  const cabeca = el('header', 'tela-cabeca');
  cabeca.append(textos, importar, arquivo);
  return cabeca;
}

/** Os botões das três abas, com as setas do teclado. O nome e a marca de cada um são de `rotularAbas`. */
function criarAbas(atual: () => Aba, abrir: (a: Aba) => Promise<unknown>): { lista: HTMLElement; abas: Record<Aba, HTMLButtonElement> } {
  const lista = el('div', 'ap-abas');
  lista.setAttribute('role', 'tablist');
  lista.setAttribute('aria-label', 'Temas');
  const abas = Object.fromEntries(ABAS.map((a) => {
    const b = botao('ap-aba', '', () => { void abrir(a); });
    b.id = `ap-aba-${a}`;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', a === 'criar' ? 'ap-painel-criar' : 'ap-painel-temas');
    lista.append(b);
    return [a, b];
  })) as Record<Aba, HTMLButtonElement>;
  lista.addEventListener('keydown', (ev) => {
    if (ev.ctrlKey || ev.altKey || ev.metaKey || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(ev.key)) return;
    ev.preventDefault();
    const i = indiceDaTecla(ev.key, ABAS.indexOf(atual()), ABAS.length)!;
    void abrir(ABAS[i]!).then(() => abas[atual()].focus());
  });
  return { lista, abas };
}

function criarPainel(id: string): HTMLElement {
  const p = el('div', 'ap-painel');
  p.id = id;
  p.setAttribute('role', 'tabpanel');
  return p;
}

/** Por que o arquivo não pôde ser importado; a lista vazia tira os erros da tela. */
function criarErros(): { erros: HTMLElement; mostrarErros: (lista: readonly string[]) => void } {
  const erros = el('div', 'ap-erros');
  erros.setAttribute('role', 'alert');
  return {
    erros,
    mostrarErros(lista) {
      if (lista.length === 0) { erros.replaceChildren(); return; }
      const ul = el('ul');
      ul.append(...lista.map((e) => el('li', undefined, e)));
      erros.replaceChildren(el('p', 'ap-erros-t', 'Não foi possível importar o tema:'), ul);
    },
  };
}

/** Devolve a limpeza da tela (solta a pergunta ao sair). */
export function montarAparencia(raiz: HTMLElement, ctx: ContextoAparencia): () => void {
  let aba: Aba = 'explorar';
  let editor: Editor | null = null;

  const temas: ContextoTemas = {
    estado: ctx.temas,
    mudar: (e) => {
      const antes = temaAtivo(ctx.temas());
      ctx.aoMudarTemas(e);
      const agora = temaAtivo(e);
      if (agora !== antes) aplicarTema(agora); // outro tema em uso, ou o em uso foi editado
      rotularAbas();
    },
    salvar: salvarConfig,
    exclusivo: umPorVez(),
    nomeUsuario: ctx.nomeUsuario,
  };

  const secao = el('section', 'ap');
  secao.setAttribute('aria-labelledby', 'ap-titulo');
  const { lista, abas } = criarAbas(() => aba, abrirAba);
  const { erros, mostrarErros } = criarErros();
  const painelTemas = criarPainel('ap-painel-temas');
  const painelCriar = criarPainel('ap-painel-criar');
  painelCriar.setAttribute('aria-labelledby', abas.criar.id);
  secao.append(criarCabeca((f) => importarArquivo(f)), lista, erros, painelTemas, painelCriar);
  raiz.replaceChildren(secao);

  const biblioteca = montarBiblioteca(painelTemas, temas, (t) => { void abrirAba('criar', t).then(() => editor?.focar()); });

  function rotularAbas(): void {
    abas.explorar.textContent = 'Explorar biblioteca';
    abas.instalados.textContent = `Instalados (${temasInstalados(ctx.temas()).length})`;
    abas.criar.textContent = 'Criar o meu';
    for (const a of ABAS) {
      abas[a].setAttribute('aria-selected', String(a === aba));
      abas[a].tabIndex = a === aba ? 0 : -1;
    }
  }

  function mostrarAba(nova: Aba, editado: TemaPessoal | null = null): void {
    aba = nova;
    mostrarErros([]);
    rotularAbas();
    guardarSaida(null);
    painelTemas.hidden = nova === 'criar';
    painelCriar.hidden = nova !== 'criar';
    if (nova === 'criar') {
      editor = montarEditor(painelCriar, temas, {
        aoMudar: () => { guardarSaida(editor?.mudou() ? editor.podeFechar : null); },
        aoSalvar: (t) => {
          mostrarAba('instalados');
          biblioteca.destacar(t.id);
          avisar(`Tema ${t.nome} salvo em Instalados.`);
        },
        aoCancelar: () => {
          void abrirAba(editado ? 'instalados' : 'explorar').then((saiu) => {
            if (!saiu) return;
            if (editado) biblioteca.focar(`editar-${editado.id}`); else abas[aba].focus();
          });
        },
      }, editado);
      return;
    }
    editor = null;
    painelCriar.replaceChildren();
    painelTemas.setAttribute('aria-labelledby', abas[nova].id);
    biblioteca.mostrar(nova);
  }

  /** Troca de aba; com mudanças não salvas no editor, pergunta antes. */
  async function abrirAba(nova: Aba, editado: TemaPessoal | null = null): Promise<boolean> {
    if (nova === aba) return false;
    if (editor && !(await editor.podeFechar())) {
      if (document.activeElement?.getAttribute('role') === 'tab') abas[aba].focus(); // a aba clicada não abriu
      return false;
    }
    mostrarAba(nova, editado);
    return true;
  }

  const importarArquivo = (f: File): Promise<void> => temas.exclusivo(async () => {
    mostrarErros([]);
    if (f.size > LIMITE_IMPORTACAO) { mostrarErros(['O arquivo passa de 64 KB. Um arquivo de tema é bem menor que isso.']); return; }
    let texto: string;
    try { texto = await f.text(); } catch { mostrarErros(['Não foi possível ler o arquivo.']); return; }
    const lido = interpretarImportacao(texto, todosOsTemas(ctx.temas()));
    if (!lido.ok) { mostrarErros(lido.erros); return; }
    const r = await guardarPessoal(ctx.temas(), lido.tema, salvarConfig);
    if (!r.ok) { mostrarErros(['O arquivo está certo, mas não foi possível gravar o tema. Tente de novo.']); return; }
    temas.mudar(r.estado);
    avisar(`Tema ${lido.tema.nome} importado. Está em Instalados.`);
    if (editor) { editor.atualizarBases(); return; } // não tira ninguém do editor
    mostrarAba('instalados');
    biblioteca.destacar(lido.tema.id);
  });
  mostrarAba('explorar');
  return () => guardarSaida(null);
}
