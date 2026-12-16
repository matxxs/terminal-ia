// O git do painel Commit e do menu do ramo: ler o estado, commit só do que foi marcado, buscar, puxar, enviar, ramos e junção.
// Usa o git e o login que já estão no computador (executor.ts) e só as listas de comandos.ts. Uma operação por vez em cada
// projeto. Antes de juntar ou trocar de ramo, nada pode estar sem commit: desfazer a junção sempre volta a como estava.
// Caminhos da tela: com "/", a partir da pasta do projeto, e só os que estão na lista de mudanças de agora.
import { mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Resp } from '../../shared/api.ts';
import { partesDoCaminho } from '../../shared/arquivos.ts';
import type { IaChat } from '../../shared/chat.ts';
import {
  ESCOLHAS_CONFLITO, ESCOLHAS_DO_TIPO, LIMITE_SUGESTAO, MAX_MENSAGEM, MAX_MUDANCAS, nomeDeRefAceito, seguroNoComando, textoArquivos, textoCommits, textoNomesInvalidos, TEXTO_NOMES_NAO_CONFERIDOS,
  type ArquivoConflito, type EscolhaConflito, type EstadoGit, type EstadoRepo, type Feito, type ListaRamos, type MarcaMudanca, type Mudanca,
  type MudancaFixa, type OperacaoDeRede, type Puxado, type Sugestao, type TipoConflito,
} from '../../shared/git.ts';
import { raizReal, resolverNoProjeto } from '../arquivos/confinar.ts';
import { GIT } from './comandos.ts';
import { resumirErro, type ErroGit, type OperacaoGit } from './erros.ts';
import { TEMPO_ESCRITA_MS, TEMPO_LEITURA_MS, TEMPO_REDE_MS, type OpcoesRodar, type RespostaGit, type RodarGit } from './executor.ts';

export interface DepsServicoGit {
  /** null: não há git no computador. */
  rodar: () => RodarGit | null;
  pastaDoProjeto: (id: number) => string | null;
  /** Depois de uma ação que muda arquivos ou o ramo: o painel Arquivos relê as marcas. */
  aoMudar?: (id: number) => void;
  /** Puxar ou enviar está na rede, e cancelar() o para; null: não está mais. */
  aoMudarRede?: (id: number, operacao: OperacaoDeRede | null) => void;
  /** Uma pergunta à IA escolhida para o Chat, pelo mesmo caminho do Chat (ServicoChat.perguntarAvulso). */
  perguntarIa?: (texto: string) => Promise<Resp<{ ia: IaChat; texto: string }>>;
  /** Para a pergunta em andamento (ServicoChat.cancelarAvulso). */
  cancelarIa?: () => void;
}

export interface ServicoGit {
  estado(id: number): Promise<Resp<EstadoRepo>>;
  buscar(id: number): Promise<Resp<EstadoRepo>>;
  puxar(id: number, juntar: boolean): Promise<Resp<Puxado>>;
  enviar(id: number): Promise<Resp<Feito>>;
  publicar(id: number, remoto: unknown): Promise<Resp<Feito>>;
  /** Para o puxar ou o enviar do projeto enquanto está na rede; fora dela, não faz nada. */
  cancelar(id: number): Promise<Resp<null>>;
  commit(id: number, mensagem: unknown, caminhos: unknown): Promise<Resp<Feito>>;
  sugerir(id: number, caminhos: unknown): Promise<Resp<Sugestao>>;
  cancelarSugestao(id: number): Promise<Resp<null>>;
  ramos(id: number): Promise<Resp<ListaRamos>>;
  trocar(id: number, ramo: unknown): Promise<Resp<Feito>>;
  criarRamo(id: number, ramo: unknown): Promise<Resp<Feito>>;
  juntar(id: number, ramo: unknown): Promise<Resp<Feito>>;
  desfazerJuncao(id: number): Promise<Resp<Feito>>;
  concluirJuncao(id: number): Promise<Resp<Feito>>;
  escolher(id: number, caminho: unknown, escolha: unknown): Promise<Resp<Feito>>;
  /** O pedido para a IA resolver os conflitos (vai como argumento da CLI: sem aspas, %, ! ou quebra de linha). */
  pedidoDeResolucao(id: number): Promise<Resp<string>>;
  /** Um comando que grava no repositório está rodando: o fim do app não o corta no meio. */
  gravando(): boolean;
}

/** Falha de uma operação: o resumo e o texto do git. */
class Recusa extends Error {
  readonly resposta: ErroGit;
  constructor(resposta: ErroGit) {
    super(resposta.erro);
    this.resposta = resposta;
  }
}
const recusar = (erro: string): never => { throw new Recusa({ ok: false, erro }); };
const falhou = (op: OperacaoGit, r: RespostaGit): never => { throw new Recusa(resumirErro(op, r)); };
const ok = <T>(dados: T): Resp<T> => ({ ok: true, dados });

const SEM_GIT = 'O git não foi encontrado neste computador. Instale o git para usar o painel Commit.';
const SUJO = 'Há mudanças sem commit. Faça o commit delas antes de';
const EM_JUNCAO = 'Conclua ou desfaça a junção antes.';
const FORA_DE_RAMO = 'Você não está em nenhum ramo. Crie um ramo antes (Criar ramo…).';
const CANCELADA = { ok: false, erro: 'Sugestão cancelada.', codigo: 'cancelado' } as const;
const REDE_CANCELADA: Record<OperacaoDeRede, string> = { puxar: 'Puxar cancelado.', enviar: 'Envio cancelado.' };
const RAMO_MUDOU = 'O ramo ou o último commit mudou durante a busca. Nada foi juntado: puxe de novo.';
/** As opções pull.* da pessoa que o puxar dividido também segue: ele diz --no-rebase e --ff ou --ff-only, e a junção lê as outras. */
const OPCOES_CONHECIDAS = ['pull.rebase', 'pull.ff', 'pull.twohead', 'pull.octopus'];
/** As que só mudam a mensagem do commit de junção: sem ele, o puxar também se divide. */
const OPCOES_DA_MENSAGEM = /^(merge|branch)\./;
/** Em FETCH_HEAD, o ramo que vai na junção (os outros levam "not-for-merge" entre os dois tabs). */
const PARA_JUNTAR = /^([0-9a-f]+)\t\t/gm;
/** Marca de conflito no começo da linha: <<<<<<< ou >>>>>>> (com o nome do lado, ou sozinha). */
const MARCA_CONFLITO = /^(?:<{7}|>{7})(?:[ \t]|\r?$)/m;
const LIMITE_LEITURA_CONFLITO = 16 * 1024 * 1024;
/** Como o git decide que um arquivo é binário: um byte zero no começo. */
const INICIO_BINARIO = 8000;
/** Ramos em que o git não escreve "into <ramo>" na mensagem da junção (merge.suppressDest). */
const SEM_DESTINO = ['main', 'master'];

/** Nomes de arquivo que costumam guardar senha ou chave: vão para a IA só pelo nome. */
const NOME_SECRETO = /^(\.env|id_(rsa|dsa|ecdsa|ed25519)|credentials|secrets)|\.(pem|key|pfx|p12)$|^altis\.ini$/i;
/** Num .ini, estas palavras (no conteúdo ou na diferença) fazem o arquivo ir só pelo nome. */
const PALAVRA_SECRETA = /senha|password|passwd|token|secret/i;

interface Contexto {
  id: number;
  /** A pasta do projeto, resolvida: onde os comandos rodam. */
  pasta: string;
  /** A raiz do repositório e o caminho da pasta do projeto dentro dela ("src/" ou ""). */
  topo: string;
  prefixo: string;
  rodar: RodarGit;
}

