// O que o app lembra dos arquivos que a página leu como texto: se dá para editar, como os bytes de cada versão são lidos e o
// último desfazer. Só memória: nada aqui lê ou grava no disco.
import type { Codificacao } from '../../shared/arquivos.ts';
import { ehDeUtf8, versaoDe } from './gravar.ts';
import { decodificar } from './texto.ts';

/** Por que a aba não edita nem desfaz. O somente leitura muda fora do app: quem decide na hora de gravar é o disco. */
export type Bloqueio = 'grande' | 'formato' | 'so-leitura';
/** Como os bytes de uma versão são lidos. `certa`: sem dúvida (os bytes só se leem de um jeito, o commit foi consultado ou
 * o app gravou); senão, um palpite (UTF-8) da leitura que não pôde consultar o commit. */
export interface Lida { codificacao: Codificacao; certa: boolean }
/** Um arquivo lido como texto: o bloqueio da última leitura (null: dá para editar) e, das últimas versões lidas ou gravadas,
 * como os bytes de cada uma foram lidos. */
interface Aberto { bloqueio: Bloqueio | null; lidas: Map<string, Lida> }
/** Os bytes de antes de um desfazer (e como eram lidos) e o hash de depois (trazer de volta só vale com o disco assim). */
interface Desfeito { antes: Uint8Array; codificacao: Codificacao; depois: string }

const MAX_LIDAS = 16;
const chave = (id: number, caminho: string): string => `${id}\0${caminho}`;
function anotarLida(a: Aberto, versao: string, lida: Lida): void {
  a.lidas.delete(versao);
  a.lidas.set(versao, lida);
  if (a.lidas.size > MAX_LIDAS) a.lidas.delete(a.lidas.keys().next().value!);
}

/** `caminho` é o real, no disco; `relativo`, o que a página usa. */
export class ArquivosAbertos {
  /** Por projeto e caminho real. */
  private readonly abertos = new Map<number, Map<string, Aberto>>();
  /** O caminho real de cada caminho que a página leu: para esquecer o arquivo ao fechar a aba, mesmo que ele tenha sumido. */
  private readonly reais = new Map<string, string>();
  /** O último desfazer de cada arquivo. */
  private readonly desfeitos = new Map<string, Desfeito>();

  abrir(id: number, relativo: string, caminho: string, bloqueio: Bloqueio | null, lida: { versao: string; lida: Lida } | null): void {
    let m = this.abertos.get(id);
    if (!m) { m = new Map(); this.abertos.set(id, m); }
    const a: Aberto = { bloqueio, lidas: m.get(caminho)?.lidas ?? new Map() };
    if (lida) anotarLida(a, lida.versao, lida.lida);
    m.set(caminho, a);
    this.reais.set(chave(id, relativo), caminho);
  }
  /** undefined: o arquivo não está aberto. */
  bloqueio(id: number, caminho: string): Bloqueio | null | undefined {
    return this.abertos.get(id)?.get(caminho)?.bloqueio;
  }

  /** Como ler a versão: como já foi lida (ou gravada), até os bytes mudarem; só um palpite cede à leitura que consultou o commit. */
  decidir(id: number, caminho: string, versao: string, agora: Lida): Lida {
    const antes = this.abertos.get(id)?.get(caminho)?.lidas.get(versao);
    return antes && (antes.certa || !agora.certa) ? antes : agora;
  }
  /**
   * Como os bytes de agora são lidos: como foram lidos (ou gravados) da última vez. Sem registro deles, como decodificar lê;
   * null se eles são UTF-8 sem BOM com acento, que só o commit diz como ler (a tela lê de novo), fora da extensão de UTF-8.
   */
  lidaDe(id: number, caminho: string, atuais: Uint8Array): Codificacao | null {
    const l = this.abertos.get(id)?.get(caminho)?.lidas.get(versaoDe(atuais))?.codificacao;
    if (l) return l;
    const c = decodificar(atuais).codificacao;
    return c === 'UTF-8' && !ehDeUtf8(caminho) ? null : c;
  }

  /** O app gravou esta versão. `desfeito`: foi um desfazer, e os bytes de antes podem voltar; null: nada mais a trazer de volta. */
  gravado(id: number, caminho: string, versao: string, codificacao: Codificacao, desfeito: Omit<Desfeito, 'depois'> | null): void {
    const a = this.abertos.get(id)?.get(caminho);
    if (a) anotarLida(a, versao, { codificacao, certa: true }); // o app sabe como gravou
    if (desfeito) this.desfeitos.set(chave(id, caminho), { ...desfeito, depois: versao });
    else this.desfeitos.delete(chave(id, caminho));
  }
  desfeito(id: number, caminho: string): Desfeito | undefined {
    return this.desfeitos.get(chave(id, caminho));
  }

  /** Os caminhos com que a página tem este arquivo aberto (o Windows não diferencia maiúsculas); vazio: não está aberto. */
  comoAberto(id: number, relativo: string): string[] {
    const k = chave(id, relativo).toLowerCase();
    return [...this.reais.keys()].filter((c) => c.toLowerCase() === k).map((c) => c.slice(c.indexOf('\0') + 1));
  }

  /** A última aba do arquivo fechou: ele deixa de estar aberto (não grava, nem traz de volta, até ser lido de novo). */
  esquecer(id: number, relativo: string): void {
    const k = chave(id, relativo);
    const real = this.reais.get(k);
    this.reais.delete(k);
    if (real === undefined) return;
    for (const [c, r] of this.reais) if (r === real && c.startsWith(`${id}\0`)) return; // aberto por outro nome (maiúsculas)
    this.abertos.get(id)?.delete(real);
    this.desfeitos.delete(chave(id, real));
  }
  esquecerProjeto(id: number): void {
    this.abertos.delete(id);
    for (const k of [...this.desfeitos.keys()]) if (k.startsWith(`${id}\0`)) this.desfeitos.delete(k);
    for (const k of [...this.reais.keys()]) if (k.startsWith(`${id}\0`)) this.reais.delete(k);
  }
}
