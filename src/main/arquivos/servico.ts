// O painel Arquivos e as abas de leitura, no main: listar, procurar, ler (com as mudanças desde o último commit), mostrar no
// Explorador e vigiar a pasta. O app só lê: nada aqui grava, move, abre com outro programa ou executa arquivo do projeto.
// Tudo o que a tela pede passa por resolverNoProjeto: nada fora da pasta do projeto é lido.
import { watch } from 'node:fs';
import type { LeituraArquivo, ListaPasta, MarcaGit, MudancaArquivos, ResultadoFiltro, Trecho } from '../../shared/arquivos.ts';
import { LIMITE_BYTES, LIMITE_LINHAS, MAX_FILTRO, escondida } from '../../shared/arquivos.ts';
import type { Resp } from '../../shared/api.ts';
import { trechosDaDiferenca, trechosDeArquivoNovo } from '../../shared/diff-linhas.ts';
import { raizReal, resolverNoProjeto } from './confinar.ts';
import type { ExecutorGit, StatusGit } from './git-status.ts';
import { lerStatus, versaoNoCommit } from './git-status.ts';
import { filtrarArvore, listarPasta, type LimitesFiltro } from './listar.ts';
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
  limitesFiltro?: LimitesFiltro;
}

export const CANAL_MUDOU = 'arquivos:mudou';
const VALIDADE_STATUS_MS = 2000; // sem vigia, o status do git vale por pouco tempo
const MAX_CAMINHOS = 200; // mais que isto numa leva: "muitos", e a tela relê o que mostra

/** Vigia de verdade: fs.watch recursivo (no Windows, uma só alça para a pasta inteira). */
export const observarPasta: Observar = (raiz, aoMudar, aoFalhar) => {
  const w = watch(raiz, { recursive: true, persistent: false }, (_tipo, nome) => { aoMudar(typeof nome === 'string' ? nome : null); });
  w.on('error', aoFalhar);
  return { fechar: () => { try { w.close(); } catch { /* já fechado */ } } };
};

interface Vigia {
  donos: Map<Dono, number>;
  observador: Observador | null;
  caminhos: Set<string>;
  tudo: boolean;
  git: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  primeira: number;
}

const ok = <T>(dados: T): Resp<T> => ({ ok: true, dados });
const falha = (erro: string): { ok: false; erro: string } => ({ ok: false, erro });
const FORA = 'Esse caminho fica fora da pasta do projeto.';
const INVALIDO = 'Caminho inválido.';

export type ServicoArquivos = ReturnType<typeof criarServicoArquivos>;

