// Gravar o arquivo aberto na aba, no lugar: o mesmo arquivo, nunca um temporário, nunca outro nome. Antes de gravar, confere
// pelo hash que o disco ainda tem o que a aba leu. Os bytes a gravar vêm de gravar.ts.
import { constants } from 'node:fs';
import { open, stat, type FileHandle } from 'node:fs/promises';
import { LIMITE_BYTES } from '../../shared/arquivos.ts';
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

/**
 * Grava no lugar: abre o arquivo que existe (nunca cria), lê tudo, confere o hash com `versao` e só então escreve o que
 * `fazer` devolver, pela mesma alça. Devolve os bytes de antes (para trazer de volta) e o hash novo.
 */
export async function gravarNoLugar(caminho: string, versao: string, fazer: (atuais: Uint8Array) => Feito<Uint8Array>):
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
    const agora = await f.stat();
    if (agora.size !== st.size || agora.mtimeMs !== st.mtimeMs) return falha(MUDOU, 'mudou');
    let escritos = 0;
    while (escritos < r.dados.length) escritos += (await f.write(r.dados, escritos, r.dados.length - escritos, escritos)).bytesWritten;
    await f.truncate(r.dados.length);
    await f.sync();
    return { ok: true, dados: { versao: versaoDe(r.dados), antes: atuais } };
  } catch {
    return falha('Não foi possível gravar o arquivo.');
  } finally {
    await f.close().catch(() => {});
  }
}
