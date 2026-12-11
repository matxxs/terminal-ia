// O painel Arquivos e as abas de arquivo, no main: listar, procurar, ler (com as mudanças desde o último commit), mostrar no
// Explorador, vigiar a pasta e gravar o arquivo aberto na aba. Só grava o arquivo que a página leu, quando a pessoa salva ou
// desfaz um trecho, e só se o disco ainda tem o que ela leu (gravar.ts); nada aqui cria, move, abre com outro programa ou
// executa arquivo do projeto. Tudo o que a tela pede passa por resolverNoProjeto: nada fora da pasta do projeto é lido.
// Listar e ler nunca esperam pelo git (num repositório grande o status leva segundos): vão com as marcas que já se tem, ou
// com git 'lendo', e a tela pede de novo com `esperar`. Quando o status relido muda, as páginas que vigiam são avisadas.
import { watch } from 'node:fs';
import type { EstadoGit, LeituraArquivo, ListaPasta, MudancaArquivos, PedacoDesfazer, ResultadoFiltro, Trecho } from '../../shared/arquivos.ts';
import { LIMITE_BYTES, LIMITE_LINHAS, MAX_FILTRO, MAX_TEXTO, escondida, pedacosValidos } from '../../shared/arquivos.ts';
import type { Resp } from '../../shared/api.ts';
import { quebraDoTexto } from '../../shared/codificar.ts';
import { trechosDaDiferenca, trechosDeArquivoNovo } from '../../shared/diff-linhas.ts';
import { raizReal, resolverNoProjeto } from './confinar.ts';
import type { ExecutorGit, InfoGit, StatusGit } from './git-status.ts';
import { lerStatus, versaoNoCommit } from './git-status.ts';
import { NAO_EDITAVEL, SUMIU, bytesNovos, desfazerNasLinhas, gravarNoLugar, semPerda, versaoDe, type Feito } from './gravar.ts';
import { filtrarArvore, listarPasta, type FsLeitura, type LimitesFiltro } from './listar.ts';
import { decodificar, ehBinario, lerComeco, separarLinhas, textoDeBytes } from './texto.ts';

/** Quem recebe as mudanças: a página (webContents). */
export interface Dono { send(canal: string, ...args: unknown[]): void; isDestroyed(): boolean }
export interface Observador { fechar(): void }
export type Observar = (raiz: string, aoMudar: (nome: string | null) => void, aoFalhar: () => void) => Observador;

export interface DepsArquivos {
  caminhoDoProjeto(id: number): string | null;
  /** O git do PATH; null: sem marcas. Pedido só quando precisa. */
  git(): ExecutorGit | null;
  mostrarNaPasta(caminho: string): void;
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
}

/** O que o git disse da pasta do projeto. */
type Git = { estado: 'sim'; st: StatusGit } | { estado: 'nao' } | { estado: 'demorou' };
interface StatusGuardado {
  valor: Git | null;
  quando: number;
  /** A pasta mudou depois da leitura: vale até chegar o novo. */
  velho: boolean;
  geracao: number;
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

  async function raizDe(id: number): Promise<string | null> {
    const c = d.caminhoDoProjeto(id);
    return c === null ? null : raizReal(c);
  }