interface MudancaInterna extends Mudanca { naoAcompanhado: boolean }
interface Status {
  ramo: string | null;
  /** O commit do HEAD (branch.oid); null: sem commit ainda, ou status sem --branch. */
  cabeca: string | null;
  servidor: string | null;
  temCommit: boolean;
  puxar: number;
  enviar: number;
  mudancas: MudancaInterna[];
  cortado: boolean;
  /** Os caminhos (da raiz) que o Windows não aceita, de todo o status, dentro ou fora da pasta do projeto. */
  invalidos: string[];
}
/** Uma linha "u" do status: o arquivo em conflito, a partir da raiz do repositório. */
export interface LinhaConflito { caminho: string; xy: string; submodulo: boolean }
/** O que o app sabe de um arquivo em conflito desde que o viu pela primeira vez nesta junção. */
interface Classe { tipo?: TipoConflito; apagou?: 'seu' | 'chega' }

/** `n` campos separados por espaço e o resto (o caminho, que pode ter espaços). */
function campos(linha: string, n: number): string[] | null {
  const partes: string[] = [];
  let i = 0;
  for (let k = 0; k < n; k++) {
    const j = linha.indexOf(' ', i);
    if (j < 0) return null;
    partes.push(linha.slice(i, j));
    i = j + 1;
  }
  partes.push(linha.slice(i));
  return partes;
}

/**
 * `git status --porcelain=v2 --branch -z`: caminhos a partir da raiz do repositório; ficam os da pasta do projeto, a partir dela.
 * Um caminho aparece uma vez só. Com "/" no fim, é outro repositório dentro da pasta; apagado no índice e novo na pasta, foi
 * tirado do git (git rm --cached): os dois ficam fixos, fora do commit. Nome que o Windows não aceita (de qualquer pasta) fica de
 * fora, em `invalidos`.
 */
export function interpretarStatus(texto: string, prefixo: string): Status & { conflitos: LinhaConflito[] } {
  const s: Status & { conflitos: LinhaConflito[] } = {
    ramo: null, cabeca: null, servidor: null, temCommit: true, puxar: 0, enviar: 0, mudancas: [], cortado: false, invalidos: [], conflitos: [],
  };
  const vistos = new Map<string, MudancaInterna>();
  const invalidos = new Set<string>();
  const daPasta = (c: string): string | null => (c.startsWith(prefixo) && c.length > prefixo.length ? c.slice(prefixo.length) : null);
  const por = (bruto: string | undefined, marca: MarcaMudanca, o: { naoAcompanhado?: boolean; parcial?: boolean } = {}): void => {
    if (bruto === undefined) return;
    const deRaiz = bruto.endsWith('/') ? bruto.slice(0, -1) : bruto;
    if (partesDoCaminho(deRaiz) === null) { invalidos.add(deRaiz); return; }
    let c = daPasta(bruto);
    if (c === null) return;
    let fixo: MudancaFixa | undefined;
    if (c.endsWith('/')) {
      c = c.slice(0, -1);
      fixo = 'repositorio';
    }
    const antes = vistos.get(c);
    if (antes) {
      if ((antes.marca === 'D' && !antes.naoAcompanhado && o.naoAcompanhado) || (marca === 'D' && !o.naoAcompanhado && antes.naoAcompanhado)) {
        antes.marca = 'D';
        antes.naoAcompanhado = false;
        antes.fixo = 'tirado';
        delete antes.parcial;
      }
      return;
    }
    if (s.mudancas.length >= MAX_MUDANCAS) { s.cortado = true; return; }
    const m: MudancaInterna = { caminho: c, marca, naoAcompanhado: Boolean(o.naoAcompanhado) };
    if (o.parcial) m.parcial = true;
    if (fixo) m.fixo = fixo;
    s.mudancas.push(m);
    vistos.set(c, m);
  };
  const registros = texto.split('\0');
  for (let i = 0; i < registros.length; i++) {
    const r = registros[i]!;
    if (r.startsWith('# ')) {
      const [chave, ...resto] = r.slice(2).split(' ');
      const valor = resto.join(' ');
      if (chave === 'branch.oid') { s.temCommit = valor !== '(initial)'; s.cabeca = s.temCommit && /^[0-9a-f]{40,64}$/.test(valor) ? valor : null; }
      else if (chave === 'branch.head') s.ramo = valor === '(detached)' ? null : valor;
      else if (chave === 'branch.upstream') s.servidor = valor;
      else if (chave === 'branch.ab') {
        const m = /^\+(\d+) -(\d+)$/.exec(valor);
        if (m) { s.enviar = Number(m[1]); s.puxar = Number(m[2]); }
      }
    } else if (r.startsWith('? ')) {
      por(r.slice(2), 'A', { naoAcompanhado: true });
    } else if (r.startsWith('1 ')) {
      const f = campos(r, 8);
      if (!f) continue;
      const [x, y] = [f[1]![0], f[1]![1]];
      if (x === 'A' && y === 'D') { // novo no índice e apagado da pasta: nada em relação ao commit (mas o nome conta)
        if (partesDoCaminho(f[8]) === null) invalidos.add(f[8]!);
        continue;
      }
      por(f[8], x === 'D' || y === 'D' ? 'D' : x === 'A' ? 'A' : 'M', { parcial: x !== '.' && y !== '.' });
    } else if (r.startsWith('2 ')) {
      const f = campos(r, 9);
      const origem = registros[++i];
      if (!f) continue;
      if (f[1]![1] !== 'D') por(f[9], 'A', { parcial: f[1]![1] !== '.' });
      if (f[1]![0] === 'R') por(origem, 'D'); // renomeado: o nome antigo sai
    } else if (r.startsWith('u ')) {
      const f = campos(r, 10);
      if (!f) continue;
      if (partesDoCaminho(f[10]) === null) invalidos.add(f[10]!);
      s.conflitos.push({ caminho: f[10]!, xy: f[1]!, submodulo: f[2]!.startsWith('S') });
    }
  }
  s.invalidos = [...invalidos];
  return s;
}

/** Os nomes que o Windows não aceita na saída de `git ls-tree -r -z --name-only` (GIT.arvoreHead). */
export function nomesInvalidos(saida: string): string[] {
  return saida.split('\0').filter((c) => c !== '' && partesDoCaminho(c) === null);
}

/** O ramo da primeira linha da mensagem que o git preparou para a junção. */
export function ramoQueChega(mensagem: string, servidor: string | null): string | null {
  const m = /^Merge (?:remote-tracking )?(?:branch|tag|commit) '([^']+)'( of )?/.exec(mensagem.split(/\r?\n/)[0] ?? '');
  if (!m) return null;
  return m[2] && servidor ? servidor : m[1]!;
}

/** Os commits que ficaram para trás ao sair de fora de um ramo (o aviso do git switch): quantos e o mais recente. */
export function commitsParaTras(aviso: string): { quantos: number; commit: string | null } | null {
  const m = /you are leaving (\d+) commits? behind/i.exec(aviso);
  if (!m) return null;
  return { quantos: Number(m[1]), commit: /^\s+([0-9a-f]{7,64}) /m.exec(aviso.slice(m.index))?.[1] ?? null };
}

const FECHA_ASPA: Readonly<Record<string, string>> = { '"': '"', "'": "'", '`': '`', '“': '”' };
/**
 * A primeira e a última aspa são um par em volta do texto inteiro? Em `"Salvar" vira "Gravar"` não: a primeira fecha no meio. A
 * que abre e fecha com o mesmo sinal abre quando vem depois de um espaço ou sinal e colada na palavra; o apóstrofo dentro de
 * uma palavra (d'água) não conta.
 */
