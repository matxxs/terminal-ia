// O cartão de uma conta na tela "CLIs e modelos", como no desenho: a IA (e a conta, se ela tem várias), o selo, o caminho do programa,
// quem está conectado e o botão; ao lado dele, com duas ou mais contas na IA, a caixa "Usar no chat". É montado uma vez e só os textos mudam: o que chega depois não muda o tamanho do cartão nem tira o foco.
import { botao, el } from '../componentes/dom.ts';
import { partirCaminho, verCartao, type CartaoVisto, type DadosDaConta } from './clis-logica.ts';

export interface CartaoMontado {
  el: HTMLElement;
  pintar(d: DadosDaConta): void;
  /** No botão do cartão. */
  focar(): void;
}

/** `aoChat`: a pessoa marcou ou desmarcou "Usar no chat"; a caixa segue o que vier no próximo `pintar`. */
export function montarCartao(id: string, aoClicar: (qual: CartaoVisto['botao']) => void, aoChat: (marcar: boolean) => void): CartaoMontado {
  const cartao = el('article', 'cl-cartao');
  cartao.dataset.conta = id;
  const titulo = el('h3', 'cl-titulo');
  titulo.id = `cl-t-${id}`;
  cartao.setAttribute('aria-labelledby', titulo.id);
  const ia = el('span');
  const conta = el('span', 'cl-conta-nome');
  titulo.append(ia, conta);
  const selo = el('span', 'cl-selo');
  const topo = el('div', 'cl-topo');
  topo.append(titulo, selo);

  // Sem espaço, só a pasta é cortada: o nome do programa fica à vista.
  const pasta = el('span', 'cl-corta');
  const programa = el('span', 'cl-fica');
  const caminho = el('div', 'cl-caminho');
  caminho.append(pasta, programa);
  const quem = el('span', 'cl-corta');
  const plano = el('span', 'cl-fica');
  const linhaQuem = el('div', 'cl-quem');
  linhaQuem.append(quem, plano);
  const mesma = el('p', 'cl-mesma');
  const info = el('div', 'cl-info');
  info.append(caminho, linhaQuem, mesma);

  let qual: CartaoVisto['botao'] = 'Gerenciar';
  const acao = botao('btn cl-acao', qual, () => { aoClicar(qual); });
  acao.id = `cl-acao-${id}`;
  acao.setAttribute('aria-labelledby', `${acao.id} ${titulo.id}`); // "Gerenciar Claude Code · Trabalho"
  const caixa = el('input');
  caixa.type = 'checkbox';
  caixa.id = `cl-chat-${id}`;
  const textoChat = el('span', undefined, 'Usar no chat');
  textoChat.id = `cl-chat-t-${id}`;
  caixa.setAttribute('aria-labelledby', `${textoChat.id} ${titulo.id}`); // "Usar no chat Claude Code · Trabalho"
  caixa.addEventListener('change', () => { aoChat(caixa.checked); });
  const chat = el('label', 'cf-opcao cl-chat');
  chat.append(caixa, textoChat);
  const rodape = el('div', 'cl-rodape');
  rodape.append(acao, chat);
  cartao.append(topo, info, rodape);

  return {
    el: cartao,
    pintar(d) {
      const v = verCartao(d);
      ia.textContent = v.ia;
      conta.textContent = v.conta;
      titulo.title = v.ia + v.conta; // inteiro, quando o CSS corta
      selo.textContent = v.selo.texto;
      selo.dataset.tom = v.selo.tom;
      [pasta.textContent, programa.textContent] = partirCaminho(v.caminho);
      caminho.title = v.caminho;
      quem.textContent = v.quem;
      plano.textContent = v.plano;
      linhaQuem.title = v.quem + v.plano;
      mesma.textContent = v.mesma;
      qual = v.botao;
      acao.textContent = v.botao;
      chat.hidden = v.chat === null;
      caixa.checked = v.chat === true;
    },
    focar: () => { acao.focus(); },
  };
}
