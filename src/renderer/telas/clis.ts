// Tela "CLIs e modelos": um cartão por IA, com a versão e, no Claude e no Codex, as contas. A leitura fica em clis-cartao.ts.
import { avisar } from '../componentes/avisos.ts';
import { botao, el, trocarConteudo } from '../componentes/dom.ts';
import { montarCartao, type CartaoMontado } from './clis-cartao.ts';
import { loginQueAcabou, type ContextoLogin } from './clis-login.ts';

export type ContextoClis = ContextoLogin;

export function montarClis(raiz: HTMLElement, ctx: ContextoClis): () => void {
  const tela = el('section', 'cf');
  tela.setAttribute('aria-labelledby', 'cl-titulo');
  const h1 = el('h1', undefined, 'CLIs e modelos');
  h1.id = 'cl-titulo';
  const textos = el('div', 'tela-textos');
  textos.append(h1, el('p', 'tela-sub', 'As IAs deste computador, as suas contas em cada uma e o modelo com que cada terminal novo abre.'));
  const cabeca = el('header', 'tela-cabeca');
  cabeca.append(textos);
  const area = el('div');
  tela.append(cabeca, area);
  trocarConteudo(raiz, tela);

  let viva = true;
  let cartoes: CartaoMontado[] = [];
  async function carregar(): Promise<void> {
    let r;
    try { r = await window.api.contas.listar(); } catch { r = { ok: false as const, erro: 'Não deu para ler as contas.' }; }
    if (!viva) return;
    if (!r.ok) {
      const falha = el('p', 'tela-sub cl-falha', r.erro);
      falha.setAttribute('role', 'alert');
      area.replaceChildren(falha, botao('btn', 'Tentar de novo', () => { raiz.focus(); void carregar(); }));
      return;
    }
    cartoes = r.dados.map((c) => montarCartao(c, ctx));
    area.replaceChildren(...cartoes.map((c) => c.el));
    for (const c of cartoes) void c.conferir();
  }
  // A pessoa pode voltar para cá antes de o login acabar no navegador. Quem volta depois já encontra tudo lido de novo.
  const parar = window.api.aoEvento((e) => {
    if (e.tipo !== 'terminal.estado' || (e.estado !== 'encerrado' && e.estado !== 'indisponivel')) return;
    const ia = loginQueAcabou(e.terminalId);
    if (ia !== null) void cartoes.find((c) => c.ia === ia)?.conferir();
  });
  carregar().catch(() => { avisar('Não deu para ler as contas.', 'erro'); });
  return () => {
    viva = false;
    parar();
    for (const c of cartoes) c.soltar();
  };
}
