// O painel Arquivos e as abas de arquivo, no main: listar, procurar, ler (com as mudanças desde o último commit), mostrar no
// Explorador, vigiar a pasta e gravar o arquivo aberto na aba. Só grava o arquivo que a página leu, quando a pessoa salva ou
// desfaz um trecho, e só se o disco ainda tem o que ela leu (gravar.ts); nada aqui cria, move, abre com outro programa ou
// executa arquivo do projeto. Tudo o que a tela pede passa por resolverNoProjeto: nada fora da pasta do projeto é lido.
// Listar e ler nunca esperam pelo git (num repositório grande o status leva segundos): vão com as marcas que já se tem, ou
// com git 'lendo', e a tela pede de novo com `esperar`. Quando o status relido muda, as páginas que vigiam são avisadas.
import { watch } from 'node:fs';
import { stat } from 'node:fs/promises';
import type {
  Codificacao, EstadoGit, FormatoGravar, LeituraArquivo, ListaAlterados, ListaPasta, MudancaArquivos, PedacoDesfazer, ResultadoFiltro, Trecho,
} from '../../shared/arquivos.ts';
import { LIMITE_ALTERADOS, LIMITE_BYTES, LIMITE_LINHAS, MAX_FILTRO, MAX_TEXTO, aparecePeloPainel, escondida, pedacosValidos } from '../../shared/arquivos.ts';
import type { Gravado, Resp } from '../../shared/api.ts';
import { quebraDoTexto, type Formato } from '../../shared/codificar.ts';
import { trechosDaDiferenca, trechosDeArquivoNovo } from '../../shared/diff-linhas.ts';
import { raizReal, resolverNoProjeto } from './confinar.ts';
import type { ExecutorGit, InfoGit, StatusGit } from './git-status.ts';
import { lerStatus, versaoNoCommit } from './git-status.ts';
import {
  MUDOU, NAO_EDITAVEL, SUMIU, apagarCopiasMarcadas, bytesNovos, ehDeUtf8, formatoParaAscii, gravarNoLugar, interpretar, semPerda, textoDesfeito,
  versaoDe, type Feito,
} from './gravar.ts';
import { filtrarArvore, listarPasta, type FsLeitura, type LimitesFiltro } from './listar.ts';
import { decodificar, ehBinario, lerComeco, separarLinhas, textoDeBytes, type Bruto } from './texto.ts';

/** Quem recebe as mudanças: a página (webContents). */
export interface Dono { send(canal: string, ...args: unknown[]): void; isDestroyed(): boolean }
export interface Observador { fechar(): void }
export type Observar = (raiz: string, aoMudar: (nome: string | null) => void, aoFalhar: () => void) => Observador;

export interface DepsArquivos {
  caminhoDoProjeto(id: number): string | null;
  /** O git do PATH; null: sem marcas. Pedido só quando precisa. */
  git(): ExecutorGit | null;
  mostrarNaPasta(caminho: string): void;
  /** Abre a pasta no Explorador (shell.openPath): devolve '' se abriu, ou o texto do erro. Nunca recebe um arquivo. */
  abrirPasta(caminho: string): Promise<string>;
  /** Onde fica, durante cada gravação, a cópia do que o arquivo tinha (gravar.ts): na pasta de dados do app. Sem ela, grava sem cópia. */
  pastaCopias?: string;
  observar?: Observar;
  /** Espera depois da última mudança antes de avisar a tela, e o máximo desde a primeira. */
  esperaMs?: number;
  esperaMaxMs?: number;
  /** Depois que a vigia de uma pasta falha, quanto esperar para tentar de novo. */
  retentarMs?: number;
  limitesFiltro?: LimitesFiltro;
  /** Nos testes: o relógio do status guardado, o tamanho máximo de uma pasta e o disco. */
  agora?: () => number;
  limitePasta?: number;
  fs?: FsLeitura;
}

export const CANAL_MUDOU = 'arquivos:mudou';
/** Quanto vale o status do git lido: pouco sem vigia; com vigia, até uma mudança na pasta ou este tempo (a pasta .git pode
 * ficar fora da pasta do projeto, e um commit lá não chega à vigia). */
export const VALIDADE_STATUS_MS = 2000;
export const VALIDADE_VIGIADO_MS = 10_000;
/** Quantas vezes seguidas o status é lido quando a pasta muda no meio dele (um agente gravando sem parar, num repositório grande). */
const MAX_LEITURAS_SEGUIDAS = 3;
/** Sem mudança por este tempo, ou pelo dobro do último status se for mais, a pasta está quieta: o status lido no meio das mudanças é lido de novo. */
export const QUIETO_MS = 2000;
/** O máximo dessa espera: o status que passou do tempo limite, ou no meio do qual o computador dormiu, não diz quanto o próximo leva. */
const QUIETO_MAX_MS = 15_000;
const MAX_CAMINHOS = 200; // mais que isto numa leva: "muitos", e a tela relê o que mostra

/** Vigia de verdade: fs.watch recursivo (no Windows, uma só alça para a pasta inteira). */
export const observarPasta: Observar = (raiz, aoMudar, aoFalhar) => {
  const w = watch(raiz, { recursive: true, persistent: false }, (_tipo, nome) => { aoMudar(typeof nome === 'string' ? nome : null); });
  w.on('error', aoFalhar);
  return { fechar: () => { try { w.close(); } catch { /* já fechado */ } } };
};

