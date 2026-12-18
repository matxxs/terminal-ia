// Se cada IA está instalada, em que versão, e se cada conta está conectada: pergunta à própria IA, com o comando oficial, no mesmo
// ambiente em que o terminal abre nela. Nunca lê arquivo de login. E-mail e plano só passam: não vão para o banco nem para registro.
import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { ESFORCOS, esforcosAceitos, IAS_DA_TELA, MODELOS_DO_CLAUDE, temContas } from '../../shared/contas.ts';
import type { Conta, Esforco, IaComConta, IaDaTela, ModeloIa, SituacaoConta } from '../../shared/contas.ts';
import { montarComando, versaoEm, type Ambiente, type Comando } from '../chat/comando.ts';
import { rodarCurto, type FimCurto, type OpcoesCurto } from '../chat/filho.ts';
import { acharSemTravar } from '../clis.ts';
import type { BancoContas } from './banco-contas.ts';
import { ajudaTemSemTelaCheia, COMANDOS_DE_LOGIN } from './comandos.ts';
import { ambienteDaConta, garantirPasta, pastaDaConta } from './pasta.ts';
import { DESCONHECIDA, FALTA_ENTRAR, lerModelosDoCodex, situacaoDoClaude, situacaoDoCodex, type Lida } from './respostas.ts';
import { encerrarSobras } from './sobras.ts';

const LER: Readonly<Record<IaComConta, (r: FimCurto) => Lida>> = { claude: situacaoDoClaude, codex: situacaoDoCodex };
/** A ajuda do Codex 0.177.4 tem uns 8 KB. */
const TETO_DA_AJUDA = 65_536;

export interface OpcoesLeitor {
  /** A pasta de dados do app. */
  raiz: string;
  ambiente?: () => Ambiente;
  montar?: (caminho: string, args: readonly string[], env: Ambiente) => Comando;
  /** Por comando, em ms. */
  limite?: number;
  /** Quanto parar() espera, em ms. */
  prazoSaida?: number;
  /** Com a pasta da conta extra pronta, antes de a IA abrir nela (os atalhos da .claude da pessoa, servico.ts). Não deve lançar. */
  aoPreparar?: (conta: Conta) => void;
}
export interface LeitorDeIas {
  versao(ia: IaDaTela): Promise<string | null>;
  /** Se o Codex abre sem tela cheia (`--no-alt-screen`), pela ajuda dele; null: não está instalado, ou a ajuda não veio inteira. */
  codexSemTelaCheia(): Promise<boolean | null>;
  /** null: a conta não existe, ou a IA não tem contas. */
  situacao(contaId: string): Promise<SituacaoConta | null>;
  /** Os que a pessoa pode escolher sem digitar; vazio: não deu para saber. */
  modelos(ia: IaDaTela): Promise<ModeloIa[]>;
  /** Os níveis de esforço que este modelo aceita (null: o padrão da IA). Só abre a IA se ainda não leu a lista dela. */
  esforcos(ia: IaDaTela, modelo: string | null): Promise<readonly Esforco[]>;
  /** O comando oficial de sair; false: ele falhou. */
  sair(contaId: string): Promise<boolean>;
  /**
   * Na saída do app: encerra o que ainda está rodando e espera acabar, até o prazo. Sem esperar, o taskkill acabaria junto com o app, e a IA
   * aberta por um atalho .cmd ficaria viva, sem ninguém para a encerrar.
   */
  parar(): Promise<void>;
  /** Desfaz o parar() quando o app não saiu (a instalação da atualização falhou). */
  retomar(): void;
}

/** Quem pede no meio recebe a mesma resposta. */
function juntar<T>(andando: Map<string, Promise<T>>, chave: string, fazer: () => Promise<T>): Promise<T> {
  let p = andando.get(chave);
  if (!p) {
    p = fazer().finally(() => { andando.delete(chave); });
    andando.set(chave, p);
  }
  return p;
}

