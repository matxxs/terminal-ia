// Seção Sobre de Configurações: a versão do app, "Procurar atualização" e uma linha com a situação da atualização. No
// npm start e no portátil o botão fica desligado e a linha diz por quê.
import { linhaDaSituacao, type SituacaoAtualizacao } from '../../shared/atualizacao.ts';
import { atualizacao } from '../atualizacao-estado.ts';
import { reiniciarAgora } from '../componentes/aviso-atualizacao.ts';
import { botao, el } from '../componentes/dom.ts';

const FALHA_LER = 'Não foi possível ler a situação da atualização.';

/** O bloco e a limpeza dele (para de ouvir a situação). */
export function blocoSobre(): { raiz: HTMLElement; limpar: () => void } {
  const bloco = el('section', 'ap-cartao cf-bloco');
  bloco.setAttribute('aria-labelledby', 'sb-t');
  const h3 = el('h3', 'cf-bloco-t', 'Terminal IA');
  h3.id = 'sb-t';
  const versao = el('p', 'sb-versao');
  versao.id = 'sb-versao';
  const procurar = botao('btn', 'Procurar atualização', () => {
    if (procurar.getAttribute('aria-disabled') === 'true') return;
    void atualizacao.procurar();
  });
  procurar.id = 'sb-procurar';
  const reiniciar = botao('btn btn-primario', 'Reiniciar agora', () => { void reiniciarAgora(); });
  reiniciar.id = 'sb-reiniciar';
  const acoes = el('div', 'sb-acoes');
  acoes.append(procurar, reiniciar);
  const linha = el('p', 'sb-situacao');
  linha.id = 'sb-situacao';
  linha.setAttribute('role', 'status');
  bloco.append(h3, versao, acoes, linha);

  function pintar(): void {
    const e = atualizacao.estado();
    versao.textContent = e ? `Versão ${e.versao}` : '';
    versao.hidden = !e;
    // Clicou e o main ainda não disse que começou: já mostra "Procurando…".
    const s: SituacaoAtualizacao | null = e && atualizacao.procurando() && e.situacao.fase !== 'baixando' && e.situacao.fase !== 'pronta'
      ? { fase: 'procurando' } : e?.situacao ?? null;
    const desligado = !e || e.modo !== 'instalado' || s?.fase === 'procurando' || s?.fase === 'baixando';
    if (desligado) procurar.setAttribute('aria-disabled', 'true'); else procurar.removeAttribute('aria-disabled');
    // O motivo de estar desligado é a própria linha.
    if (desligado) procurar.setAttribute('aria-describedby', 'sb-situacao'); else procurar.removeAttribute('aria-describedby');
    reiniciar.hidden = s?.fase !== 'pronta';
    linha.textContent = e && s ? linhaDaSituacao(e.modo, s) : FALHA_LER;
    linha.dataset.fase = e?.modo === 'instalado' && s ? s.fase : 'desligada';
    // O percentual muda a cada ponto: o leitor de tela ouve a linha de novo quando o download termina.
    linha.setAttribute('aria-busy', String(s?.fase === 'baixando'));
  }
  pintar();
  return { raiz: bloco, limpar: atualizacao.aoMudar(pintar) };
}