export function criarServicoArquivos(d: DepsArquivos) {
  const observar = d.observar ?? observarPasta;
  const espera = d.esperaMs ?? 300;
  const esperaMax = d.esperaMaxMs ?? 1500;
  const status = new Map<number, { quando: number; valor: Promise<StatusGit | null> }>();
  const vigias = new Map<number, Vigia>();

  async function raizDe(id: number): Promise<string | null> {
    const c = d.caminhoDoProjeto(id);
    return c === null ? null : raizReal(c);
  }
  function lerGit(id: number, raiz: string): Promise<StatusGit | null> {
    const guardado = status.get(id);
    if (guardado && (vigias.get(id)?.observador || Date.now() - guardado.quando < VALIDADE_STATUS_MS)) return guardado.valor;
    const git = d.git();
    const valor = git ? lerStatus(git, raiz).catch(() => null) : Promise.resolve(null);
    status.set(id, { quando: Date.now(), valor });
    return valor;
  }
  /** A raiz do projeto, ou a resposta de erro. */
  async function comRaiz<T>(id: number, fn: (raiz: string) => Promise<Resp<T>>): Promise<Resp<T>> {
    if (d.caminhoDoProjeto(id) === null) return falha('Projeto não encontrado.');
    const raiz = await raizDe(id);
    return raiz === null ? falha('A pasta do projeto não existe mais.') : fn(raiz);
  }

  async function listar(id: number, relativo: string): Promise<Resp<ListaPasta>> {
    return comRaiz(id, async (raiz) => {
      const r = await resolverNoProjeto(raiz, relativo);
      if (!r.ok) return falha(r.motivo === 'ausente' ? 'Essa pasta não existe mais.' : r.motivo === 'fora' ? FORA : INVALIDO);
      const git = await lerGit(id, raiz);
      try {
        const l = await listarPasta(raiz, r.caminho, relativo, git?.marcas ?? null);
        return ok({ ...l, git: git !== null });
      } catch (e) {
        const codigo = (e as NodeJS.ErrnoException)?.code;
        return falha(codigo === 'ENOTDIR' ? 'Isso não é uma pasta.' : codigo === 'ENOENT' ? 'Essa pasta não existe mais.' : 'Não foi possível ler a pasta.');
      }
    });
  }

  async function filtrar(id: number, texto: string): Promise<Resp<ResultadoFiltro>> {
    if (texto.length > MAX_FILTRO) return falha('Texto do filtro grande demais.');
    return comRaiz(id, async (raiz) => {
      const git = await lerGit(id, raiz);
      return ok(await filtrarArvore(raiz, texto, git?.marcas ?? null, d.limitesFiltro));
    });
  }

  async function mudancas(id: number, raiz: string, relativo: string, linhas: string[]): Promise<{ marca: MarcaGit | null; trechos: Trecho[] | null }> {
    const st = await lerGit(id, raiz);
    const info = st?.marcas.get(relativo);
    if (!st || !info) return { marca: null, trechos: null };
    if (info.marca === 'A') return { marca: 'A', trechos: trechosDeArquivoNovo(linhas.length) };
    const git = d.git();
    const antes = git ? await versaoNoCommit(git, raiz, info.origem ?? st.prefixo + relativo, LIMITE_BYTES + 1) : null;
    if (!antes || antes.length > LIMITE_BYTES || ehBinario(antes)) return { marca: 'M', trechos: null };
    const antigas = separarLinhas(decodificar(antes).texto);
    return { marca: 'M', trechos: antigas.length > LIMITE_LINHAS ? null : trechosDaDiferenca(antigas, linhas) };
  }

  async function ler(id: number, relativo: string): Promise<Resp<LeituraArquivo>> {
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
      const m = b.cortado ? { marca: (await lerGit(id, raiz))?.marcas.get(relativo)?.marca ?? null, trechos: null } : await mudancas(id, raiz, relativo, b.linhas);
      return ok({ tipo: 'texto', texto: b.texto, codificacao: b.codificacao, cortado: b.cortado, marca: m.marca, trechos: m.trechos });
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
  function avisar(id: number, v: Vigia): void {
    v.timer = null;
    const m: MudancaArquivos = { projetoId: id, caminhos: v.tudo ? null : [...v.caminhos], git: v.git };
    v.caminhos.clear();
    v.tudo = false;
    v.git = false;
    status.delete(id); // as marcas podem ter mudado
    for (const dono of v.donos.keys()) {
      try { if (!dono.isDestroyed()) dono.send(CANAL_MUDOU, m); } catch { /* página fechando */ }
    }
  }
  function anotar(id: number, v: Vigia, nome: string | null): void {
    if (vigias.get(id) !== v) return;
    const partes = nome === null ? null : nome.split(/[\\/]/).filter(Boolean);
    if (partes === null || partes.length === 0) v.tudo = true;
    else if (partes[0]!.toLowerCase() === '.git') { v.git = true; if (partes.length === 1) v.caminhos.add('.git'); }
    else if (partes.slice(0, -1).some(escondida)) return; // dentro de uma pasta que o painel não mostra
    else v.caminhos.add(partes.join('/'));
    if (v.caminhos.size > MAX_CAMINHOS) v.tudo = true;
    const agora = Date.now();
    if (v.timer === null) v.primeira = agora; else clearTimeout(v.timer);
    v.timer = setTimeout(() => { avisar(id, v); }, Math.max(0, Math.min(espera, v.primeira + esperaMax - agora)));
  }
  function fecharVigia(id: number): void {
    const v = vigias.get(id);
    if (!v) return;
    vigias.delete(id);
    if (v.timer) clearTimeout(v.timer);
    v.observador?.fechar();
    status.delete(id);
  }

  async function vigiar(dono: Dono, id: number, ligar: boolean): Promise<Resp<null>> {
    if (!ligar) {
      const v = vigias.get(id);
      const n = v?.donos.get(dono) ?? 0;
      if (v && n > 1) v.donos.set(dono, n - 1);
      else if (v) { v.donos.delete(dono); if (v.donos.size === 0) fecharVigia(id); }
      return ok(null);
    }
    if (d.caminhoDoProjeto(id) === null) return falha('Projeto não encontrado.');
    let v = vigias.get(id);
    if (v) { v.donos.set(dono, (v.donos.get(dono) ?? 0) + 1); return ok(null); }
    const nova: Vigia = { donos: new Map([[dono, 1]]), observador: null, caminhos: new Set(), tudo: false, git: false, timer: null, primeira: 0 };
    v = nova;
    vigias.set(id, nova);
    status.delete(id);
    const raiz = await raizDe(id);
    if (vigias.get(id) !== nova) return ok(null); // desligada enquanto a pasta era resolvida
    if (raiz === null) return ok(null); // a pasta sumiu: a tela descobre ao ler
    try {
      nova.observador = observar(raiz, (nome) => { anotar(id, nova, nome); }, () => {
        // a pasta foi apagada ou ficou inacessível: avisa uma vez e para de vigiar (a tela relê e mostra o que sobrou)
        nova.observador?.fechar();
        nova.observador = null;
        anotar(id, nova, null);
      });
    } catch { /* sem vigia: a tela continua, só não se atualiza sozinha */ }
    return ok(null);
  }

  /** A página fechou, recarregou ou caiu: as vigias dela param. */
  function soltarDono(dono: Dono): void {
    for (const [id, v] of [...vigias]) {
      if (!v.donos.delete(dono)) continue;
      if (v.donos.size === 0) fecharVigia(id);
    }
  }

  return {
    listar, filtrar, ler, mostrarNaPasta, vigiar, soltarDono,
    /** O projeto saiu do app. */
    esquecerProjeto(id: number): void { fecharVigia(id); status.delete(id); },
    /** Quantas vigias estão abertas (para os testes). */
    vigiando: (): number[] => [...vigias.keys()].filter((id) => vigias.get(id)!.observador !== null),
    parar(): void { for (const id of [...vigias.keys()]) fecharVigia(id); status.clear(); },
  };
}
