// "IA do Chat" em Configurações: quem responde no Chat, Claude Code (padrão) ou Codex. Bloco inteiro e independente, para
// mudar de lugar (Parâmetros) sem levar nada junto. A escolha e a conferência de cada programa ficam no main (chat-ia:*).
import { IAS_CHAT, PROGRAMA_IA } from '../../shared/chat.ts';
import type { IaChat, IasChat, SituacaoIa } from '../../shared/chat.ts';
import { avisar } from '../componentes/avisos.ts';
import { el } from '../componentes/dom.ts';

const SITUACAO: Readonly<Record<Exclude<SituacaoIa, 'pronta'>, string>> = {
  ausente: 'não instalado', antiga: 'versão antiga', ilegivel: 'não foi possível conferir',
};
const FALHA_LER = 'Não foi possível conferir as IAs do Chat.';
const FALHA_TROCAR = 'Não foi possível trocar a IA do Chat.';

export function blocoIaDoChat(): HTMLElement {
  const bloco = el('section', 'ap-cartao cf-bloco');
  bloco.setAttribute('aria-labelledby', 'cf-ia-t');
  const h3 = el('h3', 'cf-bloco-t', 'IA do Chat');
  h3.id = 'cf-ia-t';
  const grupo = el('div', 'cf-ias');
  grupo.setAttribute('role', 'radiogroup');
  grupo.setAttribute('aria-labelledby', 'cf-ia-t');
  grupo.setAttribute('aria-describedby', 'cf-ia-d');
  const radios = new Map<IaChat, { input: HTMLInputElement; situacao: HTMLElement }>();
  for (const ia of IAS_CHAT) {
    const input = el('input');
    input.type = 'radio';
    input.name = 'cf-ia-chat';
    input.id = `cf-ia-${ia}`;
    input.value = ia;
    input.disabled = true; // até a conferência responder
    const situacao = el('span', 'cf-ia-situacao');
    const linha = el('label', 'cf-opcao');
    linha.append(input, PROGRAMA_IA[ia], situacao);
    grupo.append(linha);
    radios.set(ia, { input, situacao });
    input.addEventListener('change', () => { if (input.checked) void escolher(ia); });
  }
  const descricao = el('p', 'cf-opcao-d', 'O Codex responde de uma vez, no fim, e não pode ser parado no meio sem perder a resposta. '
    + 'O arquivo de instruções gerais do seu Codex (AGENTS.md, na pasta do Codex) vai junto em toda pergunta.');
  descricao.id = 'cf-ia-d';
  const estado = el('p', 'cf-ia-estado', 'Conferindo as IAs deste computador…');
  estado.setAttribute('role', 'status');
  bloco.append(h3, grupo, descricao, estado);

  let atual: IasChat | null = null;
  let ocupado = false;
  function pintar(ias: IasChat): void {
    atual = ias;
    for (const o of ias.opcoes) {
      const r = radios.get(o.ia);
      if (!r) continue;
      r.input.checked = o.ia === ias.escolhida;
      // A escolhida que sumiu continua marcada, e dá para sair dela; a outra que não está pronta não se escolhe.
      r.input.disabled = o.situacao !== 'pronta' && o.ia !== ias.escolhida;
      r.situacao.textContent = o.situacao === 'pronta' ? '' : `(${SITUACAO[o.situacao]})`;
      r.input.title = o.motivo ?? '';
    }
    estado.textContent = '';
  }
  async function escolher(ia: IaChat): Promise<void> {
    if (ocupado || atual?.escolhida === ia) return;
    ocupado = true;
    let r;
    try { r = await window.api.chatIa.escolher(ia); } catch { r = { ok: false as const, erro: FALHA_TROCAR }; }
    ocupado = false;
    if (r.ok) { pintar(r.dados); avisar(`O Chat agora responde com o ${PROGRAMA_IA[ia]}.`); return; }
    if (atual) pintar(atual); // volta a marcar a que vale
    avisar(r.erro, 'erro');
  }
  void (async () => {
    let r;
    try { r = await window.api.chatIa.ler(); } catch { r = { ok: false as const, erro: FALHA_LER }; }
    if (r.ok) pintar(r.dados); else estado.textContent = r.erro;
  })();
  return bloco;
}