interface Vigia {
  donos: Map<Dono, number>;
  /** A primeira abertura do observador (a pasta real ainda sendo resolvida). */
  ligando: Promise<boolean>;
  observador: Observador | null;
  /** Muda a cada observador novo: o aviso de um observador velho não conta. */
  vez: object;
  retentar: ReturnType<typeof setTimeout> | null;
  caminhos: Set<string>;
  tudo: boolean;
  git: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  primeira: number;
  /** A releitura do status, à espera de a pasta ficar quieta (QUIETO_MS); null: nenhuma devida. */
  quieta: ReturnType<typeof setTimeout> | null;
}

/** O que o git disse da pasta do projeto. */
type Git = { estado: 'sim'; st: StatusGit } | { estado: 'nao' } | { estado: 'demorou' };
interface StatusGuardado {
  valor: Git | null;
  quando: number;
  /** Quanto tempo o último status levou. */
  levou: number;
  /** A pasta mudou depois do começo da leitura: vale até chegar o novo. */
  velho: boolean;
  /** Sobe a cada mudança: o status que começou numa geração e terminou em outra não viu tudo. */
  geracao: number;
  /** As marcas mudaram na última leitura de um pedido que desistiu de reler, e a tela ainda não foi avisada. */
  porAvisar: boolean;
  lendo: Promise<Git> | null;
}

const ok = <T>(dados: T): Resp<T> => ({ ok: true, dados });
const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro });
const FORA = 'Esse caminho fica fora da pasta do projeto.';
const INVALIDO = 'Caminho inválido.';

/** Por que a aba não edita nem desfaz. O somente leitura muda fora do app: quem decide na hora de gravar é o disco. */
type Bloqueio = 'grande' | 'formato' | 'so-leitura';
const NAO_DA = 'Não dá para editar nem desfazer mudanças: ';
const BLOQUEIOS: Record<Bloqueio, string> = {
  grande: NAO_DA + 'o app abriu só o começo deste arquivo, que é grande.',
  formato: NAO_DA + 'o formato deste arquivo não volta igual ao ser gravado.',
  'so-leitura': NAO_DA + 'o arquivo está marcado como somente leitura no Windows.',
};
const SEM_COMMIT = 'Não há versão do último commit para voltar.';
const MARCAS_MUDARAM = 'As mudanças do arquivo não são mais as que estavam marcadas.';
const mesmoTrecho = (a: Trecho, b: Trecho): boolean =>
  a.linha === b.linha && a.novas === b.novas && a.antigas.length === b.antigas.length && a.antigas.every((l, i) => l === b.antigas[i]);

function mesmoGit(a: Git, b: Git): boolean {
  if (a.estado !== b.estado) return false;
  if (a.estado !== 'sim' || b.estado !== 'sim') return true;
  if (a.st.prefixo !== b.st.prefixo || a.st.marcas.size !== b.st.marcas.size) return false;
  for (const [c, i] of a.st.marcas) {
    const j = b.st.marcas.get(c);
    if (!j || j.marca !== i.marca || j.origem !== i.origem) return false;
  }
  return true;
}

export type ServicoArquivos = ReturnType<typeof criarServicoArquivos>;