  // ---------- o status do git, guardado por projeto ----------
  function guardado(id: number): StatusGuardado {
    let g = status.get(id);
    if (!g) { g = { valor: null, quando: 0, velho: false, geracao: 0, lendo: null }; status.set(id, g); }
    return g;
  }
  function valido(id: number, g: StatusGuardado): boolean {
    const prazo = vigias.get(id)?.observador ? VALIDADE_VIGIADO_MS : VALIDADE_STATUS_MS;
    return g.valor !== null && !g.velho && agora() - g.quando < prazo;
  }
  /** Lê o status (um por vez por projeto). Se ele mudou, avisa quem vigia: a tela relê com as marcas novas. */
  function reler(id: number, raiz: string): Promise<Git> {
    const g = guardado(id);
    if (g.lendo) return g.lendo;
    const geracao = g.geracao;
    const git = d.git();
    if (!git) { // sem git no PATH: já se sabe, sem esperar
      Object.assign(g, { valor: { estado: 'nao' }, quando: agora(), velho: false });
      return Promise.resolve(g.valor!);
    }
    const lido = lerStatus(git, raiz).catch(() => null);
    g.lendo = lido.then((r): Git => {
      const novo: Git = r === null ? { estado: 'nao' } : r === 'demorou' ? { estado: 'demorou' } : { estado: 'sim', st: r };
      if (status.get(id) !== g) return novo; // o projeto foi esquecido enquanto o git respondia
      const mudou = g.valor !== null && !mesmoGit(g.valor, novo);
      Object.assign(g, { valor: novo, quando: agora(), velho: g.geracao !== geracao, lendo: null });
      if (mudou) avisarDonos(id, { projetoId: id, caminhos: [], git: true });
      return novo;
    });
    return g.lendo;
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
        const l = await listarPasta(raiz, r.caminho, relativo, marcasDe(git), { limite: d.limitePasta, fs: d.fs });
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

  /** Arquivo alterado: os trechos desde o último commit (precisa do git: só com `esperar`). */
  async function comparar(st: StatusGit, raiz: string, relativo: string, info: InfoGit, linhas: string[]):
  Promise<{ trechos: Trecho[] | null; git: EstadoGit; demais: boolean }> {
    const git = d.git();
    const antes = git ? await versaoNoCommit(git, raiz, info.origem ?? st.prefixo + relativo, LIMITE_BYTES + 1) : null;
    if (antes === 'demorou') return { trechos: null, git: 'demorou', demais: false };
    if (!antes || antes.length > LIMITE_BYTES || ehBinario(antes)) return { trechos: null, git: 'sim', demais: false };
    const antigas = separarLinhas(decodificar(antes).texto);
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
      const b = textoDeBytes(lido.bytes, lido.total);
      if (b.tipo === 'binario') return ok(b);
      const bloqueio: Bloqueio | null = b.cortado ? 'grande' : !semPerda(lido.bytes) ? 'formato' : lido.somenteLeitura ? 'so-leitura' : null;
      abrir(id, r.caminho, bloqueio);
      const git = esperar ? await gitEsperando(id, raiz) : gitAgora(id, raiz);
      const info = git?.estado === 'sim' ? git.st.marcas.get(relativo) : undefined;
      const base = { tipo: 'texto' as const, texto: b.texto, codificacao: b.codificacao, cortado: b.cortado, marca: info?.marca ?? null,
        trechos: null, git: estadoDe(git), demais: false, versao: bloqueio === null ? versaoDe(lido.bytes) : null,
        quebra: quebraDoTexto(b.texto), bloqueio: bloqueio === null ? null : BLOQUEIOS[bloqueio] };
      if (!info || git?.estado !== 'sim') return ok(base);
      // novo: todas as linhas mostradas são novas, também no arquivo grande que veio só o começo
      if (info.marca === 'A') return ok({ ...base, trechos: trechosDeArquivoNovo(b.linhas.length) });
      if (b.cortado) return ok(base);
      if (!esperar) return ok({ ...base, git: 'lendo' }); // a comparação pede o git: a tela lê de novo esperando
      return ok({ ...base, ...(await comparar(git.st, raiz, relativo, info, b.linhas)) });
    });
  }

  // ---------- gravar: só o arquivo que a página leu, e só se o disco ainda tem o que ela leu ----------
  /** Os arquivos lidos como texto, pelo caminho real, com o bloqueio da última leitura (null: dá para editar). */
  const abertos = new Map<number, Map<string, Bloqueio | null>>();
  /** O último desfazer de cada arquivo: os bytes de antes e o hash de depois (trazer de volta só vale com o disco assim). */
  const desfeitos = new Map<string, { antes: Uint8Array; depois: string }>();
  const chave = (id: number, caminho: string): string => `${id}\0${caminho}`;
  function abrir(id: number, caminho: string, bloqueio: Bloqueio | null): void {
    let m = abertos.get(id);
    if (!m) { m = new Map(); abertos.set(id, m); }
    m.set(caminho, bloqueio);
  }

  async function comAberto<T>(id: number, relativo: string, fn: (raiz: string, caminho: string) => Promise<Resp<T>>): Promise<Resp<T>> {
    return comRaiz(id, async (raiz) => {
      const r = await resolverNoProjeto(raiz, relativo);
      if (!r.ok) return falha(r.motivo === 'ausente' ? SUMIU : r.motivo === 'fora' ? FORA : INVALIDO);
      const bloqueio = abertos.get(id)?.get(r.caminho);
      if (bloqueio === undefined) return falha('Esse arquivo não está aberto no app.');
      if (bloqueio === 'grande' || bloqueio === 'formato') return falha(NAO_EDITAVEL);
      return fn(raiz, r.caminho);
    });
  }
  /** Feito → resposta; o que foi gravado deixa de poder ser trazido de volta, a não ser que `desfeito` diga o contrário. */
  function respostaDe(id: number, caminho: string, r: Feito<{ versao: string; antes: Uint8Array }>, desfeito = false): Resp<{ versao: string }> {
    if (!r.ok) return r;
    if (desfeito) desfeitos.set(chave(id, caminho), { antes: r.dados.antes, depois: r.dados.versao });
    else desfeitos.delete(chave(id, caminho));
    return ok({ versao: r.dados.versao });
  }
  /** Os bytes de agora ainda podem ser lidos e gravados sem perda? (o hash já confere com a leitura; isto é só garantia) */
  const editavel = (atuais: Uint8Array): { ok: false; erro: string } | null => (semPerda(atuais) && !ehBinario(atuais) ? null : falha(NAO_EDITAVEL));

  /** Salvar: grava `texto` (com "\n") no lugar do arquivo, no formato dele, se o disco ainda tem a `versao` lida. */
  async function gravar(id: number, relativo: string, texto: string, versao: string): Promise<Resp<{ versao: string }>> {
    if (texto.length > MAX_TEXTO) return falha('Texto grande demais.');
    return comAberto(id, relativo, async (_raiz, caminho) => respostaDe(id, caminho, await gravarNoLugar(caminho, versao, (atuais) => {
      const nao = editavel(atuais);
      if (nao) return nao;
      const b = bytesNovos(atuais, texto);
      return b.ok ? { ok: true, dados: b.bytes } : b;
    })));
  }

  /** Desfazer: volta os pedaços (trechos inteiros ou linhas marcadas) ao último commit. Os trechos têm de ser os de agora. */
  async function desfazer(id: number, relativo: string, versao: string, pedacos: PedacoDesfazer[]): Promise<Resp<{ versao: string }>> {
    if (!pedacosValidos(pedacos)) return falha('Trechos inválidos.');
    return comAberto(id, relativo, async (raiz, caminho) => {
      const git = await gitEsperando(id, raiz);
      const info = git.estado === 'sim' ? git.st.marcas.get(relativo) : undefined;
      const exec = d.git();
      if (git.estado !== 'sim' || info?.marca !== 'M' || !exec) return falha(SEM_COMMIT);
      const head = await versaoNoCommit(exec, raiz, info.origem ?? git.st.prefixo + relativo, LIMITE_BYTES + 1);
      if (head === 'demorou') return falha('O git demorou para responder. Tente de novo.');
      if (!head || head.length > LIMITE_BYTES || ehBinario(head)) return falha(SEM_COMMIT);
      const antigas = separarLinhas(decodificar(head).texto);
      const r = await gravarNoLugar(caminho, versao, (atuais) => {
        const nao = editavel(atuais);
        if (nao) return nao;
        const { texto } = decodificar(atuais);
        const trechos = trechosDaDiferenca(antigas, separarLinhas(texto));
        if (!trechos || !pedacos.every((p) => trechos.some((t) => mesmoTrecho(t, p.trecho)))) return { ok: false, erro: MARCAS_MUDARAM, codigo: 'mudou' };
        const b = bytesNovos(atuais, desfazerNasLinhas(texto.split(/\r\n|\r|\n/), pedacos).join('\n'));
        return b.ok ? { ok: true, dados: b.bytes } : b;
      });
      return respostaDe(id, caminho, r, true);
    });
  }

  /** Trazer de volta: os bytes exatos de antes do último desfazer, se o arquivo ainda está como o desfazer deixou. */
  async function trazerDeVolta(id: number, relativo: string, versao: string): Promise<Resp<{ versao: string }>> {
    return comAberto(id, relativo, async (_raiz, caminho) => {
      const s = desfeitos.get(chave(id, caminho));
      if (!s || s.depois !== versao) return falha('Não há o que trazer de volta.');
      return respostaDe(id, caminho, await gravarNoLugar(caminho, versao, () => ({ ok: true, dados: s.antes })));
    });
  }

  async function mostrarNaPasta(id: number, relativo: string): Promise<Resp<null>> {
    return comRaiz(id, async (raiz) => {
      const r = await resolverNoProjeto(raiz, relativo);
      if (!r.ok) return falha(r.motivo === 'ausente' ? 'Esse arquivo não existe mais.' : r.motivo === 'fora' ? FORA : INVALIDO);
      d.mostrarNaPasta(r.caminho); // o Explorador com o arquivo selecionado: nunca abre nem executa o arquivo
      return ok(null);
    });
  }

  // ---------- vigia: uma por projeto, enquanto alguma página tem o painel ou um arquivo dele aberto ----------
  function avisarDonos(id: number, m: MudancaArquivos): void {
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
  function anotar(id: number, v: Vigia, nome: string | null): void {
    if (vigias.get(id) !== v) return;
    const partes = nome === null ? null : nome.split(/[\\/]/).filter(Boolean);
    if (partes === null || partes.length === 0) v.tudo = true;
    else if (partes[0]!.toLowerCase() === '.git') { v.git = true; if (partes.length === 1) v.caminhos.add('.git'); }
    else if (partes.slice(0, -1).some(escondida)) return; // dentro de uma pasta que o painel não mostra
    else v.caminhos.add(partes.join('/'));
    if (v.caminhos.size > MAX_CAMINHOS) v.tudo = true;
    const t = agora();
    if (v.timer === null) v.primeira = t; else clearTimeout(v.timer);
    v.timer = setTimeout(() => { avisar(id, v); }, Math.max(0, Math.min(espera, v.primeira + esperaMax - t)));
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
      caminhos: new Set(), tudo: false, git: false, timer: null, primeira: 0,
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
    listar, filtrar, ler, mostrarNaPasta, vigiar, soltarDono, gravar, desfazer, trazerDeVolta,
    /** O projeto saiu do app. */
    esquecerProjeto(id: number): void {
      fecharVigia(id); status.delete(id); abertos.delete(id);
      for (const k of [...desfeitos.keys()]) if (k.startsWith(`${id}\0`)) desfeitos.delete(k);
    },
    /** Quantas vigias estão abertas (para os testes). */
    vigiando: (): number[] => [...vigias.keys()].filter((id) => vigias.get(id)!.observador !== null),
    parar(): void { for (const id of [...vigias.keys()]) fecharVigia(id); status.clear(); },
  };
}
