// "Usar meus agentes, skills e comandos da .claude", na janela "Gerenciar" de uma conta extra do Claude: a caixa do "Usar no chat", com a
// ajuda embaixo. Aparece quando o main diz como está e onde fica a .claude da pessoa; marcar ou desmarcar grava na hora (o main cria ou
// tira os atalhos de pasta) e vale para os terminais novos. Sem gravar, a caixa volta ao que está gravado e o motivo fica embaixo dela.
import type { Resp } from '../../shared/api.ts';
import type { AtalhoDaClaude, ClaudeDoUsuario } from '../../shared/contas.ts';
import { el } from '../componentes/dom.ts';
import { ajudaDoClaudeDoUsuario, avisosDosAtalhos, ROTULO_CLAUDE_DO_USUARIO } from './clis-logica.ts';

/** `aberta`: a janela ainda está aberta. `dizer`: a linha de situação da janela. */
export function montarClaudeDoUsuario(contaId: string, aberta: () => boolean, dizer: (texto: string, erro?: boolean) => void): HTMLElement {
  const bloco = el('div', 'cl-claude');
  bloco.hidden = true; // até o main dizer como está: a caixa nunca mostra o que não está gravado
  const caixa = el('input');
  caixa.type = 'checkbox';
  caixa.id = 'cl-claude';
  const opcao = el('label', 'cf-opcao');
  opcao.append(caixa, el('span', undefined, ROTULO_CLAUDE_DO_USUARIO));
  const ajuda = el('p', 'cf-opcao-d');
  ajuda.id = 'cl-claude-d';
  caixa.setAttribute('aria-describedby', ajuda.id);
  const avisos = el('div', 'cl-claude-avisos');
  avisos.setAttribute('role', 'status');
  bloco.append(opcao, ajuda, avisos);

  let gravado = false;
  let gravando = false;
  const mostrar = (linhas: readonly string[], erro: boolean): void => {
    avisos.replaceChildren(...linhas.map((texto) => {
      const p = el('p', 'cl-claude-aviso', texto);
      p.toggleAttribute('data-erro', erro);
      return p;
    }));
  };

  void (async () => {
    let r: Resp<ClaudeDoUsuario>;
    try { r = await window.api.contas.claudeDoUsuario(contaId); } catch { r = { ok: false, erro: 'Não deu para ler esta opção.' }; }
    if (!aberta()) return;
    if (!r.ok) { dizer(r.erro, true); return; }
    gravado = r.dados.usar;
    caixa.checked = gravado;
    ajuda.textContent = ajudaDoClaudeDoUsuario(r.dados.origem);
    bloco.hidden = false;
  })();

  // Um pedido por vez: enquanto grava, a caixa não muda (sem desabilitar, para o foco ficar nela).
  caixa.addEventListener('click', (e) => { if (gravando) e.preventDefault(); });
  caixa.addEventListener('change', () => {
    const usar = caixa.checked;
    gravando = true;
    caixa.setAttribute('aria-disabled', 'true');
    mostrar([], false);
    dizer('');
    void (async () => {
      let r: Resp<AtalhoDaClaude[]>;
      try { r = await window.api.contas.usarClaudeDoUsuario(contaId, usar); } catch { r = { ok: false, erro: 'Não deu para gravar esta opção.' }; }
      gravando = false;
      caixa.removeAttribute('aria-disabled');
      if (r.ok) gravado = usar;
      if (!aberta()) return;
      caixa.checked = gravado;
      if (!r.ok) { mostrar([r.erro], true); return; }
      mostrar(avisosDosAtalhos(r.dados), false);
      dizer('Salvo. Vale para os próximos terminais.');
    })();
  });
  return bloco;
}
