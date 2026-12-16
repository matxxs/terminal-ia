// Quem responde no Chat, para o estado dele (chat-estado.ts): a IA escolhida, se ela pode ser usada neste computador e qual é a outra.
// A escolha é feita em Configurações, ou aqui, quando a escolhida sumiu e a outra está pronta.
import type { ApiChat, ApiIasChat, IaChat, IasChat } from '../../shared/chat.ts';
import { pedir } from './chat-logica.ts';

const FALHA_ESCOLHA = 'Não foi possível trocar a IA do Chat.';

/** `apiIas`: sem ela, só o Claude responde. `mudou`: há o que redesenhar. */
export function criarIaDoChat(api: Pick<ApiChat, 'disponivel'>, apiIas: ApiIasChat | undefined, mudou: () => void) {
  let motivo: string | null = null;
  let ias: IasChat | null = null;

  /** A IA escolhida está neste computador? Se não der para saber, fica o que se sabia: o envio dirá. */
  async function conferir(): Promise<void> {
    const leitura = apiIas ? pedir(() => apiIas.ler(), '') : null;
    const r = await pedir(() => api.disponivel(), '');
    const i = leitura && await leitura;
    let mudouAlgo = false;
    if (i?.ok && JSON.stringify(i.dados) !== JSON.stringify(ias)) { ias = i.dados; mudouAlgo = true; }
    if (r.ok) {
      const novo = r.dados.disponivel ? null : r.dados.motivo ?? 'O Chat usa o Claude Code, que não foi encontrado neste computador.';
      if (novo !== motivo) { motivo = novo; mudouAlgo = true; }
    }
    if (mudouAlgo) mudou();
  }

  return {
    /** Por que o Chat não pode ser usado; null: pode. */
    motivo: (): string | null => motivo,
    /** Quem responde a próxima pergunta. */
    escolhida: (): IaChat => ias?.escolhida ?? 'claude',
    /** A outra IA, pronta, quando a escolhida não pode ser usada; null: nada a oferecer. */
    alternativa(): IaChat | null {
      if (motivo === null || ias === null) return null;
      return ias.opcoes.find((o) => o.ia !== ias!.escolhida && o.situacao === 'pronta')?.ia ?? null;
    },
    /** Devolve o motivo se não deu certo. */
    async escolher(ia: IaChat): Promise<string | null> {
      if (!apiIas) return FALHA_ESCOLHA;
      const r = await pedir(() => apiIas.escolher(ia), FALHA_ESCOLHA);
      if (!r.ok) return r.erro;
      ias = r.dados;
      mudou();
      await conferir();
      return null;
    },
    conferir,
  };
}
