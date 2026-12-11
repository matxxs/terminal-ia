// O painel Arquivos e as abas de leitura de uma tela de terminais (telas/terminais.ts): o botão da barra, o painel, as abas
// de arquivo e a vigia da pasta. O que fica aberto vale até fechar o app (nada disto é salvo, nem vira registro de
// terminal); só o painel aberto ou fechado de cada projeto é lembrado entre aberturas, na chave `arquivos.painel`.
import type { AbaArquivo } from '../componentes/barra-abas.ts';
import { botao, rotular } from '../componentes/pecas.ts';
import { aoMudarEdicoes, edicaoDe, esquecerEdicao, esquecerEdicoesDoProjeto, esquecerEscolha, naoSalvo, podeFechar } from './edicoes.ts';
import { esquecerHistorico, esquecerHistoricosDoProjeto } from './historico.ts';
import { montarPainel } from './painel.ts';
import { montarVistaArquivo, type VistaArquivo } from './vista-arquivo.ts';

export const CHAVE_PAINEL = 'arquivos.painel';
/** O botão: um painel entrando pela direita. */
const ICONE_PAINEL = 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM15 4v16';

interface Memoria { caminhos: string[]; vista: string | null; pastas: Set<string> }
/** Por projeto, até fechar o app: as abas de arquivo abertas, a que estava à vista e as pastas abertas na árvore. */
const memorias = new Map<number, Memoria>();
/** Projetos com o painel aberto (config); null: ainda não lido. */
let comPainel: Set<number> | null = null;
let lendo: Promise<void> | null = null;
let contador = 0;

function lerComPainel(): Promise<void> {
  lendo ??= window.api.config.obter<unknown>(CHAVE_PAINEL, []).then((v) => {
    comPainel = new Set(Array.isArray(v) ? v.filter((x): x is number => Number.isSafeInteger(x)) : []);
  }, () => { comPainel = new Set(); });
  return lendo;
}
function salvarComPainel(): void {
  if (comPainel) void window.api.config.salvar(CHAVE_PAINEL, [...comPainel]).catch(() => {});
}

/** O projeto saiu do app: as abas de arquivo dele e o painel lembrado vão junto. */
export function esquecerArquivos(id: number): void {
  memorias.delete(id);
  esquecerEdicoesDoProjeto(id); // quem tira o projeto já perguntou (podeFecharProjeto)
  esquecerHistoricosDoProjeto(id);
  if (comPainel?.delete(id)) salvarComPainel();
}

export interface GanchosArquivos {
  projetoId: number;
  prefixo: string;
  /** Põe a aba de leitura na área dos terminais. */
  colocar(el: HTMLElement): void;
  /** Mostra uma aba (de arquivo ou de terminal) como a barra faz: a tela chama mostrar() daqui e repinta a barra. */
  mostrar(id: string, levarFoco: boolean): void;
  /** Uma aba de arquivo passou a editar, ficou não salva ou foi salva: a barra se repinta. */
  aoMudarAbas(): void;
}

export interface ArquivosDaTela {
  botao: HTMLButtonElement;
  painel: HTMLElement;
  /** O texto do rodapé do app com a aba de arquivo à vista. */
  rodape: HTMLElement;
  /** O painel lembrado já está aberto (a tela espera por isso antes de medir os terminais). */
  pronto: Promise<void>;
  vista(): string | null;
  abas(): AbaArquivo[];
  ehArquivo(id: string): boolean;
  mostrar(id: string): void;
  esconder(): void;
  /** Antes de fechar a aba: se ela tem texto não salvo, pergunta (ou, com "Salvar sozinho", salva). false: não fechar. */
  podeFechar(id: string): Promise<boolean>;
  fechar(id: string): void;
  focar(): void;
  /** O elemento está na aba de arquivo à vista. */
  contem(e: Element | null): boolean;
  /** A aba de arquivo à vista tem mudanças desde o último commit para percorrer. */
  temMudancas(): boolean;
  /** Próxima (1) ou anterior (-1) mudança da aba de arquivo à vista (Ctrl+↓ e Ctrl+↑). */
  /** `repetida`: pela tecla segurada (o aviso de ponta não se repete). */
  irParaMudanca(passo: 1 | -1, repetida?: boolean): void;
  painelAberto(): boolean;
  painelContem(e: Element | null): boolean;
  focarPainel(): void;
  destruir(): void;
}

