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
  LIMITE_SUGESTAO, MAX_MENSAGEM, MAX_MUDANCAS, nomeDeRamoAceito, textoArquivos, textoCommits,
  type ArquivoConflito, type EstadoGit, type EstadoRepo, type Feito, type ListaRamos, type MarcaMudanca, type Mudanca, type Puxado, type Sugestao,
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
  /** Uma pergunta à IA escolhida para o Chat, pelo mesmo caminho do Chat (ServicoChat.perguntarAvulso). */
  perguntarIa?: (texto: string) => Promise<Resp<{ ia: IaChat; texto: string }>>;
}

export interface ServicoGit {
  estado(id: number): Promise<Resp<EstadoRepo>>;
  buscar(id: number): Promise<Resp<EstadoRepo>>;
  puxar(id: number, juntar: boolean): Promise<Resp<Puxado>>;
  enviar(id: number): Promise<Resp<Feito>>;
  publicar(id: number): Promise<Resp<Feito>>;
  commit(id: number, mensagem: unknown, caminhos: unknown): Promise<Resp<Feito>>;
  sugerir(id: number, caminhos: unknown): Promise<Resp<Sugestao>>;
  ramos(id: number): Promise<Resp<ListaRamos>>;
  trocar(id: number, ramo: unknown): Promise<Resp<Feito>>;
  criarRamo(id: number, ramo: unknown): Promise<Resp<Feito>>;
  juntar(id: number, ramo: unknown): Promise<Resp<Feito>>;
  desfazerJuncao(id: number): Promise<Resp<Feito>>;
  concluirJuncao(id: number): Promise<Resp<Feito>>;
  /** O pedido para a IA resolver os conflitos (vai como argumento da CLI: sem aspas, %, ! ou quebra de linha). */
  pedidoDeResolucao(id: number): Promise<Resp<string>>;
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
/** Marca de conflito no começo da linha: <<<<<<< ou >>>>>>> (com o nome do lado, ou sozinha). */
const MARCA_CONFLITO = /^(?:<{7}|>{7})(?:[ \t]|\r?$)/m;
const LIMITE_LEITURA_CONFLITO = 16 * 1024 * 1024;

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
  servidor: string | null;
  temCommit: boolean;
  puxar: number;
  enviar: number;
  mudancas: MudancaInterna[];
  cortado: boolean;
}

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

/** `git status --porcelain=v2 --branch -z`: caminhos a partir da raiz do repositório; ficam os da pasta do projeto, a partir dela. */
export function interpretarStatus(texto: string, prefixo: string): Status & { conflitos: string[] } {
  const s: Status & { conflitos: string[] } = { ramo: null, servidor: null, temCommit: true, puxar: 0, enviar: 0, mudancas: [], cortado: false, conflitos: [] };
  const daPasta = (c: string): string | null => (c.startsWith(prefixo) && c.length > prefixo.length ? c.slice(prefixo.length) : null);
  const por = (caminho: string | undefined, marca: MarcaMudanca, naoAcompanhado = false): void => {
    const c = caminho === undefined ? null : daPasta(caminho);
    if (c === null) return;
    if (s.mudancas.length >= MAX_MUDANCAS) { s.cortado = true; return; }
    s.mudancas.push({ caminho: c, marca, naoAcompanhado });
  };
  const registros = texto.split('\0');
  for (let i = 0; i < registros.length; i++) {
    const r = registros[i]!;
    if (r.startsWith('# ')) {
      const [chave, ...resto] = r.slice(2).split(' ');
      const valor = resto.join(' ');
      if (chave === 'branch.oid') s.temCommit = valor !== '(initial)';
      else if (chave === 'branch.head') s.ramo = valor === '(detached)' ? null : valor;
      else if (chave === 'branch.upstream') s.servidor = valor;
      else if (chave === 'branch.ab') {
        const m = /^\+(\d+) -(\d+)$/.exec(valor);
        if (m) { s.enviar = Number(m[1]); s.puxar = Number(m[2]); }
      }
    } else if (r.startsWith('? ')) {
      por(r.slice(2), 'A', true);
    } else if (r.startsWith('1 ')) {
      const f = campos(r, 8);
      if (!f) continue;
      const [x, y] = [f[1]![0], f[1]![1]];
      if (x === 'A' && y === 'D') continue; // novo no índice e apagado da pasta: nada em relação ao commit
      por(f[8], x === 'D' || y === 'D' ? 'D' : x === 'A' ? 'A' : 'M');
    } else if (r.startsWith('2 ')) {
      const f = campos(r, 9);
      const origem = registros[++i];
      if (!f) continue;
      if (f[1]![1] !== 'D') por(f[9], 'A');
      if (f[1]![0] === 'R') por(origem, 'D'); // renomeado: o nome antigo sai
    } else if (r.startsWith('u ')) {
      const f = campos(r, 10);
      if (f) s.conflitos.push(f[10]!);
    }
  }
  return s;
}

