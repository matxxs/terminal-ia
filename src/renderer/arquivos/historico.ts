// O desfazer do editor de arquivo: um por arquivo, como no VS Code (Ctrl+Z desfaz, Ctrl+Y e Ctrl+Shift+Z refazem). O do
// navegador não serve: ele é um só para a página toda (Ctrl+Z num arquivo desfaria o que se digitou em outro, ou na busca), e
// trocar o texto pelo código (descartar, ficar com a do disco, reler) o apaga. Aqui, trocar o texto também é um passo.
// Fica fora do editor, por arquivo: desligar "Editar" e ligar de novo, ou a tela ir e voltar, não o perdem. Vai embora quando
// a última aba do arquivo fecha ou o projeto sai do app (arquivos-tela.ts).

/** Seleção do textarea: [selectionStart, selectionEnd]. */
export type Selecao = readonly [number, number];
export type TipoMudanca = 'digitar' | 'apagarAntes' | 'apagarDepois' | 'outro';
/** O que o editor faz para desfazer ou refazer: troca [inicio, fim) por `texto` (editor.ts: trocar, pelo navegador) e põe a seleção. */
export interface Troca { inicio: number; fim: number; texto: string; selecao: Selecao }

/** Como na digitação do VS Code: o primeiro espaço (ou quebra) separa a palavra de antes; a palavra depois dele vai junto. */
type Classe = 'letra' | 'espaco1' | 'espacoN';
interface Passo {
  inicio: number;
  antes: string;
  depois: string;
  selAntes: Selecao;
  selDepois: Selecao;
  tipo: TipoMudanca;
  classe: Classe;
}

const LIMITE = 1000;

/** O tipo do passo pelo inputType do evento input. */
export function tipoDoInput(inputType: string): TipoMudanca {
  if (inputType === 'insertText' || inputType === 'insertLineBreak' || inputType === 'insertParagraph' || inputType === 'insertCompositionText') return 'digitar';
  if (inputType === 'deleteContentBackward' || inputType === 'deleteWordBackward') return 'apagarAntes';
  if (inputType === 'deleteContentForward' || inputType === 'deleteWordForward') return 'apagarDepois';
  return 'outro';
}

/**
 * O trecho que mudou de `a` para `b`. `prefixo` e `sufixoEmB` são a dica do cursor (até onde nada mudou no começo, e de onde
 * nada mudou até o fim em `b`): conferidas, poupam comparar o arquivo inteiro a cada tecla; erradas, não atrapalham.
 */
export function diferenca(a: string, b: string, prefixo = 0, sufixoEmB = b.length): { inicio: number; antes: string; depois: string } | null {
  if (a === b) return null;
  const menor = Math.min(a.length, b.length);
  let p = Math.max(0, Math.min(prefixo, menor));
  if (a.slice(0, p) !== b.slice(0, p)) p = 0;
  let s = Math.max(0, Math.min(b.length - sufixoEmB, menor - p));
  if (s > 0 && a.slice(a.length - s) !== b.slice(b.length - s)) s = 0;
  while (p + s < menor && a.charCodeAt(p) === b.charCodeAt(p)) p++;
  while (p + s < menor && a.charCodeAt(a.length - 1 - s) === b.charCodeAt(b.length - 1 - s)) s++;
  return { inicio: p, antes: a.slice(p, a.length - s), depois: b.slice(p, b.length - s) };
}

const ehEspaco = (t: string): boolean => /^\s+$/.test(t);
const mesma = (x: Selecao, y: Selecao): boolean => x[0] === y[0] && x[1] === y[1];

export class Historico {
  /** O texto depois do último passo (o do editor, quando tudo passa por aqui); null: nenhum editor o abriu ainda. */
  texto: string | null = null;
  private feitos: Passo[] = [];
  private desfeitos: Passo[] = [];
  /** O próximo passo pode juntar-se ao último (digitação ou apagar seguidos, sem o cursor andar nem salvar no meio). */
  private emendar = false;

  /** O editor abriu com `texto`: se ele não é o que o histórico conhecia (descartou, o disco mudou), a troca é um passo. */
  comecar(texto: string): void {
    this.emendar = false;
    if (this.texto === null) { this.texto = texto; return; }
    this.registrar(texto, null, null, 'outro');
  }

