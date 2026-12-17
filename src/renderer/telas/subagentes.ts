// Painéis dos subagentes na tela de terminais: abrem sozinhos ao lado do Claude que os começou, na aba dele, e fecham
// sozinhos no fim. As regras estão em subagentes-logica.ts; aqui elas viram colunas e painéis.
import type { Api } from '../../shared/api.ts';
import type { EstadoSubagentes, SubagenteAtivo } from '../../shared/eventos.ts';
import { avisar } from '../componentes/avisos.ts';
import { montarColuna, type ColunaSubagentes } from '../componentes/coluna-subagentes.ts';
import type { CorpoTerminal } from '../componentes/corpo-terminal.ts';
import { montarPainelSubagente, type PainelSubagente } from '../componentes/painel-subagente.ts';
import {
  agruparPorTerminal, anuncioSubagentesIniciados, criarReceptor, destinoF6, focoAposFecharSubagente, textoIndisponivel, tituloSubagente,
} from './subagentes-logica.ts';

export interface SubagentesDaTela {
  /** Peça junto com a lista de terminais; null se o main não respondeu. */
  lerEstado(): Promise<EstadoSubagentes | null>;
  /** Uma vez, com os terminais já na tela: abre os painéis do que está em andamento. */
  repor(estado: EstadoSubagentes | null): void;
  /** Nomes dos terminais, que entram no nome falado dos painéis. */
  definirTitulos(abas: { id: string; titulo: string }[]): void;
  /** Um Claude acabou de ser criado: ele abriu com painéis? */
  aposCriar(terminalId: string): void;
  /** Por que este Claude não tem painéis; '' se tem, ou se não é um Claude aberto sem eles. */
  aviso(terminalId: string | null): string;
  /** O painel com o foco no texto; o X dele e o "+N subagentes" não contam. */
  painelComFoco(): PainelSubagente | undefined;
  paineisAVista(corpo: CorpoTerminal): PainelSubagente[];
  /** "Sair do terminal" (F6) com esse terminal à vista. Se o destino é um painel, leva o foco a ele. */
  aoF6(corpo: CorpoTerminal, voltando: boolean): 'terminal' | 'aba' | 'painel' | 'faixa';
  /** A aba vai fechar: os painéis dela também. */
  fecharTerminal(terminalId: string): void;
  destruir(): void;
}

// Até fechar o app, também com a tela de terminais fechada.
/** Painéis que o usuário fechou com o subagente trabalhando, com o início da execução escondida. */
const dispensados = new Map<string, number>();
/** Claudes que abriram sem painéis, e o motivo. */
const semPaineis = new Map<string, string | null>();

const ESPERA_FALA_MS = 150;

/**
 * `corpo`: o terminal, se ele está nesta tela. `guardada`: a tela está guardada (telas/lados.ts), e nada do que começa nela é
 * falado. Assina os eventos na hora; nada aparece antes de `repor`.
 */
