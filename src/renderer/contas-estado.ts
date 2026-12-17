// As contas das IAs e a de cada pasta, na página: o "+", a tela sem terminais, as abas e a janela "Contas desta pasta" leem daqui. A tela
// "CLIs e modelos" avisa quando cria ou renomeia uma conta. Sem resposta do main, fica o que já se sabia; sem nenhuma lida, tudo aparece
// como numa conta só, e o main continua abrindo cada terminal na conta da pasta.
import type { Api, Resp } from '../shared/api.ts';
import { temContas, type Conta, type ContaDaPasta, type IaComConta } from '../shared/contas.ts';
import type { TipoCli } from '../shared/eventos.ts';

export interface ContasDoApp {
  /** As contas desta IA, na ordem da tela (a Principal primeiro). Vazia: a IA não tem contas, ou elas não foram lidas. */
  daIa(ia: TipoCli): readonly Conta[];
  /** O nome da conta; `id` null: a Principal. null: a conta não está entre as lidas. */
  nome(ia: TipoCli, id: string | null): string | null;
  /** O id da conta em que os terminais novos da pasta abrem nesta IA; sem escolha (ou uma que não está entre as lidas), o da Principal. */
  daPasta(projetoId: number, ia: IaComConta): string;
  /** Uma vez a cada carga da página. */
  iniciar(): Promise<void>;
  /** Lê de novo do main: uma conta foi criada ou renomeada. */
  recarregar(): Promise<void>;
  /** Devolve o motivo de não ter gravado; null: gravou, e quem ouve já foi avisado. */
  definirDaPasta(projetoId: number, ia: IaComConta, contaId: string): Promise<string | null>;
  /** Chama `quem` a cada mudança; devolve a função que para de avisar. */
  aoMudar(quem: () => void): () => void;
}

type ApiContas = Pick<Api['contas'], 'listar' | 'dasPastas' | 'definirDaPasta'>;

/** null: a chamada falhou. */
async function pedir<T>(p: () => Promise<Resp<T>>): Promise<T | null> {
  try { const r = await p(); return r.ok ? r.dados : null; } catch { return null; }
}

export function criarContasDoApp(api: () => ApiContas): ContasDoApp {
  let contas: readonly Conta[] = [];
  let pastas: readonly ContaDaPasta[] = [];
  const ouvintes = new Set<() => void>();
  const avisar = (): void => { for (const quem of [...ouvintes]) try { quem(); } catch (e) { reportError(e); } };

  /** Só a última leitura vale; e a que saiu antes de uma gravação traz as contas, mas não a escolha de antes. */
  let leituras = 0;
  let gravacoes = 0;
  async function ler(): Promise<void> {
    const esta = ++leituras;
    const gravadas = gravacoes;
    const [lista, daPasta] = await Promise.all([pedir(() => api().listar()), pedir(() => api().dasPastas())]);
    if (esta !== leituras) return;
    let mudou = false;
    if (lista !== null && JSON.stringify(lista) !== JSON.stringify(contas)) { contas = lista; mudou = true; }
    if (daPasta !== null && gravadas === gravacoes && JSON.stringify(daPasta) !== JSON.stringify(pastas)) { pastas = daPasta; mudou = true; }
    if (mudou) avisar();
  }

  return {
    daIa: (ia) => (temContas(ia) ? contas.filter((c) => c.ia === ia) : []),
    nome: (ia, id) => contas.find((c) => c.ia === ia && c.id === (id ?? ia))?.nome ?? null,
    daPasta: (projetoId, ia) => {
      const id = pastas.find((p) => p.projetoId === projetoId && p.ia === ia)?.conta;
      return id !== undefined && contas.some((c) => c.id === id) ? id : ia; // a que não está entre as lidas: o main também não a tem
    },
    iniciar: ler,
    recarregar: ler,
    async definirDaPasta(projetoId, ia, contaId) {
      const falha = 'Não deu para gravar a conta da pasta.';
      let r: Resp<null>;
      try { r = await api().definirDaPasta(projetoId, ia, contaId); } catch { return falha; }
      if (!r.ok) return r.erro;
      gravacoes++;
      const outras = pastas.filter((p) => p.projetoId !== projetoId || p.ia !== ia);
      pastas = contaId === ia ? outras : [...outras, { projetoId, ia, conta: contaId }];
      avisar();
      return null;
    },
    aoMudar(quem) {
      ouvintes.add(quem);
      return () => { ouvintes.delete(quem); };
    },
  };
}

export const contasDoApp = criarContasDoApp(() => window.api.contas);