export function criarServicoArquivos(d: DepsArquivos) {
  const observar = d.observar ?? observarPasta;
  const espera = d.esperaMs ?? 300;
  const esperaMax = d.esperaMaxMs ?? 1500;
  const retentarMs = d.retentarMs ?? 5000;
  const agora = d.agora ?? Date.now;
  const status = new Map<number, StatusGuardado>();
  const vigias = new Map<number, Vigia>();
  if (d.pastaCopias) void apagarCopiasMarcadas(d.pastaCopias); // as que outro programa segurou até o app fechar

  async function raizDe(id: number): Promise<string | null> {
    const c = d.caminhoDoProjeto(id);
    return c === null ? null : raizReal(c);
  }

  // ---------- o status do git, guardado por projeto ----------
  function guardado(id: number): StatusGuardado {
    let g = status.get(id);
    if (!g) { g = { valor: null, quando: 0, levou: 0, velho: false, geracao: 0, porAvisar: false, lendo: null }; status.set(id, g); }
    return g;
  }
  function valido(id: number, g: StatusGuardado): boolean {
    const prazo = vigias.get(id)?.observador ? VALIDADE_VIGIADO_MS : VALIDADE_STATUS_MS;
    return g.valor !== null && !g.velho && agora() - g.quando < prazo;
  }
  /** Lê o status (um por vez por projeto): quem pede com uma leitura em andamento recebe a dela, já com o que mudou no meio. */
  function reler(id: number, raiz: string): Promise<Git> {
    const g = guardado(id);
    if (g.lendo) return g.lendo;
    const git = d.git();
    if (!git) { // sem git no PATH: já se sabe, sem esperar
      Object.assign(g, { valor: { estado: 'nao' }, quando: agora(), velho: false });
      return Promise.resolve(g.valor!);
    }
    g.lendo = lerSemPerderMudanca(id, raiz, g, git);
    return g.lendo;
  }
  /**
   * O status, lido de novo enquanto a pasta mudar no meio da leitura (o git pode ter passado pelo arquivo antes da mudança). As
   * marcas de cada leitura já valem para quem não espera, e quem vigia é avisado se elas mudaram (a tela relê).
   * Desiste no limite, ou se o git passou do tempo (outra espera igual só atrasaria o "demorou" na tela). Aí o serviço lê de novo com a
   * pasta quieta, sem avisar antes: a cada aviso a aba do arquivo descarta o que pediu e o que mostra, e com gravação sem parar ficaria
   * sem os trechos.
   */
  async function lerSemPerderMudanca(id: number, raiz: string, g: StatusGuardado, git: ExecutorGit): Promise<Git> {
    for (let vez = 1; ; vez++) {
      const geracao = g.geracao;
      const inicio = agora();
      const r = await lerStatus(git, raiz).catch(() => null);
      const novo: Git = r === null ? { estado: 'nao' } : r === 'demorou' ? { estado: 'demorou' } : { estado: 'sim', st: r };
      if (status.get(id) !== g) return novo; // o projeto foi esquecido enquanto o git respondia
      g.levou = agora() - inicio;
      const velho = g.geracao !== geracao;
      const desistiu = velho && (vez === MAX_LEITURAS_SEGUIDAS || novo.estado === 'demorou');
      const outra = velho && !desistiu;
      if (outra && novo.estado !== 'sim') continue; // falhou no meio da mudança: a tela fica com as marcas que tem, e a próxima diz
      // ainda sem marcas na tela, quem pediu recebe esta leitura: só avisa se ela não é a última
      const mudaram = g.valor === null ? velho : g.porAvisar || !mesmoGit(g.valor, novo);
      Object.assign(g, { valor: novo, quando: agora(), velho, porAvisar: desistiu && mudaram, lendo: outra ? g.lendo : null });
      if (desistiu) relerQuandoQuieta(id);
      else {
        if (!velho) soltarQuieta(id); // esta viu tudo: nada mais a pedir
        if (mudaram) avisarDonos(id, { projetoId: id, caminhos: [], git: true });
      }
      if (!outra) return novo;
    }
  }
  /**
   * Marca (ou adia) a leitura da pasta quieta; a tela só é avisada se ela trouxer outras marcas. A espera é de pelo menos o dobro do
   * status (até QUIETO_MAX_MS): com as mudanças mais juntas que isso ela não começa, e com elas mais espaçadas a segunda leitura
   * termina antes da próxima.
   */
  function relerQuandoQuieta(id: number): void {
    const v = vigias.get(id);
    if (!v) return; // ninguém a avisar
    soltarQuieta(id);
    v.quieta = setTimeout(() => {
      v.quieta = null;
      void raizDe(id).then((raiz) => { if (raiz !== null && vigias.get(id) === v) gitAgora(id, raiz); }, () => {});
    }, Math.min(QUIETO_MAX_MS, Math.max(QUIETO_MS, 2 * guardado(id).levou)));
  }
  function soltarQuieta(id: number): void {
    const v = vigias.get(id);
    if (!v?.quieta) return;
    clearTimeout(v.quieta);
    v.quieta = null;
  }
  /** O que já se sabe, sem esperar (null: ainda nada); vencido, o git é relido por trás. */
  function gitAgora(id: number, raiz: string): Git | null {
    const g = guardado(id);
    if (!valido(id, g)) void reler(id, raiz);
    return g.valor;
  }
  function gitEsperando(id: number, raiz: string): Promise<Git> {
    const g = guardado(id);
    return valido(id, g) ? Promise.resolve(g.valor!) : reler(id, raiz);
  }
  const marcasDe = (g: Git | null): ReadonlyMap<string, InfoGit> | null => (g?.estado === 'sim' ? g.st.marcas : null);
  const estadoDe = (g: Git | null): EstadoGit => g?.estado ?? 'lendo';

  /** A raiz do projeto, ou a resposta de erro. */
  async function comRaiz<T>(id: number, fn: (raiz: string) => Promise<Resp<T>>): Promise<Resp<T>> {
    if (d.caminhoDoProjeto(id) === null) return falha('Projeto não encontrado.');
    const raiz = await raizDe(id);
    return raiz === null ? falha('A pasta do projeto não existe mais.') : fn(raiz);
  }

  async function listar(id: number, relativo: string, esperar = false): Promise<Resp<ListaPasta>> {
    return comRaiz(id, async (raiz) => {
      const r = await resolverNoProjeto(raiz, relativo);
      if (!r.ok) return falha(r.motivo === 'ausente' ? 'Essa pasta não existe mais.' : r.motivo === 'fora' ? FORA : INVALIDO);
      const git = esperar ? await gitEsperando(id, raiz) : gitAgora(id, raiz);
      try {
        const l = await listarPasta(raiz, r.caminho, relativo, marcasDe(git), { limite: d.limitePasta, fs: d.fs, pastas: git?.estado === 'sim' ? git.st.pastas : null });
        return ok({ ...l, git: estadoDe(git) });
      } catch (e) {
        const codigo = (e as NodeJS.ErrnoException)?.code;
        return falha(codigo === 'ENOTDIR' ? 'Isso não é uma pasta.' : codigo === 'ENOENT' ? 'Essa pasta não existe mais.' : 'Não foi possível ler a pasta.');
      }
    });
  }

  async function filtrar(id: number, texto: string): Promise<Resp<ResultadoFiltro>> {
    if (texto.length > MAX_FILTRO) return falha('Texto do filtro grande demais.');
    return comRaiz(id, async (raiz) => ok(await filtrarArvore(raiz, texto, marcasDe(gitAgora(id, raiz)), d.limitesFiltro, undefined, d.fs)));
  }

  /** Todos os arquivos mudados do projeto (o botão "Só alterados"): sem esperar o git, que pode estar 'lendo'. */
  async function alterados(id: number, esperar = false): Promise<Resp<ListaAlterados>> {
    return comRaiz<ListaAlterados>(id, async (raiz) => {
      const git = esperar ? await gitEsperando(id, raiz) : gitAgora(id, raiz);
      if (git?.estado !== 'sim') return ok({ itens: [], cortado: false, pastas: {}, git: estadoDe(git) });
      const col = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
      const todos = [...git.st.marcas].filter(([c]) => aparecePeloPainel(c)).map(([caminho, i]) => ({ caminho, marca: i.marca }))
        .sort((a, b) => col.compare(a.caminho, b.caminho));
      return ok({
        itens: todos.slice(0, LIMITE_ALTERADOS), cortado: todos.length > LIMITE_ALTERADOS,
        pastas: Object.fromEntries(git.st.pastas), git: 'sim',
      });
    });
  }

  /** O arquivo no último commit; null: sem git, sem commit, grande demais ou binário. */
  async function doCommit(raiz: string, st: StatusGit, relativo: string, info: InfoGit): Promise<Uint8Array | null | 'demorou'> {
    const git = d.git();
    const antes = git ? await versaoNoCommit(git, raiz, info.origem ?? st.prefixo + relativo, LIMITE_BYTES + 1) : null;
    if (antes === 'demorou') return 'demorou';
    return !antes || antes.length > LIMITE_BYTES || ehBinario(antes) ? null : antes;
  }
  /** O texto do commit, lido como o arquivo de agora: no Windows-1252, também o "Ã©" do commit fica como está. */
  const textoDoCommit = (antes: Uint8Array, lida: Codificacao): string => decodificar(antes, false, lida === 'Windows-1252').texto;

  /** Arquivo alterado: os trechos desde o último commit (precisa do git: só com `esperar`). */
  function comparar(antes: Uint8Array | null | 'demorou', lida: Codificacao, linhas: string[]): { trechos: Trecho[] | null; git: EstadoGit; demais: boolean } {
    if (antes === 'demorou') return { trechos: null, git: 'demorou', demais: false };
    if (!antes) return { trechos: null, git: 'sim', demais: false };
    const antigas = separarLinhas(textoDoCommit(antes, lida));
    if (antigas.length > LIMITE_LINHAS) return { trechos: null, git: 'sim', demais: false };
    const trechos = trechosDaDiferenca(antigas, linhas);
    return { trechos, git: 'sim', demais: trechos === null };
  }

  async function ler(id: number, relativo: string, esperar = false): Promise<Resp<LeituraArquivo>> {
    return comRaiz<LeituraArquivo>(id, async (raiz) => {
      const r = await resolverNoProjeto(raiz, relativo);
      if (!r.ok) return r.motivo === 'ausente' ? ok({ tipo: 'ausente' }) : falha(r.motivo === 'fora' ? FORA : INVALIDO);
      let lido: Awaited<ReturnType<typeof lerComeco>>;
      try { lido = await lerComeco(r.caminho); } catch (e) {
        if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return ok({ tipo: 'ausente' });
        return falha('Não foi possível ler o arquivo.');
      }
      if (lido === null) return falha('Isso não é um arquivo.');
      let b: Bruto = textoDeBytes(lido.bytes, lido.total);
      if (b.tipo === 'binario') return ok(b);
      const git = esperar ? await gitEsperando(id, raiz) : gitAgora(id, raiz);
      const info = git?.estado === 'sim' ? git.st.marcas.get(relativo) : undefined;
      // UTF-8 sem BOM com acento, fora das extensões de UTF-8 (ehDeUtf8): só o commit diz se é Windows-1252 com "Ã©". Num
      // arquivo mudado (ou que ainda não se sabe), o commit é consultado; sem esperar o git não se sabe: o texto vem, mas sem
      // versão (não edita) até a leitura que espera.
      const ambiguo = b.codificacao === 'UTF-8' && !b.cortado && !ehDeUtf8(relativo);
      const emDuvida = ambiguo && (git === null || info?.marca === 'M' || info?.marca === 'C');
      let antes: Uint8Array | null | 'demorou' | undefined; // undefined: o commit ainda não foi lido
      let certa = !ambiguo; // os bytes só se leem de um jeito, ou o commit foi consultado
      if (emDuvida && esperar && git?.estado === 'sim' && info) {
        antes = await doCommit(raiz, git.st, relativo, info);
        certa = antes !== 'demorou';
        if (antes instanceof Uint8Array && interpretar(lido.bytes, antes, relativo) === 'Windows-1252') b = textoDeBytes(lido.bytes, lido.total, true);
      }
      if (b.tipo === 'binario') return ok(b); // (não acontece: o mesmo começo)
      const provisoria = emDuvida && !esperar;
      const bloqueio: Bloqueio | null = b.cortado ? 'grande' : !semPerda(lido.bytes) ? 'formato' : lido.somenteLeitura ? 'so-leitura' : null;
      const versao = bloqueio === null && !provisoria ? versaoDe(lido.bytes) : null;
      let lida: Lida | null = null;
      if (versao !== null) {
        // a primeira decisão sobre estes bytes fica até eles mudarem: o commit feito no meio da edição (o arquivo deixa de estar
        // mudado) ou o git que demora não trocam o texto da aba nem impedem de salvar
        lida = decidir(id, r.caminho, versao, { codificacao: b.codificacao, certa });
        if (lida.codificacao !== b.codificacao) {
          const outra = textoDeBytes(lido.bytes, lido.total, lida.codificacao === 'Windows-1252');
          if (outra.tipo === 'texto') b = outra;
        }
      }
      abrir(id, relativo, r.caminho, bloqueio, versao === null || lida === null ? null : { versao, lida });
      const base = { tipo: 'texto' as const, texto: b.texto, codificacao: b.codificacao, cortado: b.cortado, marca: info?.marca ?? null,
        trechos: null, git: provisoria ? 'lendo' as const : estadoDe(git), demais: false, versao,
        quebra: quebraDoTexto(b.texto), bloqueio: bloqueio === null ? null : BLOQUEIOS[bloqueio] };
      if (!info || git?.estado !== 'sim') return ok(base);
      // novo: todas as linhas mostradas são novas, também no arquivo grande que veio só o começo
      if (info.marca === 'A') return ok({ ...base, trechos: trechosDeArquivoNovo(b.linhas.length) });
      if (b.cortado) return ok(base);
      if (!esperar) return ok({ ...base, git: 'lendo' }); // a comparação pede o git: a tela lê de novo esperando
      if (antes === undefined) antes = await doCommit(raiz, git.st, relativo, info);
      return ok({ ...base, ...comparar(antes, b.codificacao, b.linhas) });
    });
  }

  // ---------- gravar: só o arquivo que a página leu, e só se o disco ainda tem o que ela leu ----------
  /** Como os bytes de uma versão são lidos. `certa`: sem dúvida (os bytes só se leem de um jeito, o commit foi consultado ou
   * o app gravou); senão, um palpite (UTF-8) da leitura que não pôde consultar o commit. */
  interface Lida { codificacao: Codificacao; certa: boolean }
  /** Um arquivo lido como texto: o bloqueio da última leitura (null: dá para editar) e, das últimas versões lidas ou gravadas,
   * como os bytes de cada uma foram lidos. */
  interface Aberto { bloqueio: Bloqueio | null; lidas: Map<string, Lida> }
  const MAX_LIDAS = 16;
  /** Os arquivos lidos como texto, por projeto e caminho real. */
  const abertos = new Map<number, Map<string, Aberto>>();
  /** O caminho real de cada caminho que a página leu: para esquecer o arquivo ao fechar a aba, mesmo que ele tenha sumido. */
  const reais = new Map<string, string>();
  /** O último desfazer de cada arquivo: os bytes de antes (e como eram lidos) e o hash de depois (trazer de volta só vale com o
   * disco assim). */
  const desfeitos = new Map<string, { antes: Uint8Array; codificacao: Codificacao; depois: string }>();
  const chave = (id: number, caminho: string): string => `${id}\0${caminho}`;
  function anotarLida(a: Aberto, versao: string, lida: Lida): void {
    a.lidas.delete(versao);
    a.lidas.set(versao, lida);
    if (a.lidas.size > MAX_LIDAS) a.lidas.delete(a.lidas.keys().next().value!);
  }
  /** Como ler a versão: como já foi lida (ou gravada), até os bytes mudarem; só um palpite cede à leitura que consultou o commit. */
  function decidir(id: number, caminho: string, versao: string, agora: Lida): Lida {
    const antes = abertos.get(id)?.get(caminho)?.lidas.get(versao);
    return antes && (antes.certa || !agora.certa) ? antes : agora;
  }
  function abrir(id: number, relativo: string, caminho: string, bloqueio: Bloqueio | null, lida: { versao: string; lida: Lida } | null): void {
    let m = abertos.get(id);
    if (!m) { m = new Map(); abertos.set(id, m); }
    const a: Aberto = { bloqueio, lidas: m.get(caminho)?.lidas ?? new Map() };
    if (lida) anotarLida(a, lida.versao, lida.lida);
    m.set(caminho, a);
    reais.set(chave(id, relativo), caminho);
  }
  /**
   * Como os bytes de agora são lidos: como foram lidos (ou gravados) da última vez. Sem registro deles, como decodificar lê;
   * null se eles são UTF-8 sem BOM com acento, que só o commit diz como ler (a tela lê de novo), fora da extensão de UTF-8.
   */
  function lidaDe(id: number, caminho: string, atuais: Uint8Array): Codificacao | null {
    const l = abertos.get(id)?.get(caminho)?.lidas.get(versaoDe(atuais))?.codificacao;
    if (l) return l;
    const c = decodificar(atuais).codificacao;
    return c === 'UTF-8' && !ehDeUtf8(caminho) ? null : c;
  }
  const nomeDe = (relativo: string): string => relativo.slice(relativo.lastIndexOf('/') + 1);

  let gravacoes = 0;
  /** Para gravar num arquivo aberto no app. */
  async function comAberto<T>(id: number, relativo: string, fn: (raiz: string, caminho: string) => Promise<Resp<T>>): Promise<Resp<T>> {
    gravacoes++;
    return comRaiz(id, async (raiz) => {
      const r = await resolverNoProjeto(raiz, relativo);
      if (!r.ok) return falha(r.motivo === 'ausente' ? SUMIU : r.motivo === 'fora' ? FORA : INVALIDO);
      const bloqueio = abertos.get(id)?.get(r.caminho)?.bloqueio;
      if (bloqueio === undefined) return falha('Esse arquivo não está aberto no app.');
      if (bloqueio === 'grande' || bloqueio === 'formato') return falha(NAO_EDITAVEL);
      return fn(raiz, r.caminho);
    }).finally(() => { gravacoes--; });
  }
  /**
   * Feito → resposta, e o formato dos bytes gravados fica anotado. O que foi gravado deixa de poder ser trazido de volta, a não
   * ser que `desfeitoDe` (como os bytes de antes eram lidos) diga o contrário.
   */
  function respostaDe(id: number, caminho: string, r: Feito<{ versao: string; antes: Uint8Array }>, formato: FormatoGravado,
    desfeitoDe?: Codificacao): Resp<Gravado> {
    if (!r.ok) return r;
    const a = abertos.get(id)?.get(caminho);
    if (a) anotarLida(a, r.dados.versao, { codificacao: formato.codificacao, certa: true }); // o app sabe como gravou
    if (desfeitoDe) desfeitos.set(chave(id, caminho), { antes: r.dados.antes, codificacao: desfeitoDe, depois: r.dados.versao });
    else desfeitos.delete(chave(id, caminho));
    return ok({ versao: r.dados.versao, ...formato });
  }
  /** O formato em que os bytes gravados ficaram, para o rodapé. */
  type FormatoGravado = Omit<Gravado, 'versao'>;
  const formatoGravado = (bytes: Uint8Array, codificacao: Codificacao): FormatoGravado =>
    ({ codificacao, quebra: quebraDoTexto(decodificar(bytes, false, codificacao === 'Windows-1252').texto) });
  /** Os bytes de agora ainda podem ser lidos e gravados sem perda? (o hash já confere com a leitura; isto é só garantia) */
  const editavel = (atuais: Uint8Array): { ok: false; erro: string } | null => (semPerda(atuais) && !ehBinario(atuais) ? null : falha(NAO_EDITAVEL));
  /** bytesNovos → Feito; falta a escolha da codificação: o pedido diz de qual arquivo. */
  function feitoDe(relativo: string, b: ReturnType<typeof bytesNovos>, anotar: (f: FormatoGravado) => void): Feito<Uint8Array> {
    if (!b.ok) return b.codigo ? { ok: false, erro: `Escolha a codificação para salvar ${nomeDe(relativo)}.`, codigo: b.codigo } : b;
    anotar(formatoGravado(b.bytes, b.codificacao));
    return { ok: true, dados: b.bytes };
  }

  /** O arquivo no último commit, se ele mudou desde então (sem mudança, o commit é o próprio disco; novo, não há commit). */
  async function commitDoMudado(id: number, raiz: string, relativo: string): Promise<Uint8Array | null> {
    const git = await gitEsperando(id, raiz);
    const info = git.estado === 'sim' ? git.st.marcas.get(relativo) : undefined;
    if (git.estado !== 'sim' || (info?.marca !== 'M' && info?.marca !== 'C')) return null;
    const antes = await doCommit(raiz, git.st, relativo, info);
    return antes instanceof Uint8Array ? antes : null;
  }

  /**
   * Salvar: grava `texto` (com "\n") no lugar do arquivo, no formato dele, se o disco ainda tem a `versao` lida e os bytes
   * são lidos como a tela leu (`formato.lida`). O só ASCII que ganha um acento: formatoParaAscii (commit, extensão, escolha).
   */
  async function gravar(id: number, relativo: string, texto: string, versao: string, formato: FormatoGravar): Promise<Resp<Gravado>> {
    if (texto.length > MAX_TEXTO) return falha('Texto grande demais.');
    return comAberto(id, relativo, async (raiz, caminho) => {
      let alvoAscii: Formato | null = null;
      if (formato.lida === 'ASCII' && /[^\u0000-\u007f]/.test(texto)) {
        alvoAscii = formatoParaAscii(relativo, await commitDoMudado(id, raiz, relativo), formato.escolha);
      }
      let ficou: FormatoGravado = { codificacao: formato.lida, quebra: null };
      const r = await gravarNoLugar(caminho, versao, (atuais) => {
        const nao = editavel(atuais);
        if (nao) return nao;
        if (lidaDe(id, caminho, atuais) !== formato.lida) return { ok: false, erro: MUDOU, codigo: 'mudou' };
        return feitoDe(relativo, bytesNovos(atuais, texto, { lida: formato.lida, alvoAscii }), (f) => { ficou = f; });
      }, d.pastaCopias);
      return respostaDe(id, caminho, r, ficou);
    });
  }

  /** Desfazer: volta os pedaços (trechos inteiros ou linhas marcadas) ao último commit. Os trechos têm de ser os de agora. */
  async function desfazer(id: number, relativo: string, versao: string, pedacos: PedacoDesfazer[]): Promise<Resp<Gravado>> {
    if (!pedacosValidos(pedacos)) return falha('Trechos inválidos.');
    return comAberto(id, relativo, async (raiz, caminho) => {
      const git = await gitEsperando(id, raiz);
      const info = git.estado === 'sim' ? git.st.marcas.get(relativo) : undefined;
      if (git.estado !== 'sim' || info?.marca !== 'M' || !d.git()) return falha(SEM_COMMIT);
      const head = await doCommit(raiz, git.st, relativo, info);
      if (head === 'demorou') return falha('O git demorou para responder. Tente de novo.');
      if (!head) return falha(SEM_COMMIT);
      let lida: Codificacao = 'UTF-8';
      let ficou: FormatoGravado = { codificacao: 'UTF-8', quebra: null };
      const r = await gravarNoLugar(caminho, versao, (atuais) => {
        const nao = editavel(atuais);
        if (nao) return nao;
        const l = lidaDe(id, caminho, atuais);
        if (l === null) return { ok: false, erro: MUDOU, codigo: 'mudou' };
        lida = l;
        const { texto } = decodificar(atuais, false, lida === 'Windows-1252');
        const doHead = textoDoCommit(head, lida);
        const trechos = trechosDaDiferenca(separarLinhas(doHead), separarLinhas(texto));
        if (!trechos || !pedacos.every((p) => trechos.some((t) => mesmoTrecho(t, p.trecho)))) return { ok: false, erro: MARCAS_MUDARAM, codigo: 'mudou' };
        const alvoAscii = lida === 'ASCII' ? formatoParaAscii(relativo, head, null) : null; // o acento que volta: o formato do commit
        return feitoDe(relativo, bytesNovos(atuais, textoDesfeito(texto, doHead, pedacos), { lida, alvoAscii }), (f) => { ficou = f; });
      }, d.pastaCopias);
      return respostaDe(id, caminho, r, ficou, lida);
    });
  }

  /** Trazer de volta: os bytes exatos de antes do último desfazer, se o arquivo ainda está como o desfazer deixou. */
  async function trazerDeVolta(id: number, relativo: string, versao: string): Promise<Resp<Gravado>> {
    return comAberto(id, relativo, async (_raiz, caminho) => {
      const s = desfeitos.get(chave(id, caminho));
      if (!s || s.depois !== versao) return falha('Não há o que trazer de volta.');
      return respostaDe(id, caminho, await gravarNoLugar(caminho, versao, () => ({ ok: true, dados: s.antes }), d.pastaCopias), formatoGravado(s.antes, s.codificacao));
    });
  }

  /** A última aba do arquivo fechou: ele deixa de estar aberto (não grava, nem traz de volta, até ser lido de novo). */
  function esquecerArquivo(id: number, relativo: string): void {
    const k = chave(id, relativo);
    const real = reais.get(k);
    reais.delete(k);
    if (real === undefined) return;
    for (const [c, r] of reais) if (r === real && c.startsWith(`${id}\0`)) return; // aberto por outro nome (maiúsculas)
    abertos.get(id)?.delete(real);
    desfeitos.delete(chave(id, real));
  }

  async function mostrarNaPasta(id: number, relativo: string): Promise<Resp<null>> {
    return comRaiz(id, async (raiz) => {
      const r = await resolverNoProjeto(raiz, relativo);
      if (!r.ok) return falha(r.motivo === 'ausente' ? 'Esse arquivo não existe mais.' : r.motivo === 'fora' ? FORA : INVALIDO);
      d.mostrarNaPasta(r.caminho); // o Explorador com o arquivo selecionado: nunca abre nem executa o arquivo
      return ok(null);
    });
  }

  /** "Abrir no Explorador": a pasta abre; o arquivo abre a pasta dele com ele selecionado. `relativo` "" é a raiz do projeto. */
  async function abrirNoExplorador(id: number, relativo: string): Promise<Resp<null>> {
    return comRaiz(id, async (raiz) => {
      const r = await resolverNoProjeto(raiz, relativo);
      if (!r.ok) return falha(r.motivo === 'ausente' ? 'Esse arquivo ou pasta não existe mais.' : r.motivo === 'fora' ? FORA : INVALIDO);
      let pasta: boolean;
      try { pasta = (await stat(r.caminho)).isDirectory(); } catch { return falha('Esse arquivo ou pasta não existe mais.'); }
      if (!pasta) { d.mostrarNaPasta(r.caminho); return ok(null); } // arquivo: nunca openPath, abriria ou executaria o arquivo
      return (await d.abrirPasta(r.caminho)) === '' ? ok(null) : falha('Não foi possível abrir a pasta no Explorador.');
    });
  }

  // ---------- vigia: uma por projeto, enquanto alguma página tem o painel ou um arquivo dele aberto ----------
  function avisarDonos(id: number, m: MudancaArquivos): void {
    const g = status.get(id);
    if (g && m.git) g.porAvisar = false; // a tela relê tudo, com as marcas que se tem
    for (const dono of vigias.get(id)?.donos.keys() ?? []) {
      try { if (!dono.isDestroyed()) dono.send(CANAL_MUDOU, m); } catch { /* página fechando */ }
    }
  }
  function avisar(id: number, v: Vigia): void {
    v.timer = null;
    const m: MudancaArquivos = { projetoId: id, caminhos: v.tudo ? null : [...v.caminhos], git: v.git };
    v.caminhos.clear();
    v.tudo = false;
    v.git = false;
    // as marcas podem ter mudado: as que se tem valem até o git responder de novo
    const g = status.get(id);
    if (g) { g.velho = true; g.geracao++; }
    avisarDonos(id, m);
  }
  /** Os caminhos com que a página tem este arquivo aberto (o Windows não diferencia maiúsculas); vazio: não está aberto. */
  function abertoComo(id: number, relativo: string): string[] {
    const k = chave(id, relativo).toLowerCase();
    return [...reais.keys()].filter((c) => c.toLowerCase() === k).map((c) => c.slice(c.indexOf('\0') + 1));
  }
  function anotar(id: number, v: Vigia, nome: string | null): void {
    if (vigias.get(id) !== v) return;
    const partes = nome === null ? null : nome.split(/[\\/]/).filter(Boolean);
    if (partes === null || partes.length === 0) v.tudo = true;
    else if (partes[0]!.toLowerCase() === '.git') { v.git = true; if (partes.length === 1) v.caminhos.add('.git'); }
    else if (partes.slice(0, -1).some(escondida)) { // dentro de uma pasta que o painel não mostra: só o arquivo de uma aba
      const nomes = abertoComo(id, partes.join('/'));
      if (nomes.length === 0) return;
      for (const c of nomes) v.caminhos.add(c);
    } else v.caminhos.add(partes.join('/'));
    if (v.caminhos.size > MAX_CAMINHOS) v.tudo = true;
    const t = agora();
    if (v.timer === null) v.primeira = t; else clearTimeout(v.timer);
    v.timer = setTimeout(() => { avisar(id, v); }, Math.max(0, Math.min(espera, v.primeira + esperaMax - t)));
    if (v.quieta) relerQuandoQuieta(id);
  }
  /** Abre o observador da pasta; se falhar, a tela é avisada (a atualização automática parou) e ele é tentado de novo depois. */
  function ligarObservador(id: number, v: Vigia, raiz: string): boolean {
    const vez = {};
    v.vez = vez;
    const aoFalhar = (): void => {
      if (vigias.get(id) !== v || v.vez !== vez) return;
      v.observador?.fechar();
      v.observador = null;
      v.vez = {};
      avisarDonos(id, { projetoId: id, caminhos: null, git: false, vigia: false }); // a tela relê o que sobrou e diz que parou
      agendarRetentativa(id, v, raiz);
    };
    try {
      v.observador = observar(raiz, (nome) => { if (v.vez === vez) anotar(id, v, nome); }, aoFalhar);
      return true;
    } catch {
      v.observador = null;
      agendarRetentativa(id, v, raiz);
      return false;
    }
  }
  function agendarRetentativa(id: number, v: Vigia, raiz: string): void {
    if (v.retentar) return;
    v.retentar = setTimeout(() => {
      v.retentar = null;
      if (vigias.get(id) !== v || v.observador) return;
      if (ligarObservador(id, v, raiz)) avisarDonos(id, { projetoId: id, caminhos: null, git: false, vigia: true });
    }, retentarMs);
    v.retentar.unref?.();
  }
  function fecharVigia(id: number): void {
    const v = vigias.get(id);
    if (!v) return;
    soltarQuieta(id);
    vigias.delete(id);
    if (v.timer) clearTimeout(v.timer);
    if (v.retentar) clearTimeout(v.retentar);
    v.vez = {};
    v.observador?.fechar();
    status.delete(id);
  }

  /** Liga (ou desliga) a vigia da pasta para esta página. dados: a pasta está sendo vigiada (false: atualização automática parada). */
  async function vigiar(dono: Dono, id: number, ligar: boolean): Promise<Resp<boolean>> {
    if (!ligar) {
      const v = vigias.get(id);
      const n = v?.donos.get(dono) ?? 0;
      if (v && n > 1) v.donos.set(dono, n - 1);
      else if (v) { v.donos.delete(dono); if (v.donos.size === 0) fecharVigia(id); }
      return ok(false);
    }
    if (d.caminhoDoProjeto(id) === null) return falha('Projeto não encontrado.');
    const existente = vigias.get(id);
    if (existente) {
      existente.donos.set(dono, (existente.donos.get(dono) ?? 0) + 1);
      await existente.ligando;
      return ok(existente.observador !== null);
    }
    const nova: Vigia = {
      donos: new Map([[dono, 1]]), ligando: Promise.resolve(false), observador: null, vez: {}, retentar: null,
      caminhos: new Set(), tudo: false, git: false, timer: null, primeira: 0, quieta: null,
    };
    vigias.set(id, nova);
    nova.ligando = raizDe(id).then((raiz) => {
      // desligada enquanto a pasta era resolvida, ou a pasta sumiu (a tela descobre ao ler)
      if (vigias.get(id) !== nova || raiz === null) return false;
      return ligarObservador(id, nova, raiz);
    }, () => false);
    return ok(await nova.ligando);
  }

  /** A página fechou, recarregou ou caiu: as vigias dela param. */
  function soltarDono(dono: Dono): void {
    for (const [id, v] of [...vigias]) {
      if (!v.donos.delete(dono)) continue;
      if (v.donos.size === 0) fecharVigia(id);
    }
  }

  return {
    listar, filtrar, alterados, ler, mostrarNaPasta, abrirNoExplorador, vigiar, soltarDono, gravar, desfazer, trazerDeVolta, esquecerArquivo,
    /** O projeto saiu do app. */
    esquecerProjeto(id: number): void {
      fecharVigia(id); status.delete(id); abertos.delete(id);
      for (const k of [...desfeitos.keys()]) if (k.startsWith(`${id}\0`)) desfeitos.delete(k);
      for (const k of [...reais.keys()]) if (k.startsWith(`${id}\0`)) reais.delete(k);
    },
    /** O git do app mudou arquivos ou o ramo (commit, puxar, trocar…): as marcas guardadas ficam velhas e quem vigia é avisado. */
    gitMudou(id: number): void {
      const g = status.get(id);
      if (g) { g.velho = true; g.geracao++; }
      if (vigias.get(id)?.quieta) relerQuandoQuieta(id);
      avisarDonos(id, { projetoId: id, caminhos: null, git: true });
    },
    /** Há um arquivo sendo gravado agora: o fim do app não corta a escrita no meio. */
    gravando: (): boolean => gravacoes > 0,
    /** Quantas vigias estão abertas (para os testes). */
    vigiando: (): number[] => [...vigias.keys()].filter((id) => vigias.get(id)!.observador !== null),
    parar(): void { for (const id of [...vigias.keys()]) fecharVigia(id); status.clear(); },
  };
}