export function montarSubagentes(
  api: Api, corpo: (terminalId: string) => CorpoTerminal | undefined, guardada: () => boolean = () => false,
): SubagentesDaTela {
  interface Sub { id: string; terminalId: string; iniciadoEm: number; agentType: string; painel: PainelSubagente }
  const subs = new Map<string, Sub>();
  const colunas = new Map<string, ColunaSubagentes>();
  const titulos = new Map<string, string>();

  const focarTerminal = (terminalId: string): void => { corpo(terminalId)?.focar(); };
  const pintarTitulo = (s: Sub): void => { s.painel.definirTitulo(tituloSubagente(s.agentType, titulos.get(s.terminalId) ?? '')); };

  const pintarColuna = (terminalId: string): void => {
    const grupo = agruparPorTerminal(subs.values()).get(terminalId);
    let coluna = colunas.get(terminalId);
    if (!grupo) {
      coluna?.destruir();
      colunas.delete(terminalId);
      corpo(terminalId)?.definirPaineis(false);
      return;
    }
    const t = corpo(terminalId);
    if (!coluna && t) {
      colunas.set(terminalId, coluna = montarColuna(t.linha, () => { focarTerminal(terminalId); }));
      t.definirPaineis(true);
    }
    coluna?.pintar(grupo.map((s) => s.painel));
  };

  // Só falado, e só da aba à vista: quem vê já tem o painel, e um aviso no canto taparia o texto dele. O que começa com a tela
  // guardada não é falado nem ao ela voltar: quem volta acha o painel aberto, como os que já estavam.
  const aFalar = new Map<string, SubagenteAtivo>();
  let timerFala: ReturnType<typeof setTimeout> | undefined;
  const falar = (): void => {
    const novos = guardada() ? [] : [...aFalar].filter(([id, a]) => subs.has(id) && corpo(a.terminalId)?.el.closest('[inert]') === null).map(([, a]) => a.agentType);
    aFalar.clear();
    const fala = anuncioSubagentesIniciados(novos);
    if (fala) avisar(fala, 'fala');
  };

  const receptor = criarReceptor({
    temTerminal: (id) => corpo(id)?.reg().tipo === 'claude',
    abrir(id, a, aoVivo) {
      const s: Sub = {
        id, terminalId: a.terminalId, iniciadoEm: a.iniciadoEm, agentType: a.agentType,
        painel: montarPainelSubagente(id, () => {
          receptor.dispensar(id);
          api.subagentes.dispensar(a.terminalId, a.agentId).catch(() => {}); // sem resposta, o main só continua lendo à toa
        }),
      };
      subs.set(id, s);
      pintarTitulo(s);
      pintarColuna(a.terminalId);
      if (!aoVivo || guardada()) return;
      if (aFalar.size === 0) timerFala = setTimeout(falar, ESPERA_FALA_MS);
      aFalar.set(id, a);
    },
    escrever: (id, texto) => { subs.get(id)?.painel.receber(texto); },
    fechar(id) {
      const s = subs.get(id);
      if (!s) return;
      const destino = focoAposFecharSubagente(s.painel.el.contains(document.activeElement));
      subs.delete(id);
      s.painel.destruir();
      pintarColuna(s.terminalId);
      if (destino === 'pai') focarTerminal(s.terminalId);
    },
  }, dispensados);
  const pararEventos = api.aoEvento(receptor.evento);
  const pararDados = api.aoDadosSubagente(receptor.dados);

  const lerEstado = async (): Promise<EstadoSubagentes | null> => {
    try {
      const r = await api.subagentes.estado();
      return r.ok ? r.dados : null;
    } catch { return null; }
  };
  const paineisAVista = (t: CorpoTerminal): PainelSubagente[] => colunas.get(t.reg().id)?.aVista() ?? [];
  const aoLerEstado = (estado: EstadoSubagentes | null): void => { if (estado?.disponivel) semPaineis.clear(); };

  return {
    lerEstado,
    repor(estado) { aoLerEstado(estado); receptor.repor(estado); },
    definirTitulos(abas) {
      for (const a of abas) titulos.set(a.id, a.titulo);
      for (const s of subs.values()) pintarTitulo(s);
    },
    aposCriar(terminalId) {
      void lerEstado().then((estado) => {
        aoLerEstado(estado);
        if (estado && !estado.disponivel) semPaineis.set(terminalId, estado.motivo);
      });
    },
    aviso: (id) => (id !== null && semPaineis.has(id) ? textoIndisponivel(semPaineis.get(id)!) : ''),
    painelComFoco: () => [...subs.values()].find((s) => s.painel.focoNoTexto())?.painel,
    paineisAVista,
    aoF6(t, voltando) {
      const coluna = colunas.get(t.reg().id);
      const paineis = paineisAVista(t);
      const ativo = document.activeElement;
      const noPainel = paineis.find((p) => p.el.contains(ativo));
      const comFaixa = t.temFaixa();
      const atual = noPainel?.id ?? (coluna?.focoNoMais() ? 'mais' : t.focoNaFaixa() ? 'faixa' : t.el.contains(ativo) ? 'terminal' : 'aba');
      const destino = destinoF6(paineis.map((p) => p.id), atual, voltando, comFaixa);
      if (destino === 'terminal' || destino === 'aba') return destino;
      if (destino === 'faixa') { t.focarFaixa(); return 'faixa'; }
      paineis.find((p) => p.id === destino)!.focar();
      return 'painel';
    },
    fecharTerminal(terminalId) {
      semPaineis.delete(terminalId);
      receptor.fecharTerminal(terminalId);
      titulos.delete(terminalId);
    },
    destruir() {
      pararEventos();
      pararDados();
      clearTimeout(timerFala); // o aviso é desta tela
      for (const s of subs.values()) s.painel.destruir();
      for (const c of colunas.values()) c.destruir();
      subs.clear();
      colunas.clear();
    },
  };
}
