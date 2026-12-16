// Gravar o arquivo aberto na aba, no lugar: o mesmo arquivo, nunca um temporário, nunca outro nome. Antes de gravar, confere
// pelo hash que o disco ainda tem o que a aba leu. Os bytes a gravar vêm de gravar.ts. Enquanto grava, o conteúdo de antes fica
// guardado fora do projeto (gravarComCopia): se o disco enche no meio, o arquivo volta ao que era.
import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open, readFile, readdir, rm, stat, unlink, writeFile, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { INCOMPLETO, LIMITE_BYTES } from '../../shared/arquivos.ts';
import { versaoDe } from './gravar.ts';

export const MUDOU = 'O arquivo mudou no disco depois que foi aberto.';
export const NAO_EDITAVEL = 'Este arquivo não pode ser editado no app.';
export const SUMIU = 'Esse arquivo não existe mais.';
const SO_LEITURA = 'O arquivo está marcado como somente leitura no Windows.';

/** 'mudou': o disco não é o lido; 'codificacao': o arquivo só ASCII ganhou um acento e falta a pessoa escolher o formato. */
export type CodigoFeito = 'mudou' | 'codificacao';
export type Feito<T> = { ok: true; dados: T } | { ok: false; erro: string; codigo?: CodigoFeito };
const falha = (erro: string, codigo?: CodigoFeito): { ok: false; erro: string; codigo?: CodigoFeito } => (codigo ? { ok: false, erro, codigo } : { ok: false, erro });

/**
 * UV_FS_O_EXLOCK, do libuv (o Node não exporta a constante): no Windows, abre sem compartilhar. Enquanto a alça está aberta,
 * nenhum outro programa abre o arquivo (nem para ler), nem o apaga ou renomeia. Conferido no Node 24.18 e no Electron 43.3.
 */
const SEM_COMPARTILHAR = 0x10000000;
const TENTATIVAS_EXCLUSIVA = 12;
const ESPERA_EXCLUSIVA_MS = 25;
/** A alça para gravar: a exclusiva; se outro programa mantém o arquivo aberto (~0,3 s tentando), a comum, e aí o tamanho e a
 * data são conferidos de novo antes de escrever. */
async function abrirParaGravar(caminho: string): Promise<FileHandle> {
  if (process.platform === 'win32') {
    for (let i = 0; i < TENTATIVAS_EXCLUSIVA; i++) {
      try { return await open(caminho, constants.O_RDWR | SEM_COMPARTILHAR); } catch (e) {
        if ((e as NodeJS.ErrnoException)?.code !== 'EBUSY') throw e;
        await new Promise((r) => setTimeout(r, ESPERA_EXCLUSIVA_MS));
      }
    }
  }
  return open(caminho, 'r+'); // r+: nunca cria o arquivo
}

function erroAoAbrir(codigo: string | undefined): string {
  if (codigo === 'ENOENT') return SUMIU;
  if (codigo === 'EPERM' || codigo === 'EACCES') return 'Sem permissão para gravar o arquivo.';
  return codigo === 'EBUSY' ? 'Outro programa está usando o arquivo.' : 'Não foi possível gravar o arquivo.';
}

/** O arquivo aberto passa a ter só `dados`: escreve por cima, corta o que sobrar e manda para o disco. */
async function escreverTudo(f: FileHandle, dados: Uint8Array): Promise<void> {
  let escritos = 0;
  while (escritos < dados.length) {
    const { bytesWritten } = await f.write(dados, escritos, dados.length - escritos, escritos);
    if (bytesWritten === 0) throw new Error('O disco não aceitou nada.'); // sem isto, tentaria para sempre
    escritos += bytesWritten;
  }
  await f.truncate(dados.length);
  await f.sync();
}

/** Na pasta das cópias, um arquivo vazio com este começo e o nome de uma cópia: a gravação dela deu certo, e ela pode sair. */
const PODE_APAGAR = 'pode-apagar ';
const NOME_DA_COPIA = /^\d+-[0-9a-f]{8} ./;
const marcaDe = (copia: string): string => path.join(path.dirname(copia), PODE_APAGAR + path.basename(copia));
/** Apaga a cópia e a marca dela; se outro programa está com a cópia, tenta mais `vezes` (10: cerca de 1 s). */
async function apagarComMarca(copia: string, vezes: number): Promise<void> {
  try { for (const x of [copia, marcaDe(copia)]) await rm(x, { recursive: true, force: true, maxRetries: vezes, retryDelay: 20 }); } catch { /* com a marca, sai depois */ }
}
/** As pastas com uma limpeza em andamento. */
const limpando = new Set<string>();
/**
 * As cópias marcadas que ainda estão em `pasta`. Sem a marca, nenhuma é apagada: pode ser a única com o que o arquivo tinha.
 * Uma limpeza por vez, e uma tentativa por cópia: numa pasta que não deixa apagar, limpezas somadas não acabariam nunca. A cópia
 * marcada durante a limpeza, se não entrar nela, sai na seguinte (a próxima gravação que der certo, ou o app abrindo).
 */
