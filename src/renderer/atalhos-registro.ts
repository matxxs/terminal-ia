// Despachante único dos atalhos da janela. Cada tela registra o que fazer por id de ação e recebe a função que desfaz o
// registro; a tecla de cada ação vem do mapa em vigor (configurável) e só aqui ela vira ação.
//
// A janela ouve na fase de captura, antes do xterm e dos campos. O xterm também pergunta a `filtroXterm`, pelo
// attachCustomKeyEventHandler: o mesmo evento visto pelos dois é decidido uma vez só.
import { MAPA_PADRAO, acaoDe, cedeParaInterface, donaDaCombinacao, lerTecla } from '../shared/atalhos.ts';
import type { IdAcao, LocalDoFoco, MapaAtalhos } from '../shared/atalhos.ts';
import { SELETOR_FOCAVEL } from './a11y.ts';
import { modalAberto } from './componentes/modal.ts';

export interface RegistroAtalhos {
  /**
   * `aoAcionar` roda uma vez por tecla apertada; segurada, só repete a ação marcada com `repete` (e recebe a tecla: `repeat`
   * diz se é a repetição de quem segura ou um aperto novo). Com `quando` devolvendo
   * false, é como se não houvesse registro: a tecla segue o caminho normal. Se duas telas registram a mesma ação, vale a
   * última. Devolve a função que desfaz o registro. Um erro em qualquer das duas vai para o console, e o teclado continua.
   */
  registrar(id: IdAcao, aoAcionar: (tecla: KeyboardEvent) => void, quando?: () => boolean): () => void;
  mapa(): MapaAtalhos;
  /** Troca o mapa em vigor; vale já na próxima tecla. */
  definir(mapa: MapaAtalhos): void;
  /** Avisa a cada troca do mapa (dicas de teclas na interface). Devolve a função que cancela. */
  aoMudar(cb: () => void): () => void;
  /** Nenhuma tecla vira atalho até a função devolvida ser chamada. */
  suspender(): () => void;
  /** Para quem usou a tecla por conta própria: a repetição, o keypress e o keyup dela não chegam a mais ninguém. */
  prender(e: KeyboardEvent): void;
  /** Para o attachCustomKeyEventHandler do xterm: false quando a tecla é do app e não pode chegar ao terminal. */
  filtroXterm(e: KeyboardEvent): boolean;
  instalar(janela: EventTarget): void;
}

interface Opcoes { localDoFoco: (alvo: EventTarget | null) => LocalDoFoco; bloqueado?: () => boolean }

export function criarRegistro({ localDoFoco, bloqueado = () => false }: Opcoes): RegistroAtalhos {
  interface Registro { id: IdAcao; aoAcionar: (tecla: KeyboardEvent) => void; quando: () => boolean }
  const registros = new Map<IdAcao, Registro[]>();
  const ouvintes = new Set<() => void>();
  const suspensoes = new Set<symbol>();
  const decididos = new WeakMap<Event, boolean>();
  // Teclas físicas que viraram atalho e ainda não foram soltas. Até soltar, tudo que vier delas é do app: a repetição
  // automática, mesmo que o Ctrl já tenha sido solto ou que a ação tenha aberto um modal, o keypress e o keyup.
  const presas = new Map<string, IdAcao | null>(); // null: presa por `prender`, sem ação
  let mapa: MapaAtalhos = MAPA_PADRAO;

  const fisica = (e: KeyboardEvent): string => e.code || e.key.toUpperCase();
  const consumir = (e: KeyboardEvent): void => { e.preventDefault(); e.stopPropagation(); };

  const acionada = (e: KeyboardEvent): Registro | null => {
    if (suspensoes.size > 0 || bloqueado()) return null;
    const lida = lerTecla(e);
    if (lida.tipo !== 'combinacao') return null;
    const id = donaDaCombinacao(mapa, lida.combinacao);
    if (!id || cedeParaInterface(lida.combinacao, localDoFoco(e.target))) return null;
    return registros.get(id)?.findLast((r) => { try { return r.quando(); } catch (erro) { reportError(erro); return false; } }) ?? null;
  };

  /** true: a tecla é do app. */
  const tratar = (e: KeyboardEvent): boolean => {
    const anterior = decididos.get(e);
    if (anterior !== undefined) return anterior;
    const tecla = fisica(e);
    let registro: Registro | null = null;
    let doApp: boolean;
    if (e.type === 'keyup') doApp = presas.delete(tecla);
    else if (e.type !== 'keydown' || (e.repeat && presas.has(tecla))) {
      doApp = presas.has(tecla);
      const segurada = presas.get(tecla);
      if (e.type === 'keydown' && segurada && acaoDe(segurada).repete) registro = acionada(e);
      if (registro?.id !== segurada) registro = null; // outro modificador no meio: só uma tecla apertada de novo aciona outra ação
    } else {
      registro = acionada(e);
      doApp = registro !== null;
      if (registro) presas.set(tecla, registro.id); else presas.delete(tecla);
      if (e.repeat) registro = null; // já vinha apertada de antes
    }
    decididos.set(e, doApp);
    if (doApp) consumir(e);
    if (registro) try { registro.aoAcionar(e); } catch (erro) { reportError(erro); }
    return doApp;
  };

  return {
    registrar(id, aoAcionar, quando = () => true) {
      const registro: Registro = { id, aoAcionar, quando };
      registros.set(id, [...(registros.get(id) ?? []), registro]);
      return () => { registros.set(id, (registros.get(id) ?? []).filter((r) => r !== registro)); };
    },
    mapa: () => mapa,
    definir(novo) {
      mapa = novo;
      for (const cb of [...ouvintes]) try { cb(); } catch (e) { reportError(e); } // um que falha não impede os outros
    },
    aoMudar(cb) { ouvintes.add(cb); return () => { ouvintes.delete(cb); }; },
    suspender() {
      const s = Symbol('suspensão');
      suspensoes.add(s);
      return () => { suspensoes.delete(s); };
    },
    prender(e) { presas.set(fisica(e), null); consumir(e); },
    filtroXterm: (e) => !tratar(e),
    instalar(janela) {
      const aoTeclar = (e: Event): void => { tratar(e as KeyboardEvent); };
      const aoSair = (): void => { presas.clear(); }; // o keyup vai para a outra janela
      for (const t of ['keydown', 'keypress', 'keyup']) janela.addEventListener(t, aoTeclar, true);
      janela.addEventListener('blur', aoSair);
    },
  };
}

function localNaPagina(alvo: EventTarget | null): LocalDoFoco {
  if (!(alvo instanceof HTMLElement)) return 'livre';
  if (alvo.closest('.xterm')) return 'terminal';
  if (alvo.matches('[type="checkbox"], [type="radio"]')) return 'controle';
  if (alvo.closest('.ed') && alvo.matches('input, textarea')) return 'editor'; // o editor de arquivo: o texto e a busca (Ctrl+S, Ctrl+F…)
  if (alvo.matches('input, select, textarea') || alvo.isContentEditable) return 'texto';
  return alvo.matches(SELETOR_FOCAVEL) ? 'controle' : 'livre';
}

/** O despachante do app. O app.ts instala na janela e carrega o mapa gravado. */
export const atalhos = criarRegistro({ localDoFoco: localNaPagina, bloqueado: modalAberto });
