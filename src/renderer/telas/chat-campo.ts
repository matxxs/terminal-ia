// O campo da pergunta, no pé da conversa do Chat: as peças dele e o teclado. O que elas mostram a cada mudança é de
// chat-conversa.ts (pintarCampo).
import { el } from '../componentes/dom.ts';
import { botao } from '../componentes/pecas.ts';
import { NOME_IA } from '../../shared/chat.ts';
import { acaoDaTecla, acentoDepoisDaTecla } from './chat-logica.ts';
import { ICONE_PARAR } from './chat-mensagem.ts';

export interface PecasDoCampo {
  /** Tudo, para pôr no pé da conversa. */
  rodape: HTMLElement;
  rotulo: HTMLLabelElement;
  campo: HTMLTextAreaElement;
  aviso: HTMLElement;
  responde: HTMLElement;
  /** A moldura do campo: clicar nela é clicar no campo. */
  caixa: HTMLElement;
  btnEnviar: HTMLButtonElement;
  btnParar: HTMLButtonElement;
  pararTexto: HTMLElement;
}

/** `saidas`: os botões que ficam ao lado do aviso, para quando a IA não pode ser usada. */
export function criarCampo(saidas: readonly HTMLButtonElement[]): PecasDoCampo {
  const rotulo = el('label', 'so-leitor', `Pergunta para o ${NOME_IA.claude}`);
  rotulo.htmlFor = 'ch-campo';
  const campo = el('textarea', 'ch-campo');
  campo.id = 'ch-campo';
  campo.rows = 1;
  const dica = el('span', 'so-leitor', 'Enter envia. Shift+Enter pula linha.');
  dica.id = 'ch-dica';
  const aviso = el('p', 'ch-aviso');
  aviso.id = 'ch-aviso';
  aviso.setAttribute('role', 'status');
  const linhaDoAviso = el('div', 'ch-linha-aviso');
  linhaDoAviso.append(aviso, ...saidas);
  // Quem vai responder, ao lado do campo: a escolha de Configurações vale para a próxima pergunta.
  const responde = el('span', 'ch-responde');
  responde.id = 'ch-responde';
  campo.setAttribute('aria-describedby', `${aviso.id} ${responde.id} ${dica.id}`);
  const btnEnviar = botao('btn btn-primario ch-enviar', 'Enviar');
  const btnParar = botao('btn ch-parar', '', ICONE_PARAR);
  const pararTexto = el('span', undefined, 'Parar');
  btnParar.append(pararTexto);
  btnParar.hidden = true;
  const caixa = el('div', 'ch-caixa');
  caixa.append(rotulo, campo, responde, btnEnviar, btnParar);
  const coluna = el('div', 'ch-coluna');
  coluna.append(linhaDoAviso, caixa, dica);
  const rodape = el('div', 'ch-rodape');
  rodape.append(coluna);
  return { rodape, rotulo, campo, aviso, responde, caixa, btnEnviar, btnParar, pararTexto };
}

/** Enter envia, Shift+Enter pula linha, e o Enter que só confirma um acento solto ou uma composição não faz nenhum dos dois. */
export function ouvirTeclas(campo: HTMLTextAreaElement, enviar: () => void): void {
  let acento = false;
  let segurarLinha = false;
  campo.addEventListener('keydown', (e) => {
    const acao = acaoDaTecla(e, acento);
    if (!e.isComposing) acento = acentoDepoisDaTecla(acento, e.key);
    segurarLinha = acao === 'acento';
    if (acao === 'navegador' || acao === 'acento') return;
    e.preventDefault();
    if (acao === 'enviar') enviar();
  });
  campo.addEventListener('keyup', () => { segurarLinha = false; });
  campo.addEventListener('blur', () => { acento = false; });
  campo.addEventListener('beforeinput', (e) => {
    if (segurarLinha && (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph')) e.preventDefault();
  });
}
