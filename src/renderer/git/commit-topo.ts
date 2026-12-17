// O alto do painel Commit: o ramo (o botão do menu do ramo; numa junção parada, o que está sendo junto) e as contas com o servidor:
// Buscar, Puxar e Enviar. Puxar ou enviar na rede vira "Cancelar" no mesmo botão.
import type { EstadoGit, OperacaoDeRede } from '../../shared/git.ts';
import { el, icone } from '../componentes/dom.ts';
import { botao, rotular } from '../componentes/pecas.ts';
import { TEXTO_CANCELAR_REDE } from './commit-logica.ts';
import type { AcoesPainelCommit } from './painel-commit.ts';

export const ICONE_RAMO = 'M6 3v12M6 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9c0 5-6 5-12 8';
const ICONE_BUSCAR = 'M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5';
const ICONE_PUXAR = 'M12 4v14M6 12l6 6 6-6';
const ICONE_ENVIAR = 'M12 20V6M6 12l6-6 6 6';
export const ICONE_SETA = 'M6 9l6 6 6-6';

export interface TopoDoCommit {
  el: HTMLElement;
  botaoRamo: HTMLButtonElement;
  pintar(e: EstadoGit | null): void;
  /** Uma ação em andamento: os botões dela não fazem nada até acabar, menos o de cancelar. */
  ocupado(sim: boolean): void;
  /** Puxar ou enviar está na rede; null: não está mais. */
  rede(operacao: OperacaoDeRede | null): void;
}

export function montarTopo(a: Pick<AcoesPainelCommit, 'buscar' | 'puxar' | 'enviar' | 'cancelarRede'>): TopoDoCommit {
  let estado: EstadoGit | null = null;
  let emAndamento = false;
  let naRede: OperacaoDeRede | null = null;
  const topo = el('div', 'gc-topo');
  const botaoRamo = botao('gc-ramo', '', ICONE_RAMO);
  const nomeRamo = el('span', 'gc-ramo-nome');
  botaoRamo.append(nomeRamo, icone(ICONE_SETA));
  const juntando = el('p', 'gc-juntando');
  const contas = el('span', 'gc-contas');
  const btnBuscar = botao('btn-icone', '', ICONE_BUSCAR);
  rotular(btnBuscar, 'Buscar novidades');
  btnBuscar.setAttribute('aria-label', 'Buscar novidades no servidor');
  const btnPuxar = botao('gc-conta', '', ICONE_PUXAR);
  const nPuxar = el('span', '', '0');
  btnPuxar.append(nPuxar);
  btnPuxar.title = 'Puxar';
  const btnEnviar = botao('gc-conta', '', ICONE_ENVIAR);
  const nEnviar = el('span', '', '0');
  btnEnviar.append(nEnviar);
  btnEnviar.title = 'Enviar';
  contas.append(btnBuscar, btnPuxar, btnEnviar);
  topo.append(botaoRamo, juntando, contas);

  /** Puxar e Enviar com a conta de cada um; o que está na rede é "Cancelar", no mesmo botão (o foco continua nele). */
  function pintarContas(): void {
    const e = estado;
    const puxar = e?.servidor ? `Puxar ${e.puxar} ${e.puxar === 1 ? 'commit' : 'commits'}` : 'Puxar';
    const enviar = e?.servidor ? `Enviar ${e.enviar} ${e.enviar === 1 ? 'commit' : 'commits'}` : 'Publicar o ramo';
    const dica = e && !e.servidor ? 'Publicar o ramo no servidor' : 'Enviar';
    for (const [b, n, operacao, conta, nome, title] of [[btnPuxar, nPuxar, 'puxar', e?.puxar, puxar, 'Puxar'], [btnEnviar, nEnviar, 'enviar', e?.enviar, enviar, dica]] as const) {
      const cancela = naRede === operacao;
      b.classList.toggle('gc-cancelar', cancela);
      n.textContent = cancela ? 'Cancelar' : String(conta ?? 0);
      b.setAttribute('aria-label', cancela ? TEXTO_CANCELAR_REDE[operacao] : nome);
      b.title = cancela ? TEXTO_CANCELAR_REDE[operacao] : title;
      b.setAttribute('aria-disabled', String(emAndamento && !cancela));
    }
  }
  function pintar(e: EstadoGit | null): void {
    estado = e;
    const j = e?.juncao ?? null;
    contas.hidden = e === null || j !== null;
    botaoRamo.hidden = e === null;
    juntando.hidden = j === null;
    if (!e) return;
    nomeRamo.textContent = e.ramo ?? 'fora de um ramo';
    botaoRamo.setAttribute('aria-label', `Ramo ${e.ramo ?? 'nenhum (fora de um ramo)'}: menu do ramo`);
    botaoRamo.title = 'Trocar, criar e juntar ramos';
    if (j) {
      juntando.replaceChildren(icone(ICONE_RAMO), el('span', 'gc-ramo-nome', e.ramo ?? 'HEAD'), el('span', 'gc-juntando-de', `juntando ${j.chega}`));
      botaoRamo.hidden = true;
      return;
    }
    pintarContas();
    btnPuxar.hidden = !e.servidor;
    btnBuscar.hidden = !e.temRemoto;
    btnEnviar.hidden = !e.temRemoto;
  }

  btnBuscar.addEventListener('click', () => { a.buscar(); });
  // O botão muda de "Puxar" para "Cancelar" e volta: o segundo clique de um clique duplo e o Enter segurado não fazem a outra coisa.
  for (const [b, operacao, fazer] of [[btnPuxar, 'puxar', a.puxar], [btnEnviar, 'enviar', a.enviar]] as const) {
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.repeat) e.preventDefault(); });
    b.addEventListener('click', (e) => {
      if (e.detail >= 2) return;
      if (naRede === operacao) a.cancelarRede(); else fazer();
    });
  }

  return {
    el: topo,
    botaoRamo,
    pintar,
    ocupado(sim) {
      emAndamento = sim;
      btnBuscar.setAttribute('aria-disabled', String(sim));
      pintarContas();
    },
    rede(operacao) { naRede = operacao; pintarContas(); },
  };
}
