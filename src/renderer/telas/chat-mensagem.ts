// Uma mensagem na conversa do Chat: a pergunta da pessoa, que nunca muda, e a resposta da IA, que é pintada de novo a cada pedaço
// que chega. A lista, a rolagem e o campo são de chat-conversa.ts.
import { avisar } from '../componentes/avisos.ts';
import { botaoCopiar } from '../componentes/copiar.ts';
import { el, icone } from '../componentes/dom.ts';
import { criarTextoFormatado } from '../componentes/markdown-dom.ts';
import { botao } from '../componentes/pecas.ts';
import { NOME_IA } from '../../shared/chat.ts';
import type { MensagemTela } from './chat-estado.ts';
import { ERRO_PADRAO, textoDaAtividade, textoDaParada } from './chat-logica.ts';

export const ICONE_PARAR = 'M7 7h10v10H7z';
const ICONE_REFAZER = 'M19 12a7 7 0 11-2.1-5M19 4v4h-4';
const ICONE_ERRO = 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 8v4.6M12 15.8h.01';

export interface ItemMensagem { el: HTMLLIElement; pintar(m: MensagemTela, ultima: boolean): void }

export interface GanchosMensagem {
  /** A resposta, ou um código dela, foi copiada. */
  aoCopiar: () => void;
  /** "Tentar de novo" na última resposta. */
  aoRefazer: () => void;
  /** false: a IA escolhida não pode ser usada agora, e o botão não aparece. */
  podeRefazer: () => boolean;
}

function abrirLink(url: string): void {
  void window.api.chat.abrirLink(url).catch(() => ({ ok: false as const, erro: 'Não foi possível abrir o link.' }))
    .then((r) => { if (!r.ok) avisar(r.erro, 'erro'); });
}

export function itemDaPessoa(m: MensagemTela): ItemMensagem {
  const li = el('li', 'ch-msg ch-pessoa');
  const balao = el('div', 'ch-balao', m.texto);
  balao.dir = 'auto';
  li.append(el('h2', 'ch-autor', 'Você'), balao);
  return { el: li, pintar() {} };
}

/** A resposta de uma IA. Quem responde (e o nome no alto) pode mudar de uma tentativa para outra. */
export function itemDaIa(ganchos: GanchosMensagem): ItemMensagem {
  const li = el('li', 'ch-msg ch-claude');
  const texto = criarTextoFormatado({ aoAbrirLink: abrirLink, aoCopiar: ganchos.aoCopiar });
  let atual = '';
  const erro = el('div', 'ch-erro');
  const erroTexto = el('p');
  erro.append(icone(ICONE_ERRO), erroTexto);
  const naoSalva = el('p', 'ch-nota', 'Esta resposta não foi salva no histórico. Copie o que precisar antes de fechar o app.');
  // No pé da resposta, sempre da mesma altura: a atividade enquanto ela chega, as ações depois.
  const atividade = el('p', 'ch-atividade');
  const atividadeTexto = el('span', 'ch-atividade-texto');
  atividade.append(el('span', 'ch-ponto'), atividadeTexto);
  const interrompida = el('p', 'ch-interrompida');
  interrompida.append(icone(ICONE_PARAR), 'Resposta interrompida');
  // O Codex não entrega pedaços: parar perde a resposta, e isso fica dito.
  const perdida = el('p', 'ch-perdida');
  const copiar = botaoCopiar('resposta', () => atual, ganchos.aoCopiar);
  const refazer = botao('copiar ch-refazer', 'Tentar de novo', ICONE_REFAZER);
  refazer.addEventListener('click', ganchos.aoRefazer);
  const pe = el('div', 'ch-pe');
  pe.append(atividade, interrompida, copiar, refazer);
  const autor = el('h2', 'ch-autor', NOME_IA.claude);
  li.append(autor, texto.el, erro, naoSalva, perdida, pe);
  return {
    el: li,
    pintar(m, ultima) {
      const escrevendo = m.estado === 'escrevendo';
      if (autor.textContent !== NOME_IA[m.ia]) autor.textContent = NOME_IA[m.ia];
      li.dataset.ia = m.ia;
      const parada = m.estado === 'parada' ? textoDaParada(m.ia) : null;
      perdida.hidden = parada === null;
      perdida.textContent = parada ?? '';
      atual = m.texto;
      texto.atualizar(m.texto, escrevendo);
      li.classList.toggle('ch-ultima', ultima);
      if (escrevendo) li.setAttribute('aria-busy', 'true'); else li.removeAttribute('aria-busy');
      erro.hidden = m.estado !== 'erro';
      erroTexto.textContent = m.estado === 'erro' ? m.erro ?? ERRO_PADRAO : '';
      naoSalva.hidden = m.salva;
      const fazendo = !escrevendo ? null : m.atividade ?? (m.texto === '' ? { tipo: 'pensando' as const } : null);
      atividade.hidden = fazendo === null;
      if (fazendo) atividadeTexto.textContent = textoDaAtividade(fazendo, m.ia);
      interrompida.hidden = m.estado !== 'parada';
      copiar.hidden = escrevendo || m.texto.trim() === '';
      refazer.hidden = !ultima || (m.estado !== 'erro' && m.estado !== 'parada') || !ganchos.podeRefazer();
    },
  };
}