function aspasEmVolta(t: string): boolean {
  const fecha = FECHA_ASPA[t[0] ?? ''];
  if (t.length < 2 || t.at(-1) !== fecha) return false;
  let abertas = 1;
  for (let i = 1; i < t.length - 1 && abertas > 0; i++) {
    const [antes, c, depois] = [t[i - 1]!, t[i]!, t[i + 1]!];
    if ((c !== t[0] && c !== fecha) || (c === "'" && /^[\p{L}\p{N}]{2}$/u.test(antes + depois))) continue;
    const abre = t[0] === fecha ? /[\s([{<=/:"'`—–-]/.test(antes) && !/[\s.,;:!?)\]}]/.test(depois) : c !== fecha;
    abertas += abre ? 1 : -1;
  }
  return abertas === 1;
}

/** O que a IA devolveu, sem cercas de código nem aspas em volta. */
export function limparSugestao(texto: string): string {
  let t = texto.trim();
  const cerca = /^```[^\n]*\n([\s\S]*?)\n?```$/.exec(t);
  if (cerca) t = cerca[1]!.trim();
  if (aspasEmVolta(t)) t = t.slice(1, -1).trim();
  return t.slice(0, MAX_MENSAGEM);
}

/** O começo do arquivo (até `limite` bytes); null: não existe, saiu da pasta ou não deu para ler. */
async function lerInicio(raiz: string, relativo: string, limite: number): Promise<Buffer | null> {
  try {
    const r = await resolverNoProjeto(raiz, relativo);
    if (!r.ok) return null;
    const f = await open(r.caminho, 'r');
    try {
      const buffer = Buffer.alloc(Math.min((await f.stat()).size, limite));
      const { bytesRead } = await f.read(buffer, 0, buffer.length, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      await f.close();
    }
  } catch {
    return null;
  }
}

const nomeDoArquivo = (caminho: string): string => caminho.slice(caminho.lastIndexOf('/') + 1);
const ehIni = (caminho: string): boolean => /\.ini$/i.test(caminho);
const omitido = (caminho: string): string => `Arquivo ${caminho}: conteúdo omitido (pode ter senha).\n`;

export function criarServicoGit(d: DepsServicoGit): ServicoGit {
  const filas = new Map<number, Promise<unknown>>();
  /**
   * Por repositório (pela raiz: dois projetos podem ser pastas do mesmo), os arquivos que tiveram conflito na junção em andamento
   * (continuam na lista depois do git add), com o tipo de cada um.
   */
  const lembrados = new Map<string, { cabeca: string; arquivos: Map<string, Classe> }>();
  /** Por repositório: os nomes que o Windows não aceita no commit do HEAD (um commit não muda; a lista dele também não). */
  const invalidosDoHead = new Map<string, { cabeca: string; nomes: string[] }>();
  const sugerindo = new Set<number>();
  /** Os projetos cuja pergunta já foi à IA, e os que pediram para parar. */
  const perguntando = new Set<number>();
  const canceladas = new Set<number>();

  /** O puxar ou o enviar de cada projeto que está na rede: dá para cancelar. */
  const naRede = new Map<number, AbortController>();

  /** Uma operação por vez em cada projeto: a próxima espera a anterior terminar, dê certo ou não. */
  function naFila<T>(id: number, f: () => Promise<Resp<T>>): Promise<Resp<T>> {
    const antes = filas.get(id) ?? Promise.resolve();
    const esta = antes.then(f, f).catch((e: unknown): Resp<T> => {
      if (e instanceof Recusa) return e.resposta;
      return { ok: false, erro: 'Não deu para falar com o git deste projeto.' };
    });
    filas.set(id, esta);
    void esta.then(() => { if (filas.get(id) === esta) filas.delete(id); });
    return esta;
  }

  /**
   * Comandos que mudam o repositório e ainda rodam: os do tempo limite de escrita. Buscar do servidor não conta: roda sozinho quando o
   * painel abre e pode esperar minutos por um servidor que não responde. Cortado, não mexe nos arquivos nem nos commits da pessoa, mas, no
   * instante em que grava os ramos do servidor, pode deixar travas (.lock) que fazem a busca seguinte falhar.
   */
  let gravacoes = 0;
  const git = async (args: string[], c: Contexto, o: OpcoesRodar = {}, pasta = c.pasta): Promise<RespostaGit> => {
    const grava = o.tempoMs === TEMPO_ESCRITA_MS;
    if (grava) gravacoes++;
    try { return await c.rodar(args, pasta, o); } finally { if (grava) gravacoes--; }
  };

  /** null: a pasta não é de um repositório git. */
  async function abrir(id: number): Promise<Contexto | null> {
    const rodar = d.rodar();
    if (!rodar) recusar(SEM_GIT);
    const bruta = Number.isSafeInteger(id) ? d.pastaDoProjeto(id) : null;
    if (bruta === null) recusar('Projeto não encontrado.');
    const pasta = await raizReal(bruta!);
    if (!pasta) recusar('A pasta do projeto não existe mais.');
    const r = await rodar!(GIT.raiz(), pasta!, { tempoMs: TEMPO_LEITURA_MS });
    if (!r.ok) {
      if (/not a git repository|must be run in a work tree/i.test(r.erro)) return null;
      falhou('estado', r);
    }
    const [topo = '', prefixo = ''] = r.saida.split(/\r?\n/);
    if (!topo) return null; // dentro da pasta .git
    return { id, pasta: pasta!, topo: path.resolve(topo), prefixo: prefixo.trim(), rodar: rodar! };
  }
  async function abrirRepo(id: number): Promise<Contexto> {
    const c = await abrir(id);
    if (!c) recusar('Esta pasta não é um repositório git.');
    return c!;
  }

  async function lerStatus(c: Contexto): Promise<Status> {
    const r = await git(GIT.status(), c);
    if (!r.ok) falhou('estado', r);
    return interpretarStatus(r.saida, c.prefixo);
  }

  async function ondeEsta(c: Contexto): Promise<{ commit: string; arvore: string; ramo: string } | null> {
    const r = await git(GIT.ondeEsta(), c);
    const [commit = '', arvore = '', ramo = ''] = r.saida.split(/\r?\n/);
    return r.ok && ramo !== '' ? { commit, arvore, ramo } : null;
  }

  async function juntando(c: Contexto): Promise<string | null> {
    const r = await git(GIT.juntando(), c);
    return r.ok ? r.saida.trim() : null;
  }

  async function lerRemotos(c: Contexto): Promise<string[]> {
    const r = await git(GIT.remotos(), c);
    if (!r.ok) falhou('estado', r); // não é "sem servidor"
    return r.saida.split(/\r?\n/).map((x) => x.trim()).filter((x) => x && !x.startsWith('-')).sort();
  }

  /** Com marca de conflito no começo de alguma linha. Arquivo que sumiu não tem marca. */
  async function temMarcas(c: Contexto, relativo: string): Promise<boolean> {
    let caminho: string;
    try {
      const r = await resolverNoProjeto(c.pasta, relativo);
      if (!r.ok) return false;
      caminho = r.caminho;
    } catch {
      return true; // não deu para ler: na dúvida, continua com conflito
    }
    try {
      const f = await open(caminho, 'r');
      try {
        const buffer = Buffer.alloc(Math.min((await f.stat()).size, LIMITE_LEITURA_CONFLITO));
        const { bytesRead } = await f.read(buffer, 0, buffer.length, 0);
        return MARCA_CONFLITO.test(buffer.subarray(0, bytesRead).toString('latin1'));
      } finally {
        await f.close();
      }
    } catch {
      return true;
    }
  }

  /**
   * O tipo do conflito, decidido na primeira vez que o app o vê e guardado até o fim da junção. Texto com marcas é o de sempre;
   * sem marcas (binário, ou alguém já as tirou sem git add), só fica pronto quando sai do conflito: o app nunca escolhe um lado
   * por conta própria.
   */
  async function classificar(raiz: string | null, l: LinhaConflito): Promise<Classe> {
    if (l.submodulo) return { tipo: 'submodulo' };
    if (l.xy === 'UD') return { tipo: 'apagado', apagou: 'chega' };
    if (l.xy === 'DU') return { tipo: 'apagado', apagou: 'seu' };
    if (l.xy !== 'UU' && l.xy !== 'AA') return { tipo: 'outro' };
    const inicio = raiz ? await lerInicio(raiz, l.caminho, LIMITE_LEITURA_CONFLITO) : null;
    if (inicio && MARCA_CONFLITO.test(inicio.toString('latin1'))) return {};
    return { tipo: inicio && inicio.subarray(0, INICIO_BINARIO).includes(0) ? 'binario' : 'semMarcas' };
  }

  async function lerJuncao(c: Contexto, cabeca: string, servidor: string | null): Promise<EstadoGit['juncao']> {
    const r = await git(GIT.statusRepo(), c);
    if (!r.ok) falhou('estado', r);
    const agora = interpretarStatus(r.saida, '').conflitos;
    const emConflito = new Set(agora.map((x) => x.caminho));
    let guardados = lembrados.get(c.topo);
    if (guardados?.cabeca !== cabeca) {
      guardados = { cabeca, arquivos: new Map() };
      lembrados.set(c.topo, guardados);
    }
    const novos = agora.filter((x) => !guardados!.arquivos.has(x.caminho));
    const raiz = novos.length > 0 ? await raizReal(c.topo) : null;
    for (const x of novos) guardados.arquivos.set(x.caminho, await classificar(raiz, x));
    const conflitos: ArquivoConflito[] = [];
    for (const [deRaiz, classe] of [...guardados.arquivos].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      const dentro = deRaiz.startsWith(c.prefixo);
      const caminho = dentro ? deRaiz.slice(c.prefixo.length) : deRaiz;
      const pronto = !classe.tipo && dentro ? !(await temMarcas(c, caminho)) : !emConflito.has(deRaiz);
      const a: ArquivoConflito = { caminho, pronto };
      if (classe.tipo) a.tipo = classe.tipo;
      if (classe.apagou) a.apagou = classe.apagou;
      if (!dentro) a.fora = true;
      conflitos.push(a);
    }
    let chega: string | null = null;
    const m = await git(GIT.mensagemDaJuncao(), c);
    if (m.ok) {
      try {
        const texto = await readFile(path.resolve(c.pasta, m.saida.trim()), 'utf8');
        chega = ramoQueChega(texto.slice(0, 4096), servidor);
      } catch { /* sem a mensagem, fica o nome genérico */ }
    }
    return { chega: chega ?? 'o outro ramo', conflitos };
  }

  /**
   * Os nomes que o Windows não aceita no commit `cabeca` (git ls-tree uma vez por commit e por repositório). null: não deu para
   * conferir (clone parcial, tempo esgotado): "desconhecido" nunca vale como "sem nomes inválidos", e a falha não fica guardada.
   */
  async function invalidosNoCommit(c: Contexto, cabeca: string | null): Promise<string[] | null> {
    if (!cabeca) return [];
    const guardado = invalidosDoHead.get(c.topo);
    if (guardado?.cabeca === cabeca) return guardado.nomes;
    const r = await git(GIT.arvore(cabeca), c);
    if (!r.ok) return null;
    const nomes = nomesInvalidos(r.saida);
    invalidosDoHead.set(c.topo, { cabeca, nomes });
    return nomes;
  }

  async function lerEstado(c: Contexto): Promise<{ estado: EstadoGit; status: Status }> {
    const status = await lerStatus(c);
    const remotos = await lerRemotos(c);
    const cabeca = await juntando(c);
    if (cabeca === null) lembrados.delete(c.topo);
    const juncao = cabeca === null ? null : await lerJuncao(c, cabeca, status.servidor);
    // Os do HEAD (do repositório inteiro) e os mudados na pasta do projeto. Os mudados fora dela, só o commit confere (statusRepo).
    const doHead = await invalidosNoCommit(c, status.cabeca);
    const invalidos = new Set([...status.invalidos, ...(doHead ?? [])]);
    const estado: EstadoGit = {
      repositorio: true, ramo: status.ramo, servidor: status.servidor, temRemoto: remotos.length > 0, remotos,
      puxar: status.puxar, enviar: status.enviar, mudancas: status.mudancas.map(({ naoAcompanhado: _, ...m }) => m),
      cortado: status.cortado, recusados: invalidos.size, juncao,
    };
    if (doHead === null) estado.nomesNaoConferidos = true;
    return { estado, status };
  }

  /** Alguma mudança sem commit no repositório inteiro (inclusive arquivo novo). */
  async function temMudancas(c: Contexto): Promise<boolean> {
    const r = await git(GIT.statusRepo(), c);
    if (!r.ok) falhou('estado', r);
    return r.saida.length > 0;
  }

  async function lerRamos(c: Contexto): Promise<ListaRamos & { remotoDe: Map<string, { remoto: string; ref: string }> }> {
    const r = await git(GIT.ramos(), c);
    if (!r.ok) falhou('ramos', r);
    const status = await lerStatus(c);
    const locais: string[] = [];
    const remotos: string[] = [];
    const remotoDe = new Map<string, { remoto: string; ref: string }>();
    for (const linha of r.saida.split('\n')) {
      const [ref = '', remoto = '', refRemota = ''] = linha.split('\0');
      if (ref.startsWith('refs/heads/')) {
        const nome = ref.slice('refs/heads/'.length);
        locais.push(nome);
        if (remoto && refRemota) remotoDe.set(nome, { remoto, ref: refRemota });
      } else if (ref.startsWith('refs/remotes/') && !ref.endsWith('/HEAD')) {
        remotos.push(ref.slice('refs/remotes/'.length));
      }
    }
    const soNoServidor = remotos.filter((x) => !locais.includes(x.slice(x.indexOf('/') + 1)));
    return { atual: status.ramo, locais, remotos, soNoServidor, remotoDe };
  }

  /** Muda arquivos ou o ramo: o painel Arquivos relê as marcas. */
  function mudou(id: number): void {
    try { d.aoMudar?.(id); } catch { /* o aviso é só para a tela */ }
  }
  function avisarRede(id: number, operacao: OperacaoDeRede | null): void {
    try { d.aoMudarRede?.(id, operacao); } catch { /* o aviso é só para a tela */ }
  }
  /** Um comando de rede que a pessoa pode cancelar. Depois de cancelado, só vale o envio que já tinha chegado ao servidor. */
  async function pelaRede(c: Contexto, operacao: OperacaoDeRede, args: string[], o: OpcoesRodar, pasta?: string): Promise<RespostaGit> {
    const parada = new AbortController();
    naRede.set(c.id, parada);
    avisarRede(c.id, operacao);
    try {
      const r = await git(args, c, { ...o, sinal: parada.signal }, pasta);
      if (parada.signal.aborted && !(operacao === 'enviar' && r.ok)) {
        throw new Recusa({ ok: false, erro: REDE_CANCELADA[operacao], codigo: 'cancelado' });
      }
      return r;
    } finally {
      naRede.delete(c.id);
      avisarRede(c.id, null);
    }
  }

  /**
   * O `git pull` em duas partes: baixar (dá para cancelar, e nenhum arquivo muda) e juntar (grava os arquivos, e nunca se cancela).
   * São os mesmos passos do `git pull`, com o mesmo resultado (test/git-puxar.test.ts compara os dois). Onde o git pull faz algo a
   * mais, vale ele, inteiro e sem cancelar: sem commit ainda, índice com conflito, opção da pessoa que só ele lê, nada ou mais de um
   * ramo para juntar, ramo do servidor gravado direto no daqui. `divergiu`: só avançar não dá, e nada foi feito.
   * Se o ramo mudou durante a busca (a pessoa ou uma IA, num terminal), recusa: a junção seria no ramo errado.
   */
  async function baixarEJuntar(c: Contexto, juntar: boolean, temCommit: boolean): Promise<RespostaGit & { divergiu?: boolean }> {
    const args = juntar ? GIT.puxarJuntando() : GIT.puxar();
    const inteiro = async (antes = ''): Promise<RespostaGit> => {
      const r = await git(args, c, { tempoMs: TEMPO_ESCRITA_MS });
      return { ...r, erro: antes + r.erro };
    };
    if (!temCommit) return inteiro();
    const conflitos = await git(GIT.conflitosNoIndice(), c, {}, c.topo);
    if (!conflitos.ok || conflitos.saida !== '') return inteiro();
    const opcoes = await git(GIT.opcoesDoPuxar(), c);
    // sem nenhuma, o git sai com 1
    if (!opcoes.ok && opcoes.codigo !== 1) return inteiro();
    const pedeInteiro = (x: string): boolean => x !== '' && (OPCOES_DA_MENSAGEM.test(x) ? juntar : !OPCOES_CONHECIDAS.includes(x));
    if (opcoes.saida.split(/\r?\n/).some(pedeInteiro)) return inteiro();
    const onde = await git(GIT.ondeBaixou(), c, {}, c.topo);
    const antes = await ondeEsta(c);
    if (!onde.ok || !antes) return inteiro();
    // Logo depois da busca, e de novo na hora de juntar. Um commit novo com os mesmos arquivos (vazio, ou só a mensagem trocada) não
    // impede, como no git pull.
    const mesmoRamo = async (): Promise<string> => {
      const agora = await ondeEsta(c);
      if (agora?.ramo === antes.ramo && agora.arvore === antes.arvore) return agora.commit;
      mudou(c.id);
      return recusar(RAMO_MUDOU);
    };
    // Da raiz e com o nome da ação, como o git pull: os ganchos e o histórico do ramo (reflog) veem o mesmo.
    const env = { GIT_REFLOG_ACTION: args.join(' ') };
    const b = await pelaRede(c, 'puxar', GIT.baixar(), { tempoMs: TEMPO_ESCRITA_MS, env }, c.topo);
    if (!b.ok && !/refusing to fetch into/i.test(b.erro)) return b;
    const baixado = await readFile(path.resolve(c.topo, onde.saida.trim()), 'utf8').catch(() => ''); // já: outro git pode reescrevê-lo
    const agora = await mesmoRamo();
    if (!b.ok) return inteiro();
    const [chegou, ...outros] = [...baixado.matchAll(PARA_JUNTAR)].map((x) => x[1]!);
    if (chegou === undefined || outros.length > 0) return inteiro(b.erro);
    const juntarOQueChegou = async (comando: string[]): Promise<RespostaGit> => {
      await mesmoRamo();
      const j = await git(comando, c, { tempoMs: TEMPO_ESCRITA_MS, env }, c.topo);
      return { ...j, erro: b.erro + j.erro };
    };
    // Como o git pull: só avançar dá ou não pelo commit de antes da busca; juntar é com o de agora. Sem um dos lados, é só avançar
    // (ou já está em dia).
    const daqui = juntar ? agora : antes.commit;
    const [soDaqui, soDeLa] = [await git(GIT.soDeUm(daqui, chegou), c), await git(GIT.soDeUm(chegou, daqui), c)];
    if (!soDaqui.ok || !soDeLa.ok) return inteiro(b.erro);
    if (soDaqui.saida === '' || soDeLa.saida === '') return juntarOQueChegou(GIT.avancar(chegou));
    if (!juntar) { await mesmoRamo(); return { ...b, divergiu: true }; }
    return comTemporaria(async (tmp) => {
      const [lista, mensagem] = [path.join(tmp, 'chegou'), path.join(tmp, 'mensagem')];
      await writeFile(lista, baixado);
      const m = await git(GIT.mensagemDoPuxar(lista), c, {}, c.topo);
      if (!m.ok) return inteiro(b.erro);
      await writeFile(mensagem, m.saida.replace(/\r?\n$/, '')); // o git põe a quebra do fim; com duas, sobraria uma linha no conflito
      return juntarOQueChegou(GIT.juntarBaixado(mensagem, chegou));
    });
  }

  async function feito(c: Contexto, aviso: string | null): Promise<Resp<Feito>> {
    mudou(c.id);
    return ok({ estado: (await lerEstado(c)).estado, aviso });
  }

  /** Caminhos da tela: válidos, sem repetir, todos na lista de mudanças de agora e nenhum fixo (esses vão pelo terminal). */
  function conferirCaminhos(bruto: unknown, mudancas: readonly MudancaInterna[]): MudancaInterna[] {
    if (!Array.isArray(bruto) || bruto.length === 0) recusar('Marque o que vai no commit.');
    const lista = bruto as unknown[];
    if (lista.length > MAX_MUDANCAS) recusar('Arquivos demais de uma vez.');
    const porCaminho = new Map(mudancas.map((m) => [m.caminho, m]));
    const vistos = new Set<string>();
    const escolhidas: MudancaInterna[] = [];
    for (const c of lista) {
      if (typeof c !== 'string' || partesDoCaminho(c) === null || vistos.has(c)) recusar('Caminho inválido.');
      const m = porCaminho.get(c as string);
      if (!m) recusar('A lista de mudanças mudou. Confira e tente de novo.');
      if (m!.fixo) recusar(`${m!.caminho} não vai pelo painel Commit. Faça este pelo terminal.`);
      vistos.add(c as string);
      escolhidas.push(m!);
    }
    return escolhidas;
  }

  /** Uma pasta temporária só desta operação, apagada no fim. */
  async function comTemporaria<T>(f: (pasta: string) => Promise<T>): Promise<T> {
    const pasta = await mkdtemp(path.join(tmpdir(), 'terminal-ia-git-'));
    try {
      return await f(pasta);
    } finally {
      await rm(pasta, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    }
  }

  // ---- o que a tela pede

  const estado = (id: number): Promise<Resp<EstadoRepo>> => naFila(id, async () => {
    if (!d.rodar()) return ok({ repositorio: false });
    const c = await abrir(id);
    return ok(c ? (await lerEstado(c)).estado : { repositorio: false });
  });

  const buscar = (id: number): Promise<Resp<EstadoRepo>> => naFila(id, async () => {
    const c = await abrirRepo(id);
    const r = await git(GIT.buscar(), c, { tempoMs: TEMPO_REDE_MS });
    if (!r.ok) falhou('buscar', r);
    return ok((await lerEstado(c)).estado);
  });

  const puxar = (id: number, juntar: boolean): Promise<Resp<Puxado>> => naFila<Puxado>(id, async () => {
    const c = await abrirRepo(id);
    const { estado: antes, status } = await lerEstado(c);
    if (antes.juncao) recusar(EM_JUNCAO);
    if (!antes.servidor) recusar('Este ramo ainda não está no servidor: não há de onde puxar.');
    if (juntar && await temMudancas(c)) recusar(`${SUJO} juntar com o servidor.`);
    const r = await baixarEJuntar(c, juntar, status.temCommit);
    if (r.divergiu || (!r.ok && !juntar && /Not possible to fast-forward|Diverging branches/i.test(r.erro))) {
      return ok({ estado: (await lerEstado(c)).estado, aviso: null, divergiu: true });
    }
    if (!r.ok) {
      if (juntar && await juntando(c) !== null) { mudou(id); return ok({ estado: (await lerEstado(c)).estado, aviso: null, divergiu: false }); }
      falhou('puxar', r);
    }
    const emDia = /Already up.to.date/i.test(r.saida);
    const f = await feito(c, emDia ? 'Já está em dia com o servidor.' : juntar ? 'O servidor foi juntado ao seu ramo.' : 'Puxado do servidor.');
    return f.ok ? ok({ ...f.dados, divergiu: false }) : f;
  });

  const enviar = (id: number): Promise<Resp<Feito>> => naFila(id, async () => {
    const c = await abrirRepo(id);
    const { estado: e } = await lerEstado(c);
    if (e.juncao) recusar(EM_JUNCAO);
    if (!e.ramo) recusar('Fora de um ramo não há o que enviar.');
    if (!e.servidor) recusar('Este ramo ainda não está no servidor. Publique-o antes.');
    if (e.enviar === 0) return ok({ estado: e, aviso: 'Não há commits para enviar.' });
    const par = (await lerRamos(c)).remotoDe.get(e.ramo!);
    if (!par || par.remoto === '.' || par.remoto.startsWith('-') || !par.ref.startsWith('refs/heads/')) {
      recusar('O par deste ramo não é um ramo do servidor. Envie pelo git.');
    }
    const r = await pelaRede(c, 'enviar', GIT.enviar(par!.remoto, e.ramo!, par!.ref), { tempoMs: TEMPO_ESCRITA_MS });
    if (!r.ok) falhou('enviar', r);
    return feito(c, `${textoCommits(e.enviar)} para ${e.servidor}.`);
  });

  const publicar = (id: number, remoto: unknown): Promise<Resp<Feito>> => naFila(id, async () => {
    if (!nomeDeRefAceito(remoto)) recusar('Servidor inválido.');
    const c = await abrirRepo(id);
    const { estado: e } = await lerEstado(c);
    if (e.juncao) recusar(EM_JUNCAO);
    if (!e.ramo) recusar('Fora de um ramo não há o que publicar.');
    if (e.servidor) recusar('Este ramo já está no servidor.');
    if (e.remotos.length === 0) recusar('O projeto não tem servidor configurado.');
    if (!e.remotos.includes(remoto as string)) recusar(`O projeto não tem um servidor chamado ${remoto as string}.`);
    const p = await pelaRede(c, 'enviar', GIT.publicar(remoto as string, e.ramo!), { tempoMs: TEMPO_ESCRITA_MS });
    if (!p.ok) falhou('publicar', p);
    return feito(c, `Ramo ${e.ramo} publicado em ${remoto as string}.`);
  });

  // Fora da fila: a operação a cancelar está nela.
  const cancelar = async (id: number): Promise<Resp<null>> => { naRede.get(id)?.abort(); return ok(null); };

  const commit = (id: number, mensagem: unknown, caminhos: unknown): Promise<Resp<Feito>> => naFila(id, async () => {
    if (typeof mensagem !== 'string' || mensagem.length > MAX_MENSAGEM) recusar('Mensagem inválida.');
    if ((mensagem as string).trim() === '') recusar('Escreva a mensagem do commit.');
    const c = await abrirRepo(id);
    const { estado: e, status } = await lerEstado(c);
    if (e.juncao) recusar('No meio de uma junção, o commit é o de concluir a junção.');
    if (!e.ramo) recusar(FORA_DE_RAMO);
    // O commit com caminhos refaz o índice a partir do HEAD; o git do Windows não aceita esses nomes e os grava como apagados.
    // Por isso conta o repositório inteiro: o status de tudo (o índice) e os nomes do HEAD.
    const doRepo = await git(GIT.statusRepo(), c);
    if (!doRepo.ok) falhou('estado', doRepo);
    const doHead = await invalidosNoCommit(c, status.cabeca);
    const invalidos = new Set([...interpretarStatus(doRepo.saida, '').invalidos, ...(doHead ?? [])]);
    if (invalidos.size > 0) recusar(textoNomesInvalidos(invalidos.size));
    if (doHead === null) recusar(TEXTO_NOMES_NAO_CONFERIDOS);
    const escolhidas = conferirCaminhos(caminhos, status.mudancas);
    await comTemporaria(async (tmp) => {
      const arquivoMensagem = path.join(tmp, 'mensagem.txt');
      const arquivoCaminhos = path.join(tmp, 'caminhos.txt');
      const texto = mensagem as string;
      await writeFile(arquivoMensagem, texto.endsWith('\n') ? texto : `${texto}\n`, 'utf8');
      // O commit com caminhos leva o que está na pasta (alterado e apagado); só o arquivo novo precisa ser apresentado ao git.
      const novos = escolhidas.filter((m) => m.naoAcompanhado);
      if (novos.length > 0) {
        await writeFile(arquivoCaminhos, `${novos.map((m) => m.caminho).join('\0')}\0`, 'utf8');
        const a = await git(GIT.adicionar(arquivoCaminhos), c, { tempoMs: TEMPO_ESCRITA_MS });
        if (!a.ok) falhou('commit', a);
      }
      await writeFile(arquivoCaminhos, `${escolhidas.map((m) => m.caminho).join('\0')}\0`, 'utf8');
      const r = await git(GIT.commit(arquivoMensagem, arquivoCaminhos), c, { tempoMs: TEMPO_ESCRITA_MS });
      if (!r.ok) { mudou(id); falhou('commit', r); }
    });
    return feito(c, `Commit feito: ${textoArquivos(escolhidas.length)}.`);
  });

  const ramos = (id: number): Promise<Resp<ListaRamos>> => naFila(id, async () => {
    const { atual, locais, remotos, soNoServidor } = await lerRamos(await abrirRepo(id));
    return ok({ atual, locais, remotos, soNoServidor });
  });

  const trocar = (id: number, ramo: unknown): Promise<Resp<Feito>> => naFila(id, async () => {
    if (!nomeDeRefAceito(ramo)) recusar('Ramo inválido.');
    const c = await abrirRepo(id);
    const l = await lerRamos(c);
    const nome = ramo as string;
    if (nome === l.atual) return ok({ estado: (await lerEstado(c)).estado, aviso: `Você já está no ramo ${nome}.` });
    const args = l.locais.includes(nome) ? GIT.trocar(nome) : l.soNoServidor.includes(nome) ? GIT.trocarParaRemoto(nome) : null;
    if (!args) recusar('Ramo não encontrado.');
    if (await juntando(c) !== null) recusar(EM_JUNCAO);
    if (await temMudancas(c)) recusar(`${SUJO} trocar de ramo.`);
    const r = await git(args!, c, { tempoMs: TEMPO_ESCRITA_MS });
    if (!r.ok) falhou('trocar', r);
    const e = await feito(c, null);
    if (!e.ok || !e.dados.estado.repositorio) return e;
    e.dados.aviso = `Agora no ramo ${e.dados.estado.ramo ?? nome}.`;
    // Saiu de fora de um ramo deixando commits que nenhum ramo guarda: o git avisa uma vez só, e o app repete o aviso.
    const atras = commitsParaTras(r.erro);
    if (atras) {
      const quais = atras.quantos === 1 ? '1 commit feito fora de um ramo ficou' : `${atras.quantos} commits feitos fora de um ramo ficaram`;
      const como = atras.commit
        ? ` (${atras.commit}). Para não perdê-lo, crie um ramo nele pelo terminal: git branch nome-do-ramo ${atras.commit}`
        : '. Para não perdê-lo, crie um ramo nele pelo terminal (git branch)';
      e.dados.aviso += ` Atenção: ${quais} para trás${como}.`;
      e.dados.atencao = true;
    }
    return e;
  });

  const criarRamo = (id: number, ramo: unknown): Promise<Resp<Feito>> => naFila(id, async () => {
    if (!nomeDeRefAceito(ramo)) recusar('Esse nome de ramo não vale no git. Evite espaços, "..", "~", "^", ":" e "?".');
    const c = await abrirRepo(id);
    const nome = ramo as string;
    const v = await git(GIT.validarRamo(nome), c);
    if (!v.ok || v.saida.trim() !== nome) recusar('Esse nome de ramo não vale no git. Evite espaços, "..", "~", "^", ":" e "?".');
    if ((await lerRamos(c)).locais.includes(nome)) recusar('Já existe um ramo com esse nome.');
    const r = await git(GIT.criar(nome), c, { tempoMs: TEMPO_ESCRITA_MS });
    if (!r.ok) falhou('criar', r);
    return feito(c, `Ramo ${nome} criado. Você está nele agora.`);
  });

  const juntar = (id: number, ramo: unknown): Promise<Resp<Feito>> => naFila(id, async () => {
    if (!nomeDeRefAceito(ramo)) recusar('Ramo inválido.');
    const c = await abrirRepo(id);
    const l = await lerRamos(c);
    const nome = ramo as string;
    const local = l.locais.includes(nome);
    if (nome === l.atual || (!local && !l.remotos.includes(nome))) recusar('Ramo não encontrado.');
    if (!l.atual) recusar('Fora de um ramo não há onde juntar.');
    if (await juntando(c) !== null) recusar('Já há uma junção em andamento.');
    if (await temMudancas(c)) recusar(`${SUJO} juntar outro ramo.`);
    // Pelo nome completo (uma etiqueta com o mesmo nome não entra no lugar), com a mensagem que o git escreveria pelo nome curto.
    const ref = local ? `refs/heads/${nome}` : `refs/remotes/${nome}`;
    const mensagem = `Merge ${local ? 'branch' : 'remote-tracking branch'} '${nome}'${SEM_DESTINO.includes(l.atual!) ? '' : ` into ${l.atual!}`}`;
    const r = await git(GIT.juntar(ref, mensagem), c, { tempoMs: TEMPO_ESCRITA_MS });
    if (!r.ok) {
      if (await juntando(c) !== null) return feito(c, null); // parou com conflito: o painel mostra
      falhou('juntar', r);
    }
    return feito(c, /Already up.to.date/i.test(r.saida) ? `Nada para juntar: ${l.atual} já tem tudo de ${nome}.` : `${nome} foi juntado em ${l.atual}.`);
  });

  const desfazerJuncao = (id: number): Promise<Resp<Feito>> => naFila(id, async () => {
    const c = await abrirRepo(id);
    if (await juntando(c) === null) recusar('Não há junção em andamento.');
    const r = await git(GIT.desfazerJuncao(), c, { tempoMs: TEMPO_ESCRITA_MS });
    if (!r.ok) falhou('desfazer', r);
    lembrados.delete(c.topo);
    return feito(c, 'A junção foi desfeita. Tudo voltou a como estava antes dela.');
  });

  /**
   * Os arquivos com marca de conflito no que vai para o commit (git diff --cached --check), a partir da raiz do repositório, com
   * as linhas que o git apontou. O git aponta toda linha que é só 7 sinais iguais (<, =, >) seguidos de espaço ou do fim da linha,
   * em qualquer arquivo do commit: também um título sublinhado com "=======" num arquivo que só o outro ramo tem.
   */
  async function marcasNoIndice(c: Contexto): Promise<Map<string, number[]>> {
    const r = await git(GIT.conferirIndice(), c, { tempoMs: TEMPO_ESCRITA_MS });
    const arquivos = new Map<string, number[]>();
    for (const m of r.saida.matchAll(/^(.+):(\d+): leftover conflict marker\r?$/gm)) {
      const linhas = arquivos.get(m[1]!) ?? [];
      linhas.push(Number(m[2]));
      arquivos.set(m[1]!, linhas);
    }
    // Código 2 com só espaços sobrando no fim da linha não impede; outro erro do git, sim.
    if (!r.ok && r.codigo !== 2) falhou('concluir', r);
    return new Map([...arquivos].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  }
  /** "a.md (linha 4), b.ts (linhas 2 e 9)": até 10 arquivos e 5 linhas de cada. */
  function ondeEstaoAsMarcas(c: Contexto, marcas: Map<string, number[]>): string {
    const lista = (ns: number[]): string => {
      const ate = ns.slice(0, 5).map(String);
      const mais = ns.length > 5 ? [`mais ${ns.length - 5}`] : [];
      const todos = [...ate, ...mais];
      return todos.length === 1 ? todos[0]! : `${todos.slice(0, -1).join(', ')} e ${todos.at(-1)!}`;
    };
    const partes = [...marcas].map(([x, ns]) => `${x.startsWith(c.prefixo) ? x.slice(c.prefixo.length) : x} (${ns.length === 1 ? 'linha' : 'linhas'} ${lista(ns)})`);
    return partes.length > 10 ? `${partes.slice(0, 10).join(', ')} e mais ${partes.length - 10} arquivos` : partes.join(', ');
  }

  const concluirJuncao = (id: number): Promise<Resp<Feito>> => naFila(id, async () => {
    const c = await abrirRepo(id);
    const { estado: e } = await lerEstado(c);
    if (!e.juncao) recusar('Não há junção em andamento.');
    const faltam = e.juncao!.conflitos.filter((x) => !x.pronto).length;
    if (faltam > 0) recusar(`Ainda ${faltam === 1 ? 'há 1 arquivo' : `há ${faltam} arquivos`} com conflito (C). Resolva antes de concluir.`);
    await comTemporaria(async (tmp) => {
      // Só os de texto da pasta do projeto: os outros já saíram do conflito pela escolha (ou pelo terminal).
      const lista = path.join(tmp, 'caminhos.txt');
      const daRaiz = e.juncao!.conflitos.filter((x) => !x.tipo && !x.fora).map((x) => c.prefixo + x.caminho);
      if (daRaiz.length > 0) {
        await writeFile(lista, `${daRaiz.join('\0')}\0`, 'utf8');
        const a = await git(GIT.adicionar(lista), c, { tempoMs: TEMPO_ESCRITA_MS }, c.topo);
        if (!a.ok) falhou('concluir', a);
      }
      const comMarcas = await marcasNoIndice(c);
      if (comMarcas.size > 0) {
        const guardados = lembrados.get(c.topo);
        for (const x of comMarcas.keys()) if (guardados && !guardados.arquivos.has(x)) guardados.arquivos.set(x, {});
        mudou(id);
        recusar(`Ainda há marcas de conflito em ${ondeEstaoAsMarcas(c, comMarcas)}. Tire as marcas e conclua de novo. Se essa linha faz parte `
          + 'do arquivo (por exemplo, um título sublinhado com =======), conclua pelo terminal com git commit.');
      }
      const r = await git(GIT.concluirJuncao(), c, { tempoMs: TEMPO_ESCRITA_MS });
      if (!r.ok) { mudou(id); falhou('concluir', r); }
    });
    lembrados.delete(c.topo);
    return feito(c, `Junção concluída: ${e.juncao!.chega} está em ${e.ramo ?? 'seu ramo'}.`);
  });

  const escolher = (id: number, caminho: unknown, escolha: unknown): Promise<Resp<Feito>> => naFila(id, async () => {
    if (typeof caminho !== 'string' || partesDoCaminho(caminho) === null) recusar('Caminho inválido.');
    if (!ESCOLHAS_CONFLITO.includes(escolha as EscolhaConflito)) recusar('Escolha inválida.');
    const c = await abrirRepo(id);
    const { estado: e } = await lerEstado(c);
    if (!e.juncao) recusar('Não há junção em andamento.');
    const a = e.juncao!.conflitos.find((x) => x.caminho === caminho && !x.fora);
    if (!a) recusar('Esse arquivo não está em conflito.');
    if (a!.pronto) recusar('Esse arquivo já foi resolvido.');
    if (a!.tipo === 'submodulo' || a!.tipo === 'outro') recusar('Este conflito se resolve pelo terminal.');
    if (!a!.tipo || !ESCOLHAS_DO_TIPO[a!.tipo].includes(escolha as EscolhaConflito)) recusar('Essa escolha não vale para este arquivo.');
    const nome = caminho as string;
    const passos = escolha === 'apagar' ? [GIT.apagar(nome)]
      : escolha === 'manter' ? [GIT.marcarResolvido(nome)]
        : [GIT.ficarCom(escolha === 'seu' ? 'ours' : 'theirs', nome), GIT.marcarResolvido(nome)];
    for (const args of passos) {
      const r = await git(args, c, { tempoMs: TEMPO_ESCRITA_MS });
      if (!r.ok) { mudou(id); falhou('escolher', r); }
    }
    const aviso = escolha === 'apagar' ? `${nome} foi apagado.`
      : escolha === 'manter' ? `${nome} fica como está na pasta.`
        : `${nome}: ficou a versão de ${escolha === 'seu' ? e.ramo ?? 'seu ramo' : e.juncao!.chega}.`;
    return feito(c, aviso);
  });

  /** O texto das mudanças marcadas para a IA, até LIMITE_SUGESTAO. Arquivo que parece guardar senha vai só pelo nome. */
  async function textoDasMudancas(c: Contexto, escolhidas: MudancaInterna[], temCommit: boolean): Promise<string> {
    let texto = '';
    let cortou = false;
    const por = (t: string): void => {
      if (cortou) return;
      if (texto.length + t.length > LIMITE_SUGESTAO) {
        texto += t.slice(0, Math.max(0, LIMITE_SUGESTAO - texto.length));
        texto += '\n[… o resto das mudanças foi cortado pelo tamanho]\n';
        cortou = true;
      } else {
        texto += t;
      }
    };
    const secretos = escolhidas.filter((m) => NOME_SECRETO.test(nomeDoArquivo(m.caminho)));
    for (const m of secretos) por(omitido(m.caminho));
    const resto = escolhidas.filter((m) => !secretos.includes(m));
    const doCommit = temCommit ? resto.filter((m) => !m.naoAcompanhado) : [];
    const diferenca = async (ms: MudancaInterna[]): Promise<string> => {
      const r = await git(GIT.diferenca(ms.map((m) => m.caminho)), c, { maxBytes: 8 * 1024 * 1024 });
      if (!r.ok && r.codigo !== null) falhou('sugerir', r);
      return r.ok ? r.saida : '[mudanças grandes demais para mostrar]\n';
    };
    const comuns = doCommit.filter((m) => !ehIni(m.caminho));
    for (let i = 0; i < comuns.length && !cortou; i += 50) por(await diferenca(comuns.slice(i, i + 50)));
    // Um .ini vai sozinho: com senha na versão de antes ou na de agora, só o nome.
    for (const m of doCommit.filter((x) => ehIni(x.caminho))) {
      if (cortou) break;
      const t = await diferenca([m]);
      por(PALAVRA_SECRETA.test(t) ? omitido(m.caminho) : t);
    }
    for (const m of resto.filter((x) => x.naoAcompanhado || !temCommit)) {
      if (cortou) break;
      const parte = await lerInicio(c.pasta, m.caminho, LIMITE_SUGESTAO);
      if (ehIni(m.caminho) && (!parte || PALAVRA_SECRETA.test(parte.toString('utf8')))) { por(omitido(m.caminho)); continue; }
      const conteudo = !parte ? '[não deu para ler]' : parte.includes(0) ? '[arquivo binário]' : parte.toString('utf8');
      por(`Arquivo novo: ${m.caminho}\n${conteudo}\n`);
    }
    return texto;
  }

  const sugerir = async (id: number, caminhos: unknown): Promise<Resp<Sugestao>> => {
    if (!d.perguntarIa) return { ok: false, erro: 'A sugestão pela IA não está disponível.' };
    if (sugerindo.has(id)) return { ok: false, erro: 'Já há uma sugestão em andamento.' };
    sugerindo.add(id);
    canceladas.delete(id);
    try {
      const pedido = await naFila(id, async () => {
        const c = await abrirRepo(id);
        const { estado: e, status } = await lerEstado(c);
        if (e.juncao) recusar('No meio de uma junção, o commit é o de concluir a junção.');
        const escolhidas = conferirCaminhos(caminhos, status.mudancas);
        const recentes = status.temCommit ? await git(GIT.recentes(), c) : null;
        const mudancas = await textoDasMudancas(c, escolhidas, status.temCommit);
        return ok(montarPedidoDeMensagem(escolhidas, recentes?.ok ? recentes.saida : '', mudancas));
      });
      if (canceladas.has(id)) return CANCELADA;
      if (!pedido.ok) return pedido;
      perguntando.add(id);
      const r = await d.perguntarIa(pedido.dados);
      if (canceladas.has(id)) return CANCELADA;
      if (!r.ok) return r;
      const mensagem = limparSugestao(r.dados.texto);
      if (!mensagem) return { ok: false, erro: 'A IA não sugeriu nenhuma mensagem. Tente de novo ou escreva a sua.' };
      return ok({ ia: r.dados.ia, mensagem });
    } finally {
      sugerindo.delete(id);
      perguntando.delete(id);
      canceladas.delete(id);
    }
  };

  /** Só a sugestão deste projeto: a pergunta à IA é uma de cada vez no app inteiro, e a de outro projeto continua. */
  const cancelarSugestao = async (id: number): Promise<Resp<null>> => {
    if (sugerindo.has(id)) {
      canceladas.add(id);
      if (perguntando.has(id)) d.cancelarIa?.();
    }
    return ok(null);
  };

  const pedidoDeResolucao = (id: number): Promise<Resp<string>> => naFila(id, async () => {
    const c = await abrirRepo(id);
    const { estado: e } = await lerEstado(c);
    if (!e.juncao) recusar('Não há junção em andamento.');
    return ok(montarPedidoDeResolucao(e.juncao!.chega, e.ramo, e.juncao!.conflitos));
  });

  return {
    estado, buscar, puxar, enviar, publicar, cancelar, commit, sugerir, cancelarSugestao, ramos, trocar, criarRamo, juntar, desfazerJuncao, concluirJuncao,
    escolher, pedidoDeResolucao, gravando: () => gravacoes > 0,
  };
}

/** O pedido da mensagem do commit: os arquivos marcados, o jeito dos últimos commits e as mudanças (já limitadas). */
export function montarPedidoDeMensagem(escolhidas: readonly Mudanca[], recentes: string, mudancas: string): string {
  const titulos = recentes.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  return [
    'Escreva a mensagem de um commit git para as mudanças abaixo. Responda só com a mensagem, sem comentários, sem aspas e sem',
    'bloco de código: uma primeira linha curta (até 72 caracteres) dizendo o que muda e, se ajudar, uma linha em branco e um',
    'parágrafo curto com o porquê. Escreva a mensagem inteira, o assunto e o corpo, em português do Brasil, mesmo que o diff, os',
    'nomes dos arquivos ou os commits recentes estejam em outro idioma. Dos commits recentes siga só o jeito (por exemplo o',
    'prefixo, se o projeto usa um), nunca o idioma.',
    '',
    ...(titulos.length ? ['Commits recentes do projeto:', ...titulos.map((t) => `- ${t}`), ''] : []),
    'Arquivos do commit (M alterado, A novo, D apagado):',
    ...escolhidas.map((m) => `${m.marca} ${m.caminho}`),
    '',
    'Mudanças:',
    mudancas,
  ].join('\n');
}

/** Como o pedido à IA chama cada tipo de conflito que fica para a pessoa. */
const TIPO_NO_PEDIDO: Record<TipoConflito, string> = {
  binario: 'binário', semMarcas: 'sem marcas de conflito', apagado: 'apagado de um lado', submodulo: 'submódulo', outro: 'conflito de nomes',
};

/**
 * O pedido para a IA resolver os conflitos: uma linha só, sem aspas, %, ! ou quebra (vai como argumento da CLI). A IA cuida dos
 * de texto; os outros (binário, apagado de um lado, submódulo) vão com o tipo, para ela deixar com a pessoa. Nada que desfaz a
 * junção, escolhe um lado à força ou faz commit.
 */
export function montarPedidoDeResolucao(chega: string, ramo: string | null, conflitos: readonly ArquivoConflito[]): string {
  const nome = (r: string | null, outro: string): string => (r && seguroNoComando(r) ? r : outro);
  const lista = (cs: readonly string[]): string => (cs.length > 20 ? `${cs.slice(0, 20).join(', ')} e mais ${cs.length - 20}` : cs.join(', '));
  const pendentes = conflitos.filter((x) => !x.pronto);
  const especiais = pendentes.filter((x) => x.tipo);
  const deTexto = pendentes.length > 0 ? pendentes.filter((x) => !x.tipo).map((x) => x.caminho) : conflitos.filter((x) => !x.tipo).map((x) => x.caminho);
  const seguros = [...deTexto, ...especiais.map((x) => x.caminho)].every(seguroNoComando);
  let t = `Resolva os conflitos da junção de ${nome(chega, 'outro ramo')} em ${nome(ramo, 'o ramo atual')}. `;
  if (!seguros) t += 'Arquivos com conflito: os que o git status mostra como não juntados. ';
  else if (deTexto.length > 0) t += `Arquivos com conflito: ${lista(deTexto)}. `;
  else t += 'Não há arquivo de texto com conflito. ';
  t += 'Em cada um, mantenha a intenção dos dois lados e tire as marcas de conflito. ';
  if (seguros && especiais.length > 0) {
    t += `Não mexa nestes, que a pessoa decide pelo painel Commit ou pelo terminal: ${lista(especiais.map((x) => `${x.caminho} (${TIPO_NO_PEDIDO[x.tipo!]})`))}. `;
  }
  return `${t}Não faça commit e não rode git merge --abort, git reset, git checkout --ours ou --theirs nem git stash: a pessoa confere e conclui a junção pelo painel Commit.`;
}
