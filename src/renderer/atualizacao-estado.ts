// A situação da atualização automática na página: o aviso de baixando/pronta e a seção Sobre leem daqui. Segue os eventos
// do main com a mesma função dele (aplicarEvento), a partir do estado pedido uma vez ao abrir.
import type { Api } from '../shared/api.ts';
import { aplicarEvento, ERRO_PROCURAR, type EstadoAtualizacao, type EventoAtualizacao, type SituacaoAtualizacao } from '../shared/atualizacao.ts';

export type FonteAtualizacao = Pick<Api['atualizacao'], 'estado' | 'procurar' | 'aoEvento'>;
type Ouvinte = (antes: SituacaoAtualizacao | null, agora: SituacaoAtualizacao) => void;

export interface LojaAtualizacao {
  /** Uma vez a cada carga da página. Sem resposta do main, fica sem estado (Sobre mostra só o que der). */
  iniciar(): Promise<void>;
  estado(): EstadoAtualizacao | null;
  /** O botão "Procurar atualização" está esperando a resposta. */
  procurando(): boolean;
  procurar(): Promise<void>;
  /** antes null: o estado acabou de chegar. Devolve como parar de ouvir. */
  aoMudar(cb: Ouvinte): () => void;
}

export function criarLojaAtualizacao(fonte: () => FonteAtualizacao): LojaAtualizacao {
  let estado: EstadoAtualizacao | null = null;
  let procurando = false;
  const ouvintes = new Set<Ouvinte>();

  const mudar = (situacao: SituacaoAtualizacao): void => {
    if (!estado) return;
    const antes = estado.situacao;
    estado = { ...estado, situacao };
    for (const cb of [...ouvintes]) cb(antes, situacao);
  };

  return {
    async iniciar() {
      // Assina antes de pedir: o evento que chega antes da resposta já está nela, e o que chega depois vale.
      fonte().aoEvento((e: EventoAtualizacao) => { if (estado) mudar(aplicarEvento(estado.situacao, e)); });
      let r;
      try { r = await fonte().estado(); } catch { return; }
      if (!r.ok) return;
      estado = r.dados;
      for (const cb of [...ouvintes]) cb(null, r.dados.situacao);
    },
    estado: () => estado,
    procurando: () => procurando,
    async procurar() {
      if (procurando || estado?.modo !== 'instalado') return;
      procurando = true;
      mudar(estado.situacao); // quem mostra o botão o desliga já
      let r;
      try { r = await fonte().procurar(); } catch { r = { ok: false as const, erro: ERRO_PROCURAR }; }
      procurando = false;
      mudar(r.ok ? r.dados : { fase: 'erro', erro: r.erro });
    },
    aoMudar(cb) {
      ouvintes.add(cb);
      return () => { ouvintes.delete(cb); };
    },
  };
}

export const atualizacao = criarLojaAtualizacao(() => window.api.atualizacao);
