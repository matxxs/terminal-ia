// Gravar o arquivo aberto na aba, no lugar e no formato em que estava: o mesmo arquivo (nunca um temporário, nunca outro
// nome), a mesma codificação (BOM e ordem dos bytes inclusive), a quebra de cada linha que não mudou e, no que não mudou,
// os mesmos bytes. Antes de gravar, confere pelo hash que o disco ainda tem o que a aba leu.
import { createHash } from 'node:crypto';
import { open, stat } from 'node:fs/promises';
import type { PedacoDesfazer, Trecho } from '../../shared/arquivos.ts';
import { LIMITE_BYTES, unidadesDoTrecho } from '../../shared/arquivos.ts';
import { FIM_DA_QUEBRA, codificar, invalidoPara, mensagemDoInvalido, quebraDoTexto, type Formato } from '../../shared/codificar.ts';
import { trechosDaDiferenca } from '../../shared/diff-linhas.ts';
import { decodificar } from './texto.ts';

export const MUDOU = 'O arquivo mudou no disco depois que foi aberto.';
export const SO_LEITURA = 'O arquivo está marcado como somente leitura no Windows.';
export const NAO_EDITAVEL = 'Este arquivo não pode ser editado no app.';
export const SUMIU = 'Esse arquivo não existe mais.';
const GRANDE_DEMAIS = 'Com as mudanças, o arquivo passaria de 1 MB, o limite do app para editar.';

export type Feito<T> = { ok: true; dados: T } | { ok: false; erro: string; codigo?: 'mudou' };
const falha = (erro: string, codigo?: 'mudou'): { ok: false; erro: string; codigo?: 'mudou' } => (codigo ? { ok: false, erro, codigo } : { ok: false, erro });

export const versaoDe = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** O formato dos bytes como o app os lê (texto.ts: decodificar). */
export function formatoDe(bytes: Uint8Array): Formato {
  const { codificacao } = decodificar(bytes);
  if (codificacao === 'UTF-16') return bytes[0] === 0xff ? 'utf-16le' : 'utf-16be';
  return codificacao === 'UTF-8 com BOM' ? 'utf-8-bom' : codificacao === 'UTF-8' ? 'utf-8' : 'windows-1252';
}

/** Lido e gravado de novo sem mudança, dá os mesmos bytes? Se não (UTF-16 com byte sobrando, metade de um par…), não edita. */
export function semPerda(bytes: Uint8Array): boolean {
  const r = codificar(decodificar(bytes).texto, formatoDe(bytes));
  return r.ok && r.bytes.length === bytes.length && r.bytes.every((b, i) => b === bytes[i]);
}

/** O texto em linhas, cada uma com a quebra que a segue; a última nunca tem quebra (pode ser vazia). */
function comQuebras(texto: string): { t: string; fim: string }[] {
  const r: { t: string; fim: string }[] = [];
  const re = /\r\n|\r|\n/g;
  let i = 0;
  for (let m = re.exec(texto); m; m = re.exec(texto)) { r.push({ t: texto.slice(i, m.index), fim: m[0] }); i = m.index + m[0].length; }
  r.push({ t: texto.slice(i), fim: '' });
  return r;
}

/** Trechos da diferença; com mudanças demais, um só trecho entre o começo e o fim que não mudaram. */
function trechosOuMeio(antigas: string[], novas: string[]): Trecho[] {
  const t = trechosDaDiferenca(antigas, novas);
  if (t) return t;
  let ini = 0;
  while (ini < antigas.length && ini < novas.length && antigas[ini] === novas[ini]) ini++;
  let fim = 0;
  while (fim < antigas.length - ini && fim < novas.length - ini && antigas[antigas.length - 1 - fim] === novas[novas.length - 1 - fim]) fim++;
  return [{ linha: ini, novas: novas.length - ini - fim, antigas: antigas.slice(ini, antigas.length - fim) }];
}

/**
 * O texto novo (a tela manda com "\n") com as quebras do original: cada linha que não mudou fica com a sua; a alterada, com a
 * que tinha; a nova, com a que o arquivo mais usa (CRLF se ele não tem nenhuma). A última linha do texto não leva quebra.
 */
export function juntarTexto(original: string, novo: string): string {
  const velhas = comQuebras(original);
  const novas = novo.split(/\r\n|\r|\n/);
  const padrao = FIM_DA_QUEBRA[quebraDoTexto(original) ?? 'CRLF'];
  const fins: string[] = [];
  let j = 0;
  for (const t of trechosOuMeio(velhas.map((v) => v.t), novas)) {
    while (fins.length < t.linha) fins.push(velhas[j++]!.fim);
    for (let u = 0; u < t.novas; u++) fins.push(u < t.antigas.length ? velhas[j + u]!.fim : '');
    j += t.antigas.length;
  }
  while (fins.length < novas.length) fins.push(velhas[j++]!.fim);
  return novas.map((l, i) => l + (i === novas.length - 1 ? '' : fins[i] || padrao)).join('');
}

/** Os bytes a gravar: o texto novo no formato e com as quebras dos bytes de agora. */
export function bytesNovos(atuais: Uint8Array, novo: string): { ok: true; bytes: Uint8Array } | { ok: false; erro: string } {
  const { texto, codificacao } = decodificar(atuais);
  const junto = juntarTexto(texto, novo);
  const r = codificar(junto, formatoDe(atuais));
  if (!r.ok) {
    const inv = invalidoPara(junto, codificacao);
    return { ok: false, erro: inv ? mensagemDoInvalido(inv, codificacao) : 'O texto tem um caractere que não pode ser gravado.' };
  }
  if (r.bytes.length > LIMITE_BYTES) return { ok: false, erro: GRANDE_DEMAIS };
  return { ok: true, bytes: r.bytes };
}

/** As linhas de agora com os pedaços desfeitos (os trechos são do arquivo de agora, como a leitura mandou). */
export function desfazerNasLinhas(linhas: readonly string[], pedacos: readonly PedacoDesfazer[]): string[] {
  const r = [...linhas];
  for (const { trecho: t, unidades } of [...pedacos].sort((a, b) => b.trecho.linha - a.trecho.linha)) {
    const n = unidadesDoTrecho(t);
    const marcadas = new Set(unidades ?? Array.from({ length: n }, (_v, i) => i));
    const pares = Math.min(t.novas, t.antigas.length);
    const bloco: string[] = [];
    for (let u = 0; u < n; u++) {
      if (u < pares) bloco.push(marcadas.has(u) ? t.antigas[u]! : r[t.linha + u]!);
      else if (t.novas > t.antigas.length) { if (!marcadas.has(u)) bloco.push(r[t.linha + u]!); }
      else if (marcadas.has(u)) bloco.push(t.antigas[u]!);
    }
    r.splice(t.linha, t.novas, ...bloco);
  }
  return r;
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
  let f: Awaited<ReturnType<typeof open>>;
  try { f = await open(caminho, 'r+'); } catch (e) {
    const codigo = (e as NodeJS.ErrnoException)?.code;
    return falha(codigo === 'ENOENT' ? SUMIU : codigo === 'EPERM' || codigo === 'EACCES' ? 'Sem permissão para gravar o arquivo.'
      : codigo === 'EBUSY' ? 'Outro programa está usando o arquivo.' : 'Não foi possível gravar o arquivo.');
  }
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