export async function apagarCopiasMarcadas(pasta: string): Promise<void> {
  if (limpando.has(pasta)) return;
  limpando.add(pasta);
  try {
    for (const nome of await readdir(pasta).catch((): string[] => [])) {
      const copia = nome.startsWith(PODE_APAGAR) ? nome.slice(PODE_APAGAR.length) : '';
      if (NOME_DA_COPIA.test(copia)) await apagarComMarca(path.join(pasta, copia), 0);
    }
  } finally { limpando.delete(pasta); }
}
/**
 * A cópia já não serve. Quase sempre ela sai na hora; se outro programa a está lendo (um antivírus, um backup), quem salvou não
 * espera, e ela sai logo depois. `deuCerto`: a gravação terminou, e a cópia que nem assim saiu é apagada mais tarde.
 */
async function largarCopia(copia: string, deuCerto: boolean): Promise<void> {
  try { await unlink(copia); } catch {
    if (deuCerto) await writeFile(marcaDe(copia), '').catch(() => {});
    void apagarComMarca(copia, 10);
  }
}

/** Guarda `antes` num arquivo novo em `pasta`, já no disco: o caminho dele, ou null se não deu. */
async function guardarCopia(pasta: string, caminho: string, antes: Uint8Array): Promise<string | null> {
  // o fim do nome: com a extensão, a cópia abre no programa certo; inteiro, poderia passar do limite do Windows
  const copia = path.join(pasta, `${Date.now()}-${randomBytes(4).toString('hex')} ${path.basename(caminho).slice(-100)}`);
  let f: FileHandle;
  try {
    await mkdir(pasta, { recursive: true });
    f = await open(copia, 'wx'); // nunca por cima de outra cópia
  } catch { return null; }
  try {
    await escreverTudo(f, antes);
    await f.close();
    return copia;
  } catch {
    await f.close().catch(() => {});
    await largarCopia(copia, false); // pela metade, não serve
    return null;
  }
}

/** Põe de volta o que o arquivo tinha e o relê: true só se tudo foi para o disco e ele está como antes, byte a byte. */
async function porDeVolta(f: FileHandle, antes: Uint8Array): Promise<boolean> {
  try {
    await escreverTudo(f, antes);
    const agora = new Uint8Array(antes.length + 1);
    let lidos = 0;
    for (let n = 1; n > 0; lidos += n) n = (await f.read(agora, lidos, agora.length - lidos, lidos)).bytesRead;
    return lidos === antes.length && versaoDe(agora.subarray(0, lidos)) === versaoDe(antes);
  } catch {
    // o que cresceu para o texto novo são zeros, e com zeros o app não abriria mais o arquivo como texto. Só corta: o que ficou
    // menor que o de antes, levado ao tamanho dele, é que ganharia zeros
    try { if ((await f.stat()).size > antes.length) await f.truncate(antes.length); } catch { /* fica como está */ }
    return false;
  }
}

async function mesmoDisco(f: FileHandle, outro: string): Promise<boolean> {
  try { return (await f.stat()).dev === (await stat(outro)).dev; } catch { return false; }
}

/**
 * Escreve `novos` por cima de `antes`, o que o arquivo tem, e o fecha. O arquivo é sempre o mesmo (as permissões, os links e
 * quem está com ele aberto não mudam), e por isso há um momento em que ele não tem nem um conteúdo nem o outro: nele, `antes`
 * está guardado em `pasta`. A cópia sai quando a gravação termina ou o arquivo volta ao que era; se nada disso deu, ela fica,
 * e o erro diz onde.
 *
 * O lugar para crescer é pedido antes de escrever por cima: no disco cheio, quase sempre é aí que falha, com o arquivo inteiro.
 * Se falta lugar no disco em que está a cópia, pode ter sido ela que o tomou: ela sai, e o arquivo é gravado sem ela. Também é
 * sem ela se não dá para guardá-la (`pasta` null, ou o disco do sistema cheio): `antes` continua na memória para voltar, e
 * recusar deixaria a pessoa sem salvar num disco que pode estar bom.
 */
