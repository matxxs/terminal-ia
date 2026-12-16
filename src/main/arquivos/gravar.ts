// Gravar o arquivo aberto na aba, no lugar e no formato em que estava: o mesmo arquivo (nunca um temporário, nunca outro
// nome), a mesma codificação (BOM e ordem dos bytes inclusive), a quebra de cada linha que não mudou e, no que não mudou,
// os mesmos bytes. Antes de gravar, confere pelo hash que o disco ainda tem o que a aba leu. O arquivo só ASCII que ganha
// um acento vai no formato do commit, da extensão ou da escolha da pessoa (formatoParaAscii). Enquanto grava, o conteúdo de
// antes fica guardado fora do projeto (gravarComCopia): se o disco enche no meio, o arquivo volta ao que era.
import { createHash, randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open, readFile, readdir, rm, stat, unlink, writeFile, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import type { Codificacao, EscolhaAscii, PedacoDesfazer, Trecho } from '../../shared/arquivos.ts';
import { INCOMPLETO, LIMITE_BYTES, unidadesDoTrecho } from '../../shared/arquivos.ts';
import { FIM_DA_QUEBRA, codificar, invalidoPara, mensagemDoInvalido, quebraDoTexto, type Formato } from '../../shared/codificar.ts';
import { trechosDaDiferenca } from '../../shared/diff-linhas.ts';
import { decodificar, ehBinario, separarLinhas, soAscii } from './texto.ts';

export const MUDOU = 'O arquivo mudou no disco depois que foi aberto.';
export const SO_LEITURA = 'O arquivo está marcado como somente leitura no Windows.';
export const NAO_EDITAVEL = 'Este arquivo não pode ser editado no app.';
export const SUMIU = 'Esse arquivo não existe mais.';
export const ESCOLHER = 'Escolha a codificação para salvar.';
const GRANDE_DEMAIS = 'Com as mudanças, o arquivo passaria de 1 MB, o limite do app para editar.';

/** 'mudou': o disco não é o lido; 'codificacao': o arquivo só ASCII ganhou um acento e falta a pessoa escolher o formato. */
export type CodigoFeito = 'mudou' | 'codificacao';
export type Feito<T> = { ok: true; dados: T } | { ok: false; erro: string; codigo?: CodigoFeito };
const falha = (erro: string, codigo?: CodigoFeito): { ok: false; erro: string; codigo?: CodigoFeito } => (codigo ? { ok: false, erro, codigo } : { ok: false, erro });

export const versaoDe = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** O formato de gravar dos bytes lidos como `lida`. O só ASCII grava como UTF-8 (os mesmos bytes) enquanto continua ASCII. */
export function formatoDaLeitura(bytes: Uint8Array, lida: Codificacao): Formato {
  if (lida === 'UTF-16') return bytes[0] === 0xff ? 'utf-16le' : 'utf-16be';
  return lida === 'UTF-8 com BOM' ? 'utf-8-bom' : lida === 'Windows-1252' ? 'windows-1252' : 'utf-8';
}
/** O formato dos bytes como o app os lê sem o commit (texto.ts: decodificar). */
export const formatoDe = (bytes: Uint8Array): Formato => formatoDaLeitura(bytes, decodificar(bytes).codificacao);

const EXT_1252 = new Set(['pas', 'dfm', 'dpr', 'dpk', 'inc']);
const EXT_UTF8 = new Set(['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'json', 'md', 'html', 'css', 'scss', 'java', 'py', 'go', 'rs', 'cs', 'xml',
  'yml', 'yaml', 'svg', 'vue']);
/** A extensão do arquivo (caminho relativo ou do Windows), em minúsculas ("" sem extensão; ".gitignore" não tem). */
function extensao(nome: string): string {
  const base = nome.slice(Math.max(nome.lastIndexOf('/'), nome.lastIndexOf('\\')) + 1);
  const ponto = base.lastIndexOf('.');
  return ponto > 0 ? base.slice(ponto + 1).toLowerCase() : '';
}
/** Extensão da web e das ferramentas novas: o arquivo é UTF-8, e o "é" dele nunca é o "Ã©" do Windows-1252. */
export const ehDeUtf8 = (nome: string): boolean => EXT_UTF8.has(extensao(nome));

/**
 * Como ler os bytes: o que decodificar diz, a não ser o UTF-8 sem BOM (com acento) cujo commit é Windows-1252 sem dúvida (não
 * é UTF-8 válido): aí é Windows-1252 com "Ã©" (o Delphi grava assim; lido como UTF-8, viraria "é" e o arquivo mudaria).
 * Na extensão de UTF-8 (ehDeUtf8), é sempre UTF-8.
 */
export function interpretar(bytes: Uint8Array, head: Uint8Array | null, nome: string): Codificacao {
  const c = decodificar(bytes).codificacao;
  if (c !== 'UTF-8' || ehDeUtf8(nome)) return c;
  return head !== null && !ehBinario(head) && decodificar(head).codificacao === 'Windows-1252' ? 'Windows-1252' : c;
}
/**
 * O arquivo só ASCII que ganha outro caractere: o formato do commit, se ele tinha mais que ASCII; senão, o da extensão
 * (Windows-1252 para o Delphi e o ERP, UTF-8 para a web e o resto); senão, o que a pessoa escolheu. null: falta escolher.
 */
export function formatoParaAscii(nome: string, head: Uint8Array | null, escolha: EscolhaAscii | null): Formato | null {
  if (head !== null && !ehBinario(head)) {
    const c = decodificar(head).codificacao;
    if (c !== 'ASCII') return formatoDaLeitura(head, c);
  }
  const ext = extensao(nome);
  if (EXT_1252.has(ext)) return 'windows-1252';
  if (EXT_UTF8.has(ext)) return 'utf-8';
  return escolha === 'Windows-1252' ? 'windows-1252' : escolha === 'UTF-8' ? 'utf-8' : null;
}
/** O nome do formato dos bytes gravados (o rodapé passa a dizer este). */
function codificacaoGravada(bytes: Uint8Array, formato: Formato): Codificacao {
  if (formato === 'utf-16le' || formato === 'utf-16be') return 'UTF-16';
  if (formato === 'utf-8-bom') return 'UTF-8 com BOM';
  if (soAscii(bytes)) return 'ASCII';
  return formato === 'windows-1252' ? 'Windows-1252' : 'UTF-8';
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

export interface OpcoesBytes {
  /** Como os bytes de agora foram lidos (interpretar); sem ela, o que decodificar diz. */
  lida?: Codificacao;
  /** O arquivo só ASCII que ganha outro caractere vai neste formato (formatoParaAscii); sem ele, pede a escolha. */
  alvoAscii?: Formato | null;
}
/** Os bytes a gravar: o texto novo no formato e com as quebras dos bytes de agora, e o nome do formato que eles têm. */
export function bytesNovos(atuais: Uint8Array, novo: string, o: OpcoesBytes = {}):
{ ok: true; bytes: Uint8Array; codificacao: Codificacao } | { ok: false; erro: string; codigo?: 'codificacao' } {
  const lida = o.lida ?? decodificar(atuais).codificacao;
  const { texto } = decodificar(atuais, false, lida === 'Windows-1252');
  const junto = juntarTexto(texto, novo);
  let formato = formatoDaLeitura(atuais, lida);
  if (lida === 'ASCII' && /[^\u0000-\u007f]/.test(junto)) {
    if (!o.alvoAscii) return { ok: false, erro: ESCOLHER, codigo: 'codificacao' };
    formato = o.alvoAscii;
  }
  const r = codificar(junto, formato);
  if (!r.ok) {
    const nome: Codificacao = formato === 'windows-1252' ? 'Windows-1252' : lida;
    const inv = invalidoPara(junto, nome);
    return { ok: false, erro: inv ? mensagemDoInvalido(inv, nome) : 'O texto tem um caractere que não pode ser gravado.' };
  }
  if (r.bytes.length > LIMITE_BYTES) return { ok: false, erro: GRANDE_DEMAIS };
  return { ok: true, bytes: r.bytes, codificacao: codificacaoGravada(r.bytes, formato) };
}

/**
 * O texto de agora (`texto`) com os pedaços desfeitos, com "\n". Desfeita a última unidade do trecho que chega ao fim do
 * arquivo, o fim volta a ser o do commit (`head`): com ou sem quebra de linha depois da última linha.
 */
export function textoDesfeito(texto: string, head: string, pedacos: readonly PedacoDesfazer[]): string {
  const linhas = separarLinhas(texto);
  const novas = desfazerNasLinhas(linhas, pedacos);
  const fimDoCommit = pedacos.some(({ trecho: t, unidades }) => t.linha + t.novas === linhas.length
    && (unidades === null || unidades.includes(unidadesDoTrecho(t) - 1)));
  const quebraNoFim = /[\r\n]$/.test(fimDoCommit ? head : texto);
  return novas.length === 0 ? '' : novas.join('\n') + (quebraNoFim ? '\n' : '');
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
  try { f = await abrirParaGravar(caminho); } catch (e) {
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
