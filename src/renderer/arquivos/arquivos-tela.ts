// O painel Arquivos, o painel Commit e as abas de leitura de uma tela de terminais (telas/terminais.ts): os botões da
// barra, os painéis (um ou outro, no mesmo lugar), as abas de arquivo e a vigia da pasta. O que fica aberto vale até fechar
// o app (nada disto é salvo, nem vira registro de terminal); só o painel aberto de cada projeto é lembrado entre
// aberturas, nas chaves `arquivos.painel` e `commit.painel`. O git do painel Commit fica em ../git/git-tela.ts.
import type { TerminalReg } from '../../main/db.ts';
import type { MudancaArquivos } from '../../shared/arquivos.ts';
import type { EstadoRepo } from '../../shared/git.ts';
import { avisar } from '../componentes/avisos.ts';
import type { AbaArquivo } from '../componentes/barra-abas.ts';
import { botao, rotular } from '../componentes/pecas.ts';
import { montarGit } from '../git/git-tela.ts';
import { aoMudarEdicoes, edicaoDe, esquecerEdicao, esquecerEdicoesDoProjeto, esquecerEscolha, naoSalvo, podeFechar } from './edicoes.ts';
import { esquecerHistorico, esquecerHistoricosDoProjeto } from './historico.ts';
import { montarPainel } from './painel.ts';
import { comoAbrir, estadoDaAba, type EstadoAba } from './previa-logica.ts';
import { montarVistaArquivo, type VistaArquivo } from './vista-arquivo.ts';

export const CHAVE_PAINEL = 'arquivos.painel';
export const CHAVE_COMMIT = 'commit.painel';
/** O botão: um painel entrando pela direita. */
const ICONE_PAINEL = 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM15 4v16';

interface Memoria { caminhos: string[]; vista: string | null; pastas: Set<string>; previa: string | null }
/**
 * Por projeto, até fechar o app: as abas de arquivo abertas, a que estava à vista, as pastas abertas na árvore e o arquivo da
 * pré-visualização (as outras abas são fixas).
 */
const memorias = new Map<number, Memoria>();
type QualPainel = 'arquivos' | 'commit';
const CHAVES: Readonly<Record<QualPainel, string>> = { arquivos: CHAVE_PAINEL, commit: CHAVE_COMMIT };
const FALHA_SALVAR: Readonly<Record<QualPainel, string>> = {
  arquivos: 'Não foi possível salvar se o painel Arquivos fica aberto ou fechado. Vale só até fechar o app.',
  commit: 'Não foi possível salvar se o painel Commit fica aberto ou fechado. Vale só até fechar o app.',
};
/** Projetos com cada painel aberto (config); null: ainda não lido. */
let comPainel: Record<QualPainel, Set<number>> | null = null;
let lendo: Promise<void> | null = null;
let contador = 0;

const ids = (v: unknown): Set<number> => new Set(Array.isArray(v) ? v.filter((x): x is number => Number.isSafeInteger(x)) : []);
function lerComPainel(): Promise<void> {
  const ler = (chave: string): Promise<Set<number>> => window.api.config.obter<unknown>(chave, []).then(ids, () => new Set<number>());
  lendo ??= Promise.all([ler(CHAVE_PAINEL), ler(CHAVE_COMMIT)]).then(([arquivos, commit]) => { comPainel = { arquivos, commit }; });
  return lendo;
}
function salvarComPainel(qual: QualPainel): void {
  if (!comPainel) return;
  const falhou = (): void => { avisar(FALHA_SALVAR[qual], 'erro'); };
  window.api.config.salvar(CHAVES[qual], [...comPainel[qual]]).then((r) => { if (!r.ok) falhou(); }, falhou);
}

/** O projeto saiu do app: as abas de arquivo dele e o painel lembrado vão junto. */
export function esquecerArquivos(id: number): void {
  memorias.delete(id);
  esquecerEdicoesDoProjeto(id); // quem tira o projeto já perguntou (podeFecharProjeto)
  esquecerHistoricosDoProjeto(id);
  for (const qual of ['arquivos', 'commit'] as const) if (comPainel?.[qual].delete(id)) salvarComPainel(qual);
}