async function gravarComCopia(f: FileHandle, caminho: string, antes: Uint8Array, novos: Uint8Array, pasta: string | null,
  mudou: () => Promise<boolean>): Promise<Feito<null>> {
  let copia = pasta === null ? null : await guardarCopia(pasta, caminho, antes);
  const incompleto = (porque: string): Feito<null> => falha(`${porque} ${INCOMPLETO}${copia === null
    ? ', e não deu para guardar o que ele tinha antes.' : `. O que ele tinha antes está guardado em ${copia}`}`);
  // a última conferência, depois da cópia: entre ela e a primeira escrita não há mais nada
  const conferido = await mudou().catch(() => null);
  if (conferido !== false) {
    if (copia !== null) await largarCopia(copia, false);
    return conferido ? falha(MUDOU, 'mudou') : falha('Não foi possível gravar o arquivo.');
  }
  for (;;) {
    try {
      if (novos.length > antes.length) await f.truncate(novos.length);
      await escreverTudo(f, novos);
      break;
    } catch (e) {
      const cheio = (e as NodeJS.ErrnoException)?.code === 'ENOSPC';
      const porque = cheio ? 'Não foi possível gravar: o disco está cheio.' : 'Não foi possível gravar o arquivo.';
      if (!(await porDeVolta(f, antes))) {
        if (copia === null && pasta !== null) copia = await guardarCopia(pasta, caminho, antes); // o de antes só está na memória: mais uma tentativa
        return incompleto(porque);
      }
      // o arquivo da pessoa ainda está aberto aqui: por uma cópia presa, a espera é de no máximo 0,2 s
      if (cheio && copia !== null && await mesmoDisco(f, copia)
        && await rm(copia, { recursive: true, force: true, maxRetries: 4, retryDelay: 20 }).then(() => true, () => false)) { copia = null; continue; }
      if (copia !== null) await largarCopia(copia, false);
      return falha(`${porque} O arquivo continua como estava.`);
    }
  }
  try { await f.close(); } catch {
    // já tinha ido para o disco: vale o que está nele
    const noDisco = await readFile(caminho).catch(() => null);
    if (noDisco === null || versaoDe(noDisco) !== versaoDe(novos)) return incompleto('Não foi possível gravar o arquivo.');
  }
  if (copia !== null) await largarCopia(copia, true);
  if (pasta !== null) void apagarCopiasMarcadas(pasta); // as que ficaram de outras gravações; ninguém espera
  return { ok: true, dados: null };
}

/**
 * Grava no lugar: abre o arquivo que existe (nunca cria), lê tudo, confere o hash com `versao` e só então escreve o que
 * `fazer` devolver, pela mesma alça. Devolve os bytes de antes (para trazer de volta) e o hash novo. `pastaCopias`: onde fica
 * a cópia de segurança durante a gravação (gravarComCopia), fora de qualquer projeto; null: sem cópia.
 */
export async function gravarNoLugar(caminho: string, versao: string, fazer: (atuais: Uint8Array) => Feito<Uint8Array>, pastaCopias: string | null = null):
Promise<Feito<{ versao: string; antes: Uint8Array }>> {
  try {
    const st = await stat(caminho);
    if (!st.isFile()) return falha(NAO_EDITAVEL);
    if ((st.mode & 0o200) === 0) return falha(SO_LEITURA);
  } catch (e) {
    return falha((e as NodeJS.ErrnoException)?.code === 'ENOENT' ? SUMIU : 'Não foi possível gravar o arquivo.');
  }
  let f: FileHandle;
  try { f = await abrirParaGravar(caminho); } catch (e) { return falha(erroAoAbrir((e as NodeJS.ErrnoException)?.code)); }
  try {
    const st = await f.stat();
    if (!st.isFile()) return falha(NAO_EDITAVEL);
    if (st.size > LIMITE_BYTES) return falha(MUDOU, 'mudou');
    const atuais = new Uint8Array(st.size);
    let lidos = 0;
    while (lidos < atuais.length) {
      const { bytesRead } = await f.read(atuais, lidos, atuais.length - lidos, lidos);
      if (bytesRead === 0) break;
      lidos += bytesRead;
    }
    if (lidos !== atuais.length || versaoDe(atuais) !== versao) return falha(MUDOU, 'mudou');
    const r = fazer(atuais);
    if (!r.ok) return r;
    // com a alça comum, outro programa pode ter escrito depois da leitura: o tamanho ou a data mudaram, nada é gravado
    const mudou = async (): Promise<boolean> => { const agora = await f.stat(); return agora.size !== st.size || agora.mtimeMs !== st.mtimeMs; };
    const g = await gravarComCopia(f, caminho, atuais, r.dados, pastaCopias, mudou);
    return g.ok ? { ok: true, dados: { versao: versaoDe(r.dados), antes: atuais } } : g;
  } catch {
    return falha('Não foi possível gravar o arquivo.');
  } finally {
    await f.close().catch(() => {});
  }
}