export function criarLeitorDeIas(contas: Pick<BancoContas, 'listar' | 'obter'>, o: OpcoesLeitor): LeitorDeIas {
  const limite = o.limite ?? 10_000;
  const base = (): Ambiente => ({ ...(o.ambiente?.() ?? process.env), NoDefaultCurrentDirectoryInExePath: '1' }); // como no terminal
  const montar = o.montar ?? ((caminho, args, env) => montarComando(caminho, args, env, 'TERMINAL_IA_CLI'));
  const procuras = new Map<string, Promise<Map<IaDaTela, string | null>>>();
  /** Onde está cada IA, agora. Sem a IA na resposta: não deu para saber. */
  const procurar = () => juntar(procuras, '', () => acharSemTravar(IAS_DA_TELA, o.ambiente?.() ?? process.env, process.platform));
  /**
   * Onde as IAs abrem. Nunca na pasta do projeto: elas leem configurações da pasta em que abrem. Uma para cada IA aberta, para achar o que ela
   * deixar rodando (sobras.ts), e numerada: um nome novo a cada vez encheria a lista de projetos do Claude.
   */
  const trabalho = path.join(o.raiz, 'leitura-contas');
  /** As em uso, até a IA e o que ela deixou acabarem. */
  const ocupadas = new Map<number, Promise<void>>();
  let fim = new AbortController();
  /** A última leitura pedida de cada conta, e quem ela disse que está conectado (só aqui, na memória). `parada`: ela espera uma saída. */
  const lendo = new Map<string, { leitura: Promise<Lida>; parada: Promise<void>; corte: AbortController }>();
  const quem = new Map<string, Lida>();
  const versoes = new Map<string, Promise<string | null>>();
  const ajudas = new Map<string, Promise<boolean | null>>();
  const listas = new Map<string, Promise<ModeloIa[]>>();
  /** A última lista que o Codex deu. */
  let doCodex: ModeloIa[] = [];
  const saindo = new Map<string, Promise<boolean>>();
  /** A última saída pedida em cada conta, em andamento ou já terminada. */
  const saidas = new Map<string, Promise<boolean>>();

  /** null: a IA não está instalada. `conta`: a pasta dela; null, a Principal. */
  async function rodar(ia: IaDaTela, args: readonly string[], conta: string | null, opcoes: OpcoesCurto = {}): Promise<FimCurto | null> {
    const caminho = (await procurar()).get(ia);
    if (!caminho) return null;
    const comando = montar(caminho, args, ambienteDaConta(base() as NodeJS.ProcessEnv, ia, conta));
    let vaga = 1;
    while (ocupadas.has(vaga)) vaga++;
    const pasta = path.join(trabalho, String(vaga));
    let sobras: Promise<void> | undefined;
    const resposta = mkdir(pasta, { recursive: true }).then(() => {
      const desde = Date.now();
      return rodarCurto(comando, pasta, { limite, desistir: fim.signal, ...opcoes, aoDeixarFilho: () => { sobras = encerrarSobras(pasta, desde); } });
    });
    ocupadas.set(vaga, resposta.then(() => sobras, () => {}).then(() => { ocupadas.delete(vaga); }));
    return resposta;
  }
  /**
   * A pasta desta conta, preparada como no terminal; undefined: foi apagada por fora, e só volta quando a pessoa entrar. Lança se ela
   * está lá e não pode ser lida: o login pode continuar nela.
   */
  async function pastaPronta(conta: Conta): Promise<string | null | undefined> {
    const pasta = pastaDaConta(o.raiz, conta);
    if (pasta === null) return null;
    try {
      await stat(pasta);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw e;
    }
    const pronta = garantirPasta(o.raiz, conta); // um arquivo no lugar da pasta: lança
    o.aoPreparar?.(conta);
    return pronta;
  }

  /** Depois da saída da conta que estiver em andamento. Se uma começou no meio, o que foi lido pode ser de antes dela: lê de novo. */
  async function ler(conta: Conta, ia: IaComConta, desistir: AbortSignal, aoParar: () => void): Promise<Lida> {
    const saida = saidas.get(conta.id);
    if (saindo.has(conta.id)) aoParar();
    await saida;
    const lida = await perguntar(conta, ia, desistir);
    return desistir.aborted || saidas.get(conta.id) === saida ? lida : ler(conta, ia, desistir, aoParar);
  }
  async function perguntar(conta: Conta, ia: IaComConta, desistir: AbortSignal): Promise<Lida> {
    try {
      const pasta = await pastaPronta(conta);
      if (pasta === undefined) return FALTA_ENTRAR;
      const r = await rodar(ia, COMANDOS_DE_LOGIN[ia].situacao, pasta, { desistir, teto: 65_536 });
      return r ? LER[ia](r) : DESCONHECIDA;
    } catch {
      return DESCONHECIDA;
    }
  }

  /**
   * A conta acima desta que é a mesma; espera a leitura delas, que pode ter começado junto. A que está parada numa saída, que leva até 30 s,
   * não: vale o que já se sabia dela, e a tela lê todas de novo quando a saída dá certo.
   */
  async function repetida(conta: Conta, lida: Lida): Promise<string | null> {
    if (conta.ia !== 'claude' || lida.email === null || lida.org === null) return null;
    const daIa = contas.listar().filter((c) => c.ia === conta.ia);
    for (const acima of daIa.slice(0, daIa.findIndex((c) => c.id === conta.id))) {
      const dela = lendo.get(acima.id);
      await Promise.race([dela?.leitura, dela?.parada]);
      const outra = quem.get(acima.id);
      if (outra?.email?.toLowerCase() === lida.email.toLowerCase() && outra.org === lida.org) return contas.obter(acima.id)?.nome ?? null;
    }
    return null;
  }

  async function lerAVersao(ia: IaDaTela): Promise<string | null> {
    try {
      const r = await rodar(ia, ['--version'], null, { teto: 4096 });
      return r && versaoEm(r);
    } catch {
      return null;
    }
  }
  async function lerAAjudaDoCodex(): Promise<boolean | null> {
    try {
      const r = await rodar('codex', ['--help'], null, { teto: TETO_DA_AJUDA });
      if (!r || r.codigo !== 0) return null;
      if (ajudaTemSemTelaCheia(r.saida)) return true;
      return Buffer.byteLength(r.saida) >= TETO_DA_AJUDA ? null : false; // cortada no teto, a opção podia estar no que ficou de fora
    } catch {
      return null;
    }
  }
  async function lerOsModelos(): Promise<ModeloIa[]> {
    try {
      const r = await rodar('codex', ['debug', 'models'], null);
      const lidos = r ? lerModelosDoCodex(r) : [];
      if (lidos.length) doCodex = lidos;
      return lidos;
    } catch {
      return [];
    }
  }
  async function sairDaConta(conta: Conta, ia: IaComConta): Promise<boolean> {
    try {
      if (!(await procurar()).get(ia)) return false;
      const pasta = await pastaPronta(conta);
      if (pasta === undefined) return true; // sem a pasta, o login dela já não existe
      const r = await rodar(ia, COMANDOS_DE_LOGIN[ia].sair, pasta, { limite: limite * 3 });
      return r?.codigo === 0;
    } catch {
      return false;
    }
  }

  return {
    versao: (ia) => juntar(versoes, ia, () => lerAVersao(ia)),
    codexSemTelaCheia: () => juntar(ajudas, 'codex', lerAAjudaDoCodex),
    async situacao(contaId) {
      const conta = contas.obter(contaId);
      if (!conta || !temContas(conta.ia)) return null;
      lendo.get(contaId)?.corte.abort(); // a antiga já não interessa
      const corte = new AbortController();
      let aoParar = (): void => {};
      const parada = new Promise<void>((r) => { aoParar = r; });
      const leitura = ler(conta, conta.ia, AbortSignal.any([corte.signal, fim.signal]), aoParar).then((lida) => {
        if (lendo.get(contaId)?.corte === corte) quem.set(contaId, lida);
        return lida;
      });
      lendo.set(contaId, { leitura, parada, corte });
      const lida = await leitura;
      const mesmaQue = await repetida(conta, lida);
      return { contaId, conexao: lida.conexao, email: lida.email, plano: lida.plano, mesmaQue };
    },
    async modelos(ia) {
      if (ia === 'claude') return MODELOS_DO_CLAUDE.map((nome) => ({ nome, esforcos: [...ESFORCOS] }));
      return ia === 'codex' ? juntar(listas, ia, lerOsModelos) : [];
    },
    async esforcos(ia, modelo) {
      if (ia === 'codex' && modelo !== null && doCodex.length === 0) await juntar(listas, ia, lerOsModelos);
      return esforcosAceitos(ia, modelo, doCodex);
    },
    async sair(contaId) {
      const conta = contas.obter(contaId);
      const ia = conta?.ia;
      if (!conta || !ia || !temContas(ia)) return false;
      const saida = juntar(saindo, contaId, () => sairDaConta(conta, ia));
      saidas.set(contaId, saida);
      return saida;
    },
    async parar() {
      fim.abort();
      let relogio: NodeJS.Timeout | undefined;
      const prazo = new Promise((r) => { relogio = setTimeout(r, o.prazoSaida ?? 10_000); });
      await Promise.race([Promise.all(ocupadas.values()), prazo]);
      clearTimeout(relogio);
    },
    retomar() { if (fim.signal.aborted) fim = new AbortController(); },
  };
}