export interface GanchosArquivos {
  projetoId: number;
  prefixo: string;
  /** Põe a aba de leitura na área dos terminais. */
  colocar(el: HTMLElement): void;
  /** Mostra uma aba (de arquivo ou de terminal) como a barra faz: a tela chama mostrar() daqui e repinta a barra. */
  mostrar(id: string, levarFoco: boolean): void;
  /** Uma aba de arquivo foi fixada, passou a editar, ficou não salva ou foi salva: a barra se repinta. */
  aoMudarAbas(): void;
  /** Um terminal aberto pelo painel Commit ("Corrigir com agente"): a tela o põe numa aba e o mostra. */
  abrirTerminal(reg: TerminalReg): void;
  /** A pasta é (true) ou não é um repositório do git: no rodapé, o ramo vira o botão do menu do ramo. */
  aoMudarRepositorio(repositorio: boolean): void;
}

export interface ArquivosDaTela {
  botao: HTMLButtonElement;
  painel: HTMLElement;
  /** O botão Commit, logo depois do Arquivos (só numa pasta com git), e o painel dele. */
  botaoCommit: HTMLButtonElement;
  painelCommit: HTMLElement;
  /** O ramo no rodapé, que abre o menu do ramo (só numa pasta com git), e esse menu, que vai fora do rodapé. */
  ramo: HTMLElement;
  menuRamo: HTMLElement;
  /** O texto do rodapé do app com a aba de arquivo à vista. */
  rodape: HTMLElement;
  /** O painel lembrado já está aberto (a tela espera por isso antes de medir os terminais). */
  pronto: Promise<void>;
  vista(): string | null;
  abas(): AbaArquivo[];
  ehArquivo(id: string): boolean;
  /** Clique duplo na aba: a pré-visualização vira aba fixa, que edita. */
  fixar(id: string): void;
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
  /** Um dos painéis (Arquivos ou Commit) está aberto; contém o elemento; foco nele. */
  painelAberto(): boolean;
  painelContem(e: Element | null): boolean;
  focarPainel(): void;
  /**
   * A tela do projeto foi guardada (telas/lados.ts): a vigia da pasta e o git param, e a aba de arquivo à vista se esconde,
   * como ao trocar de aba ("Salvar sozinho" salva). Ao voltar, tudo se atualiza na hora.
   */
  pausar(v: boolean): void;
  destruir(): void;
}

/** O que muda o desenho das abas de um arquivo com conflito: os dois ramos e quais arquivos estão em conflito. */
function chaveConflito(e: EstadoRepo | null): string {
  if (!e?.repositorio || !e.juncao) return '';
  return [e.ramo ?? '', e.juncao.chega, ...e.juncao.conflitos.map((c) => c.caminho)].join('\n');
}

