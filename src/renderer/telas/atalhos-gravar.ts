// As mudanças de atalho que a tela de Atalhos pede: uma fila só, porque cada uma parte do mapa que a anterior deixou, e o que é
// dito à pessoa sobre cada uma. As regras (o que pode, quem perde a tecla) são de shared/atalhos.ts.
import { CHAVE_ATALHOS, acaoDe, propor, textoCombinacao, valorParaGravar } from '../../shared/atalhos.ts';
import type { Acao, Combinacao, IdAcao, MapaAtalhos, Proposta } from '../../shared/atalhos.ts';
import { atalhos } from '../atalhos-registro.ts';
import { avisar } from '../componentes/avisos.ts';

export const citar = (id: IdAcao): string => `“${acaoDe(id).rotulo}”`;

/** O que fazer com o mapa que vale quando chega a vez; `mapa` ausente: só avisa; null: já está como o usuário pediu. */
export type Mudanca = (atual: MapaAtalhos) => { mapa?: MapaAtalhos; aviso: string } | null;

// No módulo, e não na tela: a fila continua a mesma para quem sai e volta durante uma gravação.
let fila: Promise<void> = Promise.resolve();
/** Resolve quando acaba o que está sendo salvo agora. */
export const gravacoesNaFila = (): Promise<void> => fila;

/**
 * Grava e só depois põe em vigor; se falhar, nada muda. Uma gravação por vez, na ordem em que foram pedidas.
 * `id` é a ação citada no aviso de falha; sem ele, a mudança é de todos os atalhos.
 */
export function gravar(mudar: Mudanca, id?: IdAcao): Promise<void> {
  const vez = fila.then(async () => {
    const m = mudar(atalhos.mapa());
    if (!m) return;
    if (m.mapa) {
      let ok = false;
      try {
        const valor = valorParaGravar(m.mapa, await window.api.config.obter<unknown>(CHAVE_ATALHOS, {}));
        ok = (await window.api.config.salvar(CHAVE_ATALHOS, valor)).ok;
      } catch { /* avisado abaixo */ }
      if (!ok) {
        avisar(id ? `Não foi possível salvar o atalho de ${citar(id)}. Ele continua como estava.` : 'Não foi possível salvar. Os atalhos continuam como estavam.', 'erro');
        return;
      }
      atalhos.definir(m.mapa);
    }
    avisar(m.aviso);
  });
  fila = vez.catch(reportError); // um erro inesperado aparece no console e não para a fila
  return vez;
}

/** `outra` é obrigatória e ficaria sem tecla se `id` ficasse com `c`. */
export const textoBloqueada = (id: IdAcao, c: Combinacao, outra: IdAcao): string =>
  `${textoCombinacao(c)} é de ${citar(outra)}, que não pode ficar sem tecla, e ${citar(id)} não tem outra para dar em troca.`;

export const textoFica = (outraFica: Combinacao | null): string => (outraFica === null ? 'fica sem atalho' : `fica com ${textoCombinacao(outraFica)}`);

/**
 * A mudança que o usuário aceitou (`aceita`), refeita com o mapa da vez dela. Se outra mudança da fila deu a tecla a
 * uma ação que não estava na pergunta, não troca nada por conta própria: avisa.
 */
export const mudarPara = (a: Acao, c: Combinacao, aceita: Proposta): Mudanca => (atual) => {
  const t = textoCombinacao(c);
  const p = propor(atual, a.id, c);
  if (p.tipo === 'livre' || p.tipo === 'confirmar') {
    return { mapa: p.mapa, aviso: c === a.padrao ? `${citar(a.id)} voltou ao padrão, ${t}.` : `${citar(a.id)} agora usa ${t}.` };
  }
  if (p.tipo === 'conflito' && aceita.tipo === 'conflito' && p.outra === aceita.outra && p.outraFica === aceita.outraFica) {
    return { mapa: p.mapa, aviso: `${citar(a.id)} agora usa ${t}; ${citar(p.outra)} ${textoFica(p.outraFica)}.` };
  }
  if (p.tipo === 'igual' && aceita.tipo === 'igual') return { aviso: `${citar(a.id)} já usa ${t}.` };
  if (p.tipo === 'igual' || p.tipo === 'recusada') return null;
  return { aviso: `${citar(a.id)} não mudou, porque outra mudança foi salva antes: ${t} é o atalho de ${citar(p.outra)}. Tente de novo.` };
};