/** O ramo da primeira linha da mensagem que o git preparou para a junção. */
export function ramoQueChega(mensagem: string, servidor: string | null): string | null {
  const m = /^Merge (?:remote-tracking )?(?:branch|tag|commit) '([^']+)'( of )?/.exec(mensagem.split(/\r?\n/)[0] ?? '');
  if (!m) return null;
  return m[2] && servidor ? servidor : m[1]!;
}

/** Texto seguro como argumento de uma CLI aberta por .cmd (prepararArgumentos, pty-manager.ts). */
const seguroNoComando = (t: string): boolean => !/["%!\u0000-\u001f\u007f]/.test(t);

/** O que a IA devolveu, sem cercas de código nem aspas em volta. */
export function limparSugestao(texto: string): string {
  let t = texto.trim();
  const cerca = /^```[^\n]*\n([\s\S]*?)\n?```$/.exec(t);
  if (cerca) t = cerca[1]!.trim();
  if (t.length > 1 && /^["'“`]/.test(t) && /["'”`]$/.test(t)) t = t.slice(1, -1).trim();
  return t.slice(0, MAX_MENSAGEM);
}

export function criarServicoGit(d: DepsServicoGit): ServicoGit {
  const filas = new Map<number, Promise<unknown>>();
  /** Os arquivos que tiveram conflito na junção em andamento: continuam na lista depois do git add. */
  const lembrados = new Map<number, { cabeca: string; caminhos: Set<string> }>();
  const sugerindo = new Set<number>();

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

  const git = (args: string[], c: Contexto, o: OpcoesRodar = {}, pasta = c.pasta): Promise<RespostaGit> => c.rodar(args, pasta, o);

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

  async function lerStatus(c: Contexto): Promise<Status & { conflitos: string[] }> {
    const r = await git(GIT.status(), c);
    if (!r.ok) falhou('estado', r);
    return interpretarStatus(r.saida, c.prefixo);
  }

  async function juntando(c: Contexto): Promise<string | null> {
    const r = await git(GIT.juntando(), c);
    return r.ok ? r.saida.trim() : null;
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

  async function lerJuncao(c: Contexto, cabeca: string, servidor: string | null): Promise<EstadoGit['juncao']> {
    const r = await git(GIT.statusRepo(), c);
    if (!r.ok) falhou('estado', r);
    const agora = interpretarStatus(r.saida, '').conflitos;
    let guardados = lembrados.get(c.id);
    if (guardados?.cabeca !== cabeca) {
      guardados = { cabeca, caminhos: new Set() };
      lembrados.set(c.id, guardados);
    }
    for (const x of agora) guardados.caminhos.add(x);
    const conflitos: ArquivoConflito[] = [];
    for (const raiz of [...guardados.caminhos].sort()) {
      if (raiz.startsWith(c.prefixo)) {
        const caminho = raiz.slice(c.prefixo.length);
        conflitos.push({ caminho, pronto: !(await temMarcas(c, caminho)) });
      } else {
        conflitos.push({ caminho: raiz, pronto: !agora.includes(raiz), fora: true });
      }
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

  async function lerEstado(c: Contexto): Promise<{ estado: EstadoGit; status: Status }> {
    const status = await lerStatus(c);
    const remotos = await git(GIT.remotos(), c);
    const cabeca = await juntando(c);
    if (cabeca === null) lembrados.delete(c.id);
    const juncao = cabeca === null ? null : await lerJuncao(c, cabeca, status.servidor);
    const estado: EstadoGit = {
      repositorio: true, ramo: status.ramo, servidor: status.servidor, temRemoto: remotos.ok && remotos.saida.trim() !== '',
      puxar: status.puxar, enviar: status.enviar, mudancas: status.mudancas.map(({ caminho, marca }) => ({ caminho, marca })),
      cortado: status.cortado, juncao,
    };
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
  async function feito(c: Contexto, aviso: string | null): Promise<Resp<Feito>> {
    mudou(c.id);
    return ok({ estado: (await lerEstado(c)).estado, aviso });
  }

  /** Caminhos da tela: válidos, sem repetir e todos na lista de mudanças de agora. */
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
    const { estado: antes } = await lerEstado(c);
    if (antes.juncao) recusar(EM_JUNCAO);
    if (!antes.servidor) recusar('Este ramo ainda não está no servidor: não há de onde puxar.');
    if (juntar && await temMudancas(c)) recusar(`${SUJO} juntar com o servidor.`);
    const args = juntar ? GIT.puxarJuntando() : GIT.puxar();
    const r = await git(args, c, { tempoMs: juntar ? TEMPO_ESCRITA_MS : TEMPO_REDE_MS });
    if (!r.ok) {
      if (!juntar && /Not possible to fast-forward|Diverging branches/i.test(r.erro)) {
        return ok({ estado: (await lerEstado(c)).estado, aviso: null, divergiu: true });
      }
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
    const r = await git(GIT.enviar(par!.remoto, par!.ref), c, { tempoMs: TEMPO_REDE_MS });
    if (!r.ok) falhou('enviar', r);
    return feito(c, `${textoCommits(e.enviar)} para ${e.servidor}.`);
  });

  const publicar = (id: number): Promise<Resp<Feito>> => naFila(id, async () => {
    const c = await abrirRepo(id);
    const { estado: e } = await lerEstado(c);
    if (e.juncao) recusar(EM_JUNCAO);
    if (!e.ramo) recusar('Fora de um ramo não há o que publicar.');
    if (e.servidor) recusar('Este ramo já está no servidor.');
    const r = await git(GIT.remotos(), c);
    const remotos = r.ok ? r.saida.split(/\r?\n/).map((x) => x.trim()).filter((x) => x && !x.startsWith('-')) : [];
    const remoto = remotos.includes('origin') ? 'origin' : remotos[0];
    if (!remoto) recusar('O projeto não tem servidor configurado.');
    const p = await git(GIT.publicar(remoto!, e.ramo!), c, { tempoMs: TEMPO_REDE_MS });
    if (!p.ok) falhou('publicar', p);
    return feito(c, `Ramo ${e.ramo} publicado em ${remoto}.`);
  });

  const commit = (id: number, mensagem: unknown, caminhos: unknown): Promise<Resp<Feito>> => naFila(id, async () => {
    if (typeof mensagem !== 'string' || mensagem.length > MAX_MENSAGEM) recusar('Mensagem inválida.');
    if ((mensagem as string).trim() === '') recusar('Escreva a mensagem do commit.');
    const c = await abrirRepo(id);
    const { estado: e, status } = await lerEstado(c);
    if (e.juncao) recusar('No meio de uma junção, o commit é o de concluir a junção.');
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
    if (!nomeDeRamoAceito(ramo)) recusar('Ramo inválido.');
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
    if (e.ok && e.dados.estado.repositorio) e.dados.aviso = `Agora no ramo ${e.dados.estado.ramo ?? nome}.`;
    return e;
  });

  const criarRamo = (id: number, ramo: unknown): Promise<Resp<Feito>> => naFila(id, async () => {
    if (!nomeDeRamoAceito(ramo)) recusar('Esse nome de ramo não vale no git. Evite espaços, "..", "~", "^", ":" e "?".');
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
    if (!nomeDeRamoAceito(ramo)) recusar('Ramo inválido.');
    const c = await abrirRepo(id);
    const l = await lerRamos(c);
    const nome = ramo as string;
    if (nome === l.atual || (!l.locais.includes(nome) && !l.remotos.includes(nome))) recusar('Ramo não encontrado.');
    if (!l.atual) recusar('Fora de um ramo não há onde juntar.');
    if (await juntando(c) !== null) recusar('Já há uma junção em andamento.');
    if (await temMudancas(c)) recusar(`${SUJO} juntar outro ramo.`);
    const r = await git(GIT.juntar(nome), c, { tempoMs: TEMPO_ESCRITA_MS });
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
    lembrados.delete(id);
    return feito(c, 'A junção foi desfeita. Tudo voltou a como estava antes dela.');
  });

  const concluirJuncao = (id: number): Promise<Resp<Feito>> => naFila(id, async () => {
    const c = await abrirRepo(id);
    const { estado: e } = await lerEstado(c);
    if (!e.juncao) recusar('Não há junção em andamento.');
    const faltam = e.juncao!.conflitos.filter((x) => !x.pronto).length;
    if (faltam > 0) recusar(`Ainda ${faltam === 1 ? 'há 1 arquivo' : `há ${faltam} arquivos`} com conflito (C). Resolva antes de concluir.`);
    await comTemporaria(async (tmp) => {
      const lista = path.join(tmp, 'caminhos.txt');
      const daRaiz = e.juncao!.conflitos.map((x) => (x.fora ? x.caminho : c.prefixo + x.caminho));
      if (daRaiz.length > 0) {
        await writeFile(lista, `${daRaiz.join('\0')}\0`, 'utf8');
        const a = await git(GIT.adicionar(lista), c, { tempoMs: TEMPO_ESCRITA_MS }, c.topo);
        if (!a.ok) falhou('concluir', a);
      }
      const r = await git(GIT.concluirJuncao(), c, { tempoMs: TEMPO_ESCRITA_MS });
      if (!r.ok) { mudou(id); falhou('concluir', r); }
    });
    lembrados.delete(id);
    return feito(c, `Junção concluída: ${e.juncao!.chega} está em ${e.ramo ?? 'seu ramo'}.`);
  });

  /** O texto das mudanças marcadas para a IA, até LIMITE_SUGESTAO. */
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
    const doCommit = temCommit ? escolhidas.filter((m) => !m.naoAcompanhado) : [];
    for (let i = 0; i < doCommit.length && !cortou; i += 50) {
      const r = await git(GIT.diferenca(doCommit.slice(i, i + 50).map((m) => m.caminho)), c, { maxBytes: 8 * 1024 * 1024 });
      if (!r.ok && r.codigo !== null) falhou('sugerir', r);
      por(r.ok ? r.saida : '[mudanças grandes demais para mostrar]\n');
    }
    for (const m of escolhidas.filter((x) => x.naoAcompanhado || !temCommit)) {
      if (cortou) break;
      let conteudo = '[não deu para ler]';
      try {
        const res = await resolverNoProjeto(c.pasta, m.caminho);
        if (res.ok) {
          const f = await open(res.caminho, 'r');
          try {
            const b = Buffer.alloc(Math.min((await f.stat()).size, LIMITE_SUGESTAO));
            const { bytesRead } = await f.read(b, 0, b.length, 0);
            const parte = b.subarray(0, bytesRead);
            conteudo = parte.includes(0) ? '[arquivo binário]' : parte.toString('utf8');
          } finally {
            await f.close();
          }
        }
      } catch { /* fica o aviso */ }
      por(`Arquivo novo: ${m.caminho}\n${conteudo}\n`);
    }
    return texto;
  }

  const sugerir = async (id: number, caminhos: unknown): Promise<Resp<Sugestao>> => {
    if (!d.perguntarIa) return { ok: false, erro: 'A sugestão pela IA não está disponível.' };
    if (sugerindo.has(id)) return { ok: false, erro: 'Já há uma sugestão em andamento.' };
    sugerindo.add(id);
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
      if (!pedido.ok) return pedido;
      const r = await d.perguntarIa(pedido.dados);
      if (!r.ok) return r;
      const mensagem = limparSugestao(r.dados.texto);
      if (!mensagem) return { ok: false, erro: 'A IA não sugeriu nenhuma mensagem. Tente de novo ou escreva a sua.' };
      return ok({ ia: r.dados.ia, mensagem });
    } finally {
      sugerindo.delete(id);
    }
  };

  const pedidoDeResolucao = (id: number): Promise<Resp<string>> => naFila(id, async () => {
    const c = await abrirRepo(id);
    const { estado: e } = await lerEstado(c);
    if (!e.juncao) recusar('Não há junção em andamento.');
    return ok(montarPedidoDeResolucao(e.juncao!.chega, e.ramo, e.juncao!.conflitos));
  });

  return { estado, buscar, puxar, enviar, publicar, commit, sugerir, ramos, trocar, criarRamo, juntar, desfazerJuncao, concluirJuncao, pedidoDeResolucao };
}

/** O pedido da mensagem do commit: os arquivos marcados, o jeito dos últimos commits e as mudanças (já limitadas). */
export function montarPedidoDeMensagem(escolhidas: readonly Mudanca[], recentes: string, mudancas: string): string {
  const titulos = recentes.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  return [
    'Escreva a mensagem de um commit git para as mudanças abaixo. Responda só com a mensagem, sem comentários, sem aspas e sem',
    'bloco de código: uma primeira linha curta (até 72 caracteres) dizendo o que muda e, se ajudar, uma linha em branco e um',
    'parágrafo curto com o porquê. Siga o idioma e o jeito dos commits recentes do projeto.',
    '',
    ...(titulos.length ? ['Commits recentes do projeto:', ...titulos.map((t) => `- ${t}`), ''] : []),
    'Arquivos do commit (M alterado, A novo, D apagado):',
    ...escolhidas.map((m) => `${m.marca} ${m.caminho}`),
    '',
    'Mudanças:',
    mudancas,
  ].join('\n');
}

/** O pedido para a IA resolver os conflitos: uma linha só, sem aspas, %, ! ou quebra (vai como argumento da CLI). */
export function montarPedidoDeResolucao(chega: string, ramo: string | null, conflitos: readonly ArquivoConflito[]): string {
  const nome = (r: string | null, outro: string): string => (r && seguroNoComando(r) ? r : outro);
  const comConflito = conflitos.filter((x) => !x.pronto).map((x) => x.caminho);
  const todos = comConflito.length > 0 ? comConflito : conflitos.map((x) => x.caminho);
  const seguros = todos.every(seguroNoComando) ? todos : [];
  const lista = seguros.length === 0 ? 'os que o git status mostra como não juntados'
    : seguros.length > 20 ? `${seguros.slice(0, 20).join(', ')} e mais ${seguros.length - 20}` : seguros.join(', ');
  return `Resolva os conflitos da junção de ${nome(chega, 'outro ramo')} em ${nome(ramo, 'o ramo atual')}. Arquivos com conflito: ${lista}. `
    + 'Em cada um, mantenha a intenção dos dois lados e tire as marcas de conflito. Não faça commit: a pessoa conclui a junção pelo painel Commit.';
}