  /** O texto mudou para `depois`. Sem as seleções (troca pelo código), o cursor fica no fim do trecho trocado. */
  registrar(depois: string, selAntes: Selecao | null, selDepois: Selecao | null, tipo: TipoMudanca): void {
    const antes = this.texto ?? '';
    this.texto = depois;
    const dica = selAntes && selDepois ? [Math.min(selAntes[0], selDepois[0]), Math.max(selDepois[0], selDepois[1])] as const : [0, depois.length] as const;
    const d = diferenca(antes, depois, dica[0], dica[1]);
    if (!d) return;
    const novo: Passo = {
      ...d,
      selAntes: selAntes ?? [d.inicio + d.antes.length, d.inicio + d.antes.length],
      selDepois: selDepois ?? [d.inicio + d.depois.length, d.inicio + d.depois.length],
      tipo,
      classe: 'letra',
    };
    const topo = this.feitos.at(-1);
    if (tipo === 'digitar') {
      const seguido = topo?.tipo === 'digitar' && this.emendar && d.antes === '' && d.inicio === topo.inicio + topo.depois.length;
      novo.classe = !ehEspaco(d.depois) ? 'letra' : seguido && topo.classe !== 'letra' ? 'espacoN' : 'espaco1';
    }
    this.desfeitos = [];
    if (topo && selAntes && this.emendar && mesma(selAntes, topo.selDepois) && this.juntar(topo, novo)) return;
    this.feitos.push(novo);
    if (this.feitos.length > LIMITE) this.feitos.shift();
    this.emendar = tipo !== 'outro';
  }

  private juntar(topo: Passo, novo: Passo): boolean {
    if (topo.tipo !== novo.tipo) return false;
    if (novo.tipo === 'digitar') {
      if (novo.antes !== '' || novo.inicio !== topo.inicio + topo.depois.length) return false;
      const grupo = (c: Classe): string => (c === 'letra' ? 'letra' : 'espaco');
      if (topo.classe !== 'espaco1' && grupo(topo.classe) !== grupo(novo.classe)) return false;
      topo.depois += novo.depois;
    } else if (novo.tipo === 'apagarAntes') {
      if (novo.depois !== '' || topo.depois !== '' || novo.inicio + novo.antes.length !== topo.inicio) return false;
      topo.inicio = novo.inicio;
      topo.antes = novo.antes + topo.antes;
    } else if (novo.tipo === 'apagarDepois') {
      if (novo.depois !== '' || topo.depois !== '' || novo.inicio !== topo.inicio) return false;
      topo.antes += novo.antes;
    } else return false;
    topo.selDepois = novo.selDepois;
    topo.classe = novo.classe;
    return true;
  }

  /** O próximo passo não se junta ao último (salvou, o cursor andou). */
  quebrar(): void { this.emendar = false; }

  /** `atual`: o texto do editor agora. Se mudou sem passar por aqui, a diferença vira um passo antes (nada se perde). */
  desfazer(atual: string): Troca | null {
    this.alcancar(atual);
    const p = this.feitos.pop();
    if (!p) return null;
    this.desfeitos.push(p);
    return this.aplicar(atual, p.inicio, p.depois.length, p.antes, p.selAntes);
  }

  refazer(atual: string): Troca | null {
    this.alcancar(atual);
    const p = this.desfeitos.pop();
    if (!p) return null;
    this.feitos.push(p);
    return this.aplicar(atual, p.inicio, p.antes.length, p.depois, p.selDepois);
  }

  /** Como no VS Code, a mudança de fora é uma edição: o que havia para refazer se perde (as posições não valem mais). */
  private alcancar(atual: string): void {
    this.emendar = false;
    if (this.texto === null) { this.texto = atual; return; }
    if (this.texto !== atual) this.registrar(atual, null, null, 'outro');
    this.emendar = false;
  }

  private aplicar(atual: string, inicio: number, tirar: number, por: string, selecao: Selecao): Troca {
    this.emendar = false;
    this.texto = atual.slice(0, inicio) + por + atual.slice(inicio + tirar);
    return { inicio, fim: inicio + tirar, texto: por, selecao };
  }
}

// ---------- um por arquivo ----------
const historicos = new Map<string, Historico>();
const chave = (projetoId: number, caminho: string): string => `${projetoId}\n${caminho}`;

export function historicoDe(projetoId: number, caminho: string): Historico {
  const k = chave(projetoId, caminho);
  let h = historicos.get(k);
  if (!h) { h = new Historico(); historicos.set(k, h); }
  return h;
}

/** A última aba do arquivo fechou. */
export function esquecerHistorico(projetoId: number, caminho: string): void { historicos.delete(chave(projetoId, caminho)); }

/** O projeto saiu do app. */
export function esquecerHistoricosDoProjeto(projetoId: number): void {
  for (const k of [...historicos.keys()]) if (k.startsWith(`${projetoId}\n`)) historicos.delete(k);
}