export function montarArquivos(g: GanchosArquivos): ArquivosDaTela {
  const api = window.api;
  const memoria: Memoria = memorias.get(g.projetoId) ?? { caminhos: [], vista: null, pastas: new Set(), previa: null };
  memorias.set(g.projetoId, memoria);
  const vistas = new Map<string, VistaArquivo>();
  const velhas = new Set<string>(); // mudaram no disco fora da vista: relidas ao aparecer
  let emVista: string | null = null;
  let vigiando = false;
  let semVigia = false; // a vigia da pasta não funciona: o painel e as abas dizem que não se atualizam sozinhos
  let vivo = true;
  let pausada = false; // a tela do projeto está guardada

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
    aoAbrirArquivo: (caminho, fixa, focar) => { abrirArquivo(caminho, fixa, focar); },
    aoFechar: (teclado) => { if (painel.aberto()) abrirPainel(null); if (teclado) btn.focus(); },
  });
  const git = montarGit({
    projetoId: g.projetoId,
    prefixo: g.prefixo,
    abrirArquivo: (caminho, fixa, focar) => { abrirArquivo(caminho, fixa, focar); },
    alternarPainel: (abrir, teclado) => {
      if (abrir) abrirPainel('commit');
      else if (git.painel.aberto()) abrirPainel(null);
      if (!abrir && teclado) git.botao.focus();
    },
    abrirTerminal: (reg) => { g.abrirTerminal(reg); },
    aoMudar: (e, antes) => {
      g.aoMudarRepositorio(e?.repositorio === true);
      if (e && !e.repositorio && git.painel.aberto()) abrirPainel(null); // a pasta deixou de ser (ou não era) do git
      if (chaveConflito(e) !== chaveConflito(antes)) recarregarVistas();
    },
  });

  const idDe = (caminho: string): string | null => [...vistas].find(([, v]) => v.caminho === caminho)?.[0] ?? null;
  /** A aba da pré-visualização (uma só por vez); null: todas são fixas. */
  const idDaPrevia = (): string | null => [...vistas].find(([, v]) => !v.fixa())?.[0] ?? null;
  function lembrar(): void {
    memoria.caminhos = [...vistas.values()].map((v) => v.caminho);
    memoria.vista = emVista === null ? null : vistas.get(emVista)?.caminho ?? null;
    const previa = idDaPrevia();
    memoria.previa = previa === null ? null : vistas.get(previa)!.caminho;
  }
  /** A pasta é vigiada enquanto um dos painéis ou alguma aba de arquivo estiver aberto, com a tela do projeto à vista. */
  function vigiar(): void {
    const precisa = vivo && !pausada && (painel.aberto() || git.painel.aberto() || vistas.size > 0);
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
    const caminho = emVista === null ? null : vistas.get(emVista)?.caminho ?? null;
    painel.marcarAtual(caminho);
    git.painel.marcarAtual(caminho);
    pintarRodape();
    lembrar();
  }
  /** O git mudou o que as abas mostram (uma junção parou ou acabou): a aba à vista relê, as outras ao aparecer. */
  function recarregarVistas(): void {
    for (const [id, v] of vistas) if (id === emVista) void v.carregar(); else velhas.add(id);
  }

  /** `id`: o da pré-visualização que troca de arquivo (a aba fica no mesmo lugar da barra). Com edição guardada, fixa. */
  function criarVista(caminho: string, fixa: boolean, id = `arq${++contador}`): string {
    const v = montarVistaArquivo(g.projetoId, id, caminho, fixa || edicaoDe(g.projetoId, caminho) !== undefined, {
      aoMudarRodape: () => { if (id === emVista) pintarRodape(); },
      aoMudarEstado: () => { lembrar(); repintarAbas(); },
      conflito: () => git.nomesDoConflito(caminho),
    });
    if (semVigia) v.definirSemVigia(true);
    vistas.set(id, v);
    g.colocar(v.el);
    return id;
  }
  /** A última aba do arquivo fechou: o main esquece que ele foi lido, e a codificação escolhida e o desfazer vão junto. */
  function esquecerArquivo(caminho: string): void {
    if (idDe(caminho) !== null) return;
    esquecerEscolha(g.projetoId, caminho);
    esquecerHistorico(g.projetoId, caminho);
    void api.arquivos.esquecer(g.projetoId, caminho).catch(() => {});
  }
  /** Um clique em outro arquivo: a pré-visualização mostra ele no lugar do que mostrava. */
  function trocarPrevia(id: string, caminho: string): void {
    const velha = vistas.get(id)!;
    velha.destruir();
    velha.el.remove(); // antes de a nova pôr o mesmo id no corpo dela
    velhas.delete(id);
    criarVista(caminho, false, id); // no lugar da velha no Map: a aba não muda de posição na barra
    esquecerArquivo(velha.caminho);
    void vistas.get(id)!.carregar();
  }
  /**
   * Abre `caminho` como no VS Code (previa-logica.ts): um clique (`fixa` false) na pré-visualização, que troca de arquivo;
   * clique duplo ou Enter na aba fixa, que edita. `focar`: o foco vai para o texto (o editor, quando abre).
   */
  function abrirArquivo(caminho: string, fixa: boolean, focar: boolean): void {
    const abas = [...vistas].map(([id, v]) => ({ id, caminho: v.caminho, fixa: v.fixa() }));
    const como = comoAbrir(abas, idDaPrevia(), caminho, fixa);
    let id: string;
    if (como.tipo === 'nova') {
      id = criarVista(caminho, como.fixa);
      void vistas.get(id)!.carregar();
      vigiar();
    } else if (como.tipo === 'trocar') {
      id = como.id;
      trocarPrevia(id, caminho);
    } else id = como.id;
    g.mostrar(id, focar); // a tela chama mostrar() abaixo e repinta a barra
    if (como.tipo === 'fixar') vistas.get(id)!.fixar(focar); // à vista: o editor abre onde a pré-visualização estava
  }

  /** Um painel por vez, no mesmo lugar: abrir um fecha o outro; null fecha os dois. O que fica aberto é lembrado. */
  function abrirPainel(qual: QualPainel | null): void {
    const commitAntes = git.painel.aberto();
    if (qual === 'arquivos') painel.abrir(); else painel.fechar();
    if (qual === 'commit') git.painel.abrir(); else git.painel.fechar();
    btn.setAttribute('aria-pressed', String(qual === 'arquivos'));
    git.botao.setAttribute('aria-pressed', String(qual === 'commit'));
    if (comPainel) {
      for (const q of ['arquivos', 'commit'] as const) {
        const aberto = qual === q;
        if (comPainel[q].has(g.projetoId) === aberto) continue;
        if (aberto) comPainel[q].add(g.projetoId); else comPainel[q].delete(g.projetoId);
        salvarComPainel(q);
      }
    }
    vigiar();
    if (qual === 'commit' && !commitAntes) git.aoAbrir();
  }
  btn.addEventListener('click', (e) => {
    const abrir = !painel.aberto();
    abrirPainel(abrir ? 'arquivos' : null);
    if (abrir && e.detail === 0) painel.focar(); // pelo teclado: o painel não fica do outro lado do terminal
  });
  git.botao.addEventListener('click', (e) => {
    const abrir = !git.painel.aberto();
    abrirPainel(abrir ? 'commit' : null);
    if (abrir && e.detail === 0) git.painel.focar();
  });

  /** O estado de cada aba de arquivo (pré-visualização, só leitura, editando, não salvo): a barra só se repinta quando algum muda. */
  const estadoDe = (v: VistaArquivo): EstadoAba => {
    const e = edicaoDe(g.projetoId, v.caminho);
    return estadoDaAba({ fixa: v.fixa(), editando: e !== undefined, naoSalvo: e !== undefined && naoSalvo(e) });
  };
  let estados = '';
  function repintarAbas(): void {
    const agora = [...vistas].map(([id, v]) => `${id}:${estadoDe(v)}`).join();
    if (agora === estados || !vivo) return;
    estados = agora;
    g.aoMudarAbas();
  }
  const pararEdicoes = aoMudarEdicoes(repintarAbas);

  /** Os arquivos mudaram (`caminhos` null: qualquer um): a árvore, o git e as abas que os mostram. */
  function aplicarMudanca(m: MudancaArquivos): void {
    painel.aoMudar(m);
    git.reler(); // o número do botão Commit e as mudanças do painel
    for (const [id, v] of vistas) {
      // o próprio arquivo, ou uma pasta dele (renomeada ou apagada: a aba diz que ele não existe mais)
      const toca = (c: string): boolean => c === v.caminho || v.caminho.startsWith(`${c}/`);
      if (m.caminhos !== null && !m.git && !m.caminhos.some(toca)) continue;
      if (id === emVista) void v.carregar(); else velhas.add(id);
    }
  }
  const pararMudancas = api.arquivos.aoMudar((m) => {
    if (m.projetoId !== g.projetoId || pausada) return;
    if (m.vigia !== undefined) definirSemVigia(!m.vigia);
    aplicarMudanca(m);
  });

  // As abas da última vez que a tela esteve aberta (sem ler ainda: cada uma lê ao aparecer).
  for (const c of memoria.caminhos) {
    const id = criarVista(c, c !== memoria.previa);
    velhas.add(id);
    if (c === memoria.vista) emVista = id;
  }
  if (emVista !== null) { velhas.delete(emVista); void vistas.get(emVista)!.carregar(); }
  vigiar();
  const aplicarPainel = (): void => {
    if (!vivo || !comPainel) return;
    if (comPainel.commit.has(g.projetoId)) abrirPainel('commit');
    else if (comPainel.arquivos.has(g.projetoId)) abrirPainel('arquivos');
  };
  const pronto = comPainel ? Promise.resolve(aplicarPainel()) : lerComPainel().then(aplicarPainel);
  sincronizar();

  const painelAberto = (): 'arquivos' | 'commit' | null => (painel.aberto() ? 'arquivos' : git.painel.aberto() ? 'commit' : null);
  return {
    botao: btn,
    painel: painel.el,
    botaoCommit: git.botao,
    painelCommit: git.painel.el,
    ramo: git.rodape,
    menuRamo: git.menuRodape,
    rodape,
    pronto,
    vista: () => emVista,
    abas: () => [...vistas].map(([id, v]) => ({ id, nome: v.caminho.split('/').at(-1)!, caminho: v.caminho, estado: estadoDe(v) })),
    ehArquivo: (id) => vistas.has(id),
    fixar(id) { vistas.get(id)?.fixar(false); },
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
      const gravava = e.gravando !== null;
      v?.cancelarSalvar(); // quem salva agora é a pergunta (ou, com "Salvar sozinho", o salvar dela)
      if (!(await podeFechar(e))) {
        if (gravava) v?.agendarSalvar(); // voltou sem esperar o disco: o digitado depois daquela gravação ainda vai ser salvo
        return false;
      }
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
      esquecerArquivo(v.caminho);
      if (emVista === id) emVista = null;
      sincronizar();
      vigiar();
    },
    focar() { if (emVista !== null) vistas.get(emVista)?.focar(); },
    contem: (e) => (emVista !== null && e !== null && (vistas.get(emVista)?.el.contains(e) ?? false)),
    temMudancas: () => (emVista !== null && (vistas.get(emVista)?.temMudancas() ?? false)),
    irParaMudanca(passo, repetida = false) { if (emVista !== null) vistas.get(emVista)?.irParaMudanca(passo, repetida); },
    painelAberto: () => painelAberto() !== null,
    painelContem: (e) => e !== null && (painel.el.contains(e) || git.painel.el.contains(e)),
    focarPainel: () => { if (painelAberto() === 'commit') git.painel.focar(); else painel.focar(); },
    pausar(v) {
      if (v === pausada || !vivo) return;
      if (v) {
        pausada = true;
        git.pausar(true);
        if (emVista !== null) vistas.get(emVista)?.definirAVista(false);
        vigiar();
        return;
      }
      pausada = false;
      sincronizar();
      vigiar();
      // a vigia esteve desligada: o que mudou nesse tempo (o git ainda parado não relê aqui, e sim logo abaixo, uma vez)
      if (painel.aberto() || vistas.size > 0) aplicarMudanca({ projetoId: g.projetoId, caminhos: null, git: false });
      git.pausar(false); // relê o git na hora
    },
    destruir() {
      if (!vivo) return;
      lembrar();
      vivo = false;
      pararMudancas();
      pararEdicoes();
      painel.destruir();
      git.destruir();
      for (const v of vistas.values()) v.destruir();
      if (vigiando) { vigiando = false; void api.arquivos.vigiar(g.projetoId, false).catch(() => {}); }
    },
  };
}