export function montarArquivos(g: GanchosArquivos): ArquivosDaTela {
  const api = window.api;
  const memoria: Memoria = memorias.get(g.projetoId) ?? { caminhos: [], vista: null, pastas: new Set() };
  memorias.set(g.projetoId, memoria);
  const vistas = new Map<string, VistaArquivo>();
  const velhas = new Set<string>(); // mudaram no disco fora da vista: relidas ao aparecer
  let emVista: string | null = null;
  let vigiando = false;
  let semVigia = false; // a vigia da pasta não funciona: o painel e as abas dizem que não se atualizam sozinhos
  let vivo = true;

  const btn = botao('btn-icone tt-arquivos', '', ICONE_PAINEL);
  rotular(btn, 'Arquivos');
  btn.setAttribute('aria-pressed', 'false');
  const rodape = document.createElement('p');
  rodape.className = 'tt-arq';
  rodape.hidden = true;

  const painel = montarPainel({
    projetoId: g.projetoId,
    prefixo: g.prefixo,
    abertas: memoria.pastas,
    aoAbrirArquivo: (caminho, teclado) => { abrirArquivo(caminho, teclado); },
    aoFechar: (teclado) => { alternarPainel(false); if (teclado) btn.focus(); },
  });

  const idDe = (caminho: string): string | null => [...vistas].find(([, v]) => v.caminho === caminho)?.[0] ?? null;
  function lembrar(): void {
    memoria.caminhos = [...vistas.values()].map((v) => v.caminho);
    memoria.vista = emVista === null ? null : vistas.get(emVista)?.caminho ?? null;
  }
  /** A pasta é vigiada enquanto o painel ou alguma aba de arquivo estiver aberto. */
  function vigiar(): void {
    const precisa = vivo && (painel.aberto() || vistas.size > 0);
    if (precisa === vigiando) return;
    vigiando = precisa;
    if (!precisa) { definirSemVigia(false); void api.arquivos.vigiar(g.projetoId, false).catch(() => {}); return; }
    api.arquivos.vigiar(g.projetoId, true).then((r) => { if (vivo && vigiando) definirSemVigia(!r.ok || !r.dados); }, () => {});
  }
  function definirSemVigia(sem: boolean): void {
    if (sem === semVigia) return;
    semVigia = sem;
    painel.definirSemVigia(sem);
    for (const v of vistas.values()) v.definirSemVigia(sem);
  }
  function pintarRodape(): void {
    const t = emVista === null ? null : vistas.get(emVista)?.rodape() ?? null;
    rodape.textContent = t ?? '';
    rodape.hidden = t === null;
  }
  function sincronizar(): void {
    for (const [id, v] of vistas) v.definirAVista(id === emVista);
    painel.marcarAtual(emVista === null ? null : vistas.get(emVista)?.caminho ?? null);
    pintarRodape();
    lembrar();
  }

  function criarVista(caminho: string): string {
    const id = `arq${++contador}`;
    const v = montarVistaArquivo(g.projetoId, id, caminho, () => { if (id === emVista) pintarRodape(); });
    if (semVigia) v.definirSemVigia(true);
    vistas.set(id, v);
    g.colocar(v.el);
    return id;
  }
  function abrirArquivo(caminho: string, teclado: boolean): void {
    let id = idDe(caminho);
    if (id === null) {
      id = criarVista(caminho);
      void vistas.get(id)!.carregar();
      vigiar();
    }
    g.mostrar(id, teclado); // a tela chama mostrar() abaixo e repinta a barra
  }

  function alternarPainel(abrir: boolean): void {
    if (abrir) painel.abrir(); else painel.fechar();
    btn.setAttribute('aria-pressed', String(abrir));
    if (comPainel && comPainel.has(g.projetoId) !== abrir) {
      if (abrir) comPainel.add(g.projetoId); else comPainel.delete(g.projetoId);
      salvarComPainel();
    }
    vigiar();
  }
  btn.addEventListener('click', (e) => {
    const abrir = !painel.aberto();
    alternarPainel(abrir);
    if (abrir && e.detail === 0) painel.focar(); // pelo teclado: o painel não fica do outro lado do terminal
  });

  /** O estado de cada aba de arquivo (lendo, editando, não salvo): a barra só se repinta quando algum muda. */
  const estadoDe = (caminho: string): NonNullable<AbaArquivo['estado']> => {
    const e = edicaoDe(g.projetoId, caminho);
    return !e?.editando ? 'lendo' : naoSalvo(e) ? 'nao-salvo' : 'editando';
  };
  let estados = '';
  const pararEdicoes = aoMudarEdicoes(() => {
    const agora = [...vistas.values()].map((v) => estadoDe(v.caminho)).join();
    if (agora === estados || !vivo) return;
    estados = agora;
    g.aoMudarAbas();
  });

  const pararMudancas = api.arquivos.aoMudar((m) => {
    if (m.projetoId !== g.projetoId) return;
    if (m.vigia !== undefined) definirSemVigia(!m.vigia);
    painel.aoMudar(m);
    for (const [id, v] of vistas) {
      // o próprio arquivo, ou uma pasta dele (renomeada ou apagada: a aba diz que ele não existe mais)
      const toca = (c: string): boolean => c === v.caminho || v.caminho.startsWith(`${c}/`);
      if (m.caminhos !== null && !m.git && !m.caminhos.some(toca)) continue;
      if (id === emVista) void v.carregar(); else velhas.add(id);
    }
  });

  // As abas da última vez que a tela esteve aberta (sem ler ainda: cada uma lê ao aparecer).
  for (const c of memoria.caminhos) {
    const id = criarVista(c);
    velhas.add(id);
    if (c === memoria.vista) emVista = id;
  }
  if (emVista !== null) { velhas.delete(emVista); void vistas.get(emVista)!.carregar(); }
  vigiar();
  const aplicarPainel = (): void => { if (vivo && comPainel?.has(g.projetoId)) alternarPainel(true); };
  const pronto = comPainel ? Promise.resolve(aplicarPainel()) : lerComPainel().then(aplicarPainel);
  sincronizar();

  return {
    botao: btn,
    painel: painel.el,
    rodape,
    pronto,
    vista: () => emVista,
    abas: () => [...vistas].map(([id, v]) => ({ id, nome: v.caminho.split('/').at(-1)!, caminho: v.caminho, estado: estadoDe(v.caminho) })),
    ehArquivo: (id) => vistas.has(id),
    mostrar(id) {
      if (!vistas.has(id)) return;
      emVista = id;
      if (velhas.delete(id)) void vistas.get(id)!.carregar();
      sincronizar();
    },
    esconder() {
      if (emVista === null) return;
      emVista = null;
      sincronizar();
    },
    async podeFechar(id) {
      const v = vistas.get(id);
      const e = v ? edicaoDe(g.projetoId, v.caminho) : undefined;
      if (!e) return true;
      v?.cancelarSalvar(); // quem salva agora é a pergunta (ou, com "Salvar sozinho", o salvar dela)
      if (!(await podeFechar(e))) return false;
      esquecerEdicao(e);
      return true;
    },
    fechar(id) {
      const v = vistas.get(id);
      if (!v) return;
      vistas.delete(id);
      velhas.delete(id);
      v.destruir();
      v.el.remove();
      // a última aba do arquivo: o main esquece que ele foi lido, e a codificação escolhida e o desfazer vão junto
      if (idDe(v.caminho) === null) {
        esquecerEscolha(g.projetoId, v.caminho);
        esquecerHistorico(g.projetoId, v.caminho);
        void api.arquivos.esquecer(g.projetoId, v.caminho).catch(() => {});
      }
      if (emVista === id) emVista = null;
      sincronizar();
      vigiar();
    },
    focar() { if (emVista !== null) vistas.get(emVista)?.focar(); },
    contem: (e) => (emVista !== null && e !== null && (vistas.get(emVista)?.el.contains(e) ?? false)),
    temMudancas: () => (emVista !== null && (vistas.get(emVista)?.temMudancas() ?? false)),
    irParaMudanca(passo, repetida = false) { if (emVista !== null) vistas.get(emVista)?.irParaMudanca(passo, repetida); },
    painelAberto: () => painel.aberto(),
    painelContem: (e) => e !== null && painel.el.contains(e),
    focarPainel: () => { painel.focar(); },
    destruir() {
      if (!vivo) return;
      lembrar();
      vivo = false;
      pararMudancas();
      pararEdicoes();
      painel.destruir();
      for (const v of vistas.values()) v.destruir();
      if (vigiando) { vigiando = false; void api.arquivos.vigiar(g.projetoId, false).catch(() => {}); }
    },
  };
}
