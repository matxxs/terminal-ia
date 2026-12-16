// Monta uma resposta a partir dos itens do Claude: texto, atividade e como terminou.
import type { AtividadeChat } from '../../shared/chat.ts';
import { termoDaPesquisa } from './protocolo.ts';
import type { ItemClaude } from './protocolo.ts';

/** `inicio`: posição do pedaço em unidades UTF-16. Menor que o texto já enviado quando o Claude refez um trecho. */
export type Mudanca = { tipo: 'texto'; inicio: number; texto: string } | { tipo: 'atividade'; atividade: AtividadeChat | null };

export interface FimResposta {
  ok: boolean;
  categoria: string | null;
  /** Aviso do próprio Claude Code (em inglês), quando houve. */
  mensagem: string | null;
  status: number | null;
  /** Hora em que o limite do plano renova, em milissegundos. */
  renovaEm: number | null;
  /** Pelas regras de uso do Claude: tentar de novo não adianta. */
  recusada: boolean;
  /** O Chat desistiu de esperar. */
  demorou: boolean;
}

interface Trecho {
  resposta: string | null;
  indice: number;
  texto: string;
  /** A mensagem completa já chegou. Sem isso, o trecho é de uma tentativa que o Claude pode abandonar. */
  confirmado: boolean;
  uuid: string | null;
  /** Veio depois de uma pesquisa ou de outra resposta: parágrafo novo. */
  separar: boolean;
}

/** A API fala a cada poucos segundos. O Claude Code só desiste de uma conexão calada depois de 10 s ou mais. */
const SINAL_RECENTE = 9_000;

const mesma = (a: AtividadeChat | null, b: AtividadeChat | null): boolean =>
  a?.tipo === b?.tipo && (a?.tipo !== 'pesquisando' || b?.tipo !== 'pesquisando' || a.termo === b.termo);

export class Montador {
  texto = '';
  atividade: AtividadeChat | null = { tipo: 'pensando' };
  fim: FimResposta | null = null;
  /** Quando a API deu o último sinal de vida (no começo, quando a pergunta foi feita). */
  ultimoSinal = Date.now();
  /** O Claude Code espera a resposta inteira num pedido sem stream, que não dá sinal de vida: veja esperarSemStream(). */
  semStream = false;
  private trechos: Trecho[] = [];
  private pesquisas = new Map<number, { json: string; termo: string | null }>();
  private resposta: string | null = null;
  private transmitidas = new Set<string>();
  private vistas = new Set<string>();
  private separar = false;
  /** Uma resposta da API está chegando. */
  private aberta = false;
  private cortada = false;
  /** A API ainda falava quando a última tentativa acabou: foi sobrecarga ou queda, e não servidor mudo. */
  private falava = false;
  /** Pesquisas pedidas e ainda sem resultado. */
  private buscas = 0;
  private falha: { categoria: string | null; status: number | null } | null = null;
  private aviso: { categoria: string | null; texto: string } | null = null;
  private renovaEm: number | null = null;

  receber(i: ItemClaude): Mudanca[] {
    if (this.ehSinal(i)) {
      this.ultimoSinal = Date.now();
      this.semStream = false;
    }
    switch (i.tipo) {
      case 'resposta': return this.comecar(i.id);
      case 'bloco': return this.abrirBloco(i);
      case 'texto': return this.acrescentar(i.indice, i.texto);
      case 'entrada': {
        const p = this.pesquisas.get(i.indice);
        if (p) p.json += i.json;
        return [];
      }
      case 'fim-bloco': return this.fecharPesquisa(i.indice);
      case 'fim-resposta': return this.fechar(i.cortada);
      case 'sinal': return this.esperarSemStream();
      case 'tentativa':
        this.falava = i.status !== null || Date.now() - this.ultimoSinal < SINAL_RECENTE;
        this.semStream = false;
        this.falha = { categoria: i.categoria, status: i.status };
        return this.mudar({ tipo: 'pensando' });
      case 'completa': return this.confirmar(i);
      case 'aviso':
        this.aviso = { categoria: i.categoria, texto: i.texto };
        return [];
      case 'resultado-pesquisa':
        this.separar = true;
        if (this.buscas > 0) this.buscas--;
        return this.buscas > 0 ? [] : this.mudar({ tipo: 'pensando' });
      case 'limite':
        this.renovaEm = i.renovaEm;
        return [];
      case 'fim': return this.terminar(i);
    }
  }

  /**
   * Fora de uma resposta, o ping é do próprio Claude Code, que espera um pedido sem stream, e vem mesmo com o servidor mudo.
   * O aviso de que a pesquisa continua (tool_progress) também, e nem chega aqui.
   */
  private ehSinal(i: ItemClaude): boolean {
    if (i.tipo === 'sinal') return this.aberta;
    return ['resposta', 'bloco', 'texto', 'entrada', 'completa', 'resultado-pesquisa'].includes(i.tipo);
  }

  private comecar(id: string | null): Mudanca[] {
    this.aberta = true;
    this.falha = null;
    this.buscas = 0;
    this.resposta = id;
    if (id !== null) this.transmitidas.add(id);
    this.abandonar(null); // também quando o id se repete: é outra tentativa
    this.pesquisas.clear();
    this.separar = !this.cortada;
    this.cortada = false;
    return this.refazerTexto();
  }

  private abrirBloco({ indice, bloco }: Extract<ItemClaude, { tipo: 'bloco' }>): Mudanca[] {
    if (bloco.tipo === 'texto') {
      this.abrir(indice, bloco.texto);
      return this.refazerTexto();
    }
    this.separar = true;
    if (bloco.tipo !== 'pesquisa') return this.mudar({ tipo: 'pensando' });
    this.pesquisas.set(indice, { json: '', termo: bloco.termo });
    return this.mudar({ tipo: 'pesquisando', termo: null });
  }

  private fechar(cortada: boolean): Mudanca[] {
    this.aberta = false;
    this.cortada ||= cortada;
    this.falava = Date.now() - this.ultimoSinal < SINAL_RECENTE;
    // Texto que a mensagem completa não confirmou: a resposta foi interrompida, e o Claude Code vai refazer.
    return this.trechos.some((t) => !t.confirmado && t.texto !== '') ? this.mudar({ tipo: 'pensando' }) : [];
  }

  /**
   * Fora de uma resposta, o ping é do próprio Claude Code, a cada 30 s de um pedido sem stream. Depois de uma sobrecarga, a
   * resposta inteira pode levar minutos. Se o servidor já estava mudo, não há por que esperar mais.
   */
  private esperarSemStream(): Mudanca[] {
    if (this.aberta || !this.falava || this.buscas > 0) return [];
    this.semStream = true;
    return this.mudar({ tipo: 'pensando' });
  }

  /** Como a resposta termina quando o Chat desiste de esperar: com o motivo da última tentativa, se houve. */
  desistir(): FimResposta {
    return { ok: false, categoria: this.falha?.categoria ?? null, status: this.falha?.status ?? null, mensagem: null, renovaEm: this.renovaEm, recusada: false, demorou: true };
  }

  private mudar(a: AtividadeChat | null): Mudanca[] {
    if (mesma(this.atividade, a)) return [];
    this.atividade = a;
    return [{ tipo: 'atividade', atividade: a }];
  }

  private abrir(indice: number, texto: string): Trecho {
    const t: Trecho = { resposta: this.resposta, indice, texto, confirmado: false, uuid: null, separar: this.separar };
    this.separar = false;
    this.trechos.push(t);
    return t;
  }

  /** Cada bloco completo é confirmado; o que ficou sem confirmação quando outra resposta começa foi abandonado pelo Claude. */
  private abandonar(menos: string | null): void {
    this.trechos = this.trechos.filter((t) => t.confirmado || (menos !== null && t.resposta === menos));
  }

  private acrescentar(indice: number, texto: string): Mudanca[] {
    const ultimo = this.trechos.at(-1);
    if (ultimo && !ultimo.confirmado && ultimo.indice === indice && ultimo.texto !== '') {
      const inicio = this.texto.length;
      ultimo.texto += texto;
      this.texto += texto;
      return [...this.mudar(null), { tipo: 'texto', inicio, texto }];
    }
    const t = this.trechos.findLast((x) => !x.confirmado && x.indice === indice) ?? this.abrir(indice, '');
    t.texto += texto;
    return this.refazerTexto();
  }

  private fecharPesquisa(indice: number): Mudanca[] {
    const p = this.pesquisas.get(indice);
    if (!p) return [];
    this.pesquisas.delete(indice);
    let termo = p.termo;
    try {
      termo = termoDaPesquisa(JSON.parse(p.json)) ?? termo;
    } catch {
      /* sem entrada aos pedaços, ou cortada: fica o termo que veio no começo do bloco */
    }
    return termo === null ? [] : this.mudar({ tipo: 'pesquisando', termo });
  }

  private confirmar(i: Extract<ItemClaude, { tipo: 'completa' }>): Mudanca[] {
    if (i.uuid !== null) {
      if (this.vistas.has(i.uuid)) return [];
      this.vistas.add(i.uuid);
    }
    if (i.substitui.length > 0) this.trechos = this.trechos.filter((t) => t.uuid === null || !i.substitui.includes(t.uuid));
    if (i.id !== null) this.abandonar(i.id);
    const transmitida = i.id !== null && this.transmitidas.has(i.id);
    const mudancas: Mudanca[] = [];
    for (const b of i.blocos) {
      if (b.tipo === 'texto') {
        if (b.texto === '') continue;
        // O Claude abre blocos de texto que ficam vazios e não os repete na mensagem completa: o texto é do primeiro que tem algo.
        const abertos = this.trechos.filter((x) => !x.confirmado);
        const t = abertos.find((x) => x.texto !== '') ?? abertos[0] ?? this.abrir(-1, '');
        t.texto = b.texto;
        t.confirmado = true;
        t.uuid = i.uuid;
        mudancas.push(...this.refazerTexto());
        continue;
      }
      if (!transmitida) this.separar = true;
      if (b.tipo !== 'pesquisa') continue;
      this.buscas++;
      mudancas.push(...this.mudar({ tipo: 'pesquisando', termo: b.termo }));
    }
    return mudancas;
  }

  private juntar(): string {
    let s = '';
    let separar = false;
    for (const t of this.trechos) {
      separar ||= t.separar;
      if (t.texto === '') continue;
      if (separar && s !== '') s += s.endsWith('\n\n') ? '' : s.endsWith('\n') ? '\n' : '\n\n';
      s += t.texto;
      separar = false;
    }
    return s;
  }

  /** Só encurtar não gera pedaço: o próximo já vem com o `inicio` menor, e o estado final traz o texto inteiro. */
  private refazerTexto(): Mudanca[] {
    const antes = this.texto;
    const depois = this.juntar();
    if (antes === depois) return [];
    this.texto = depois;
    const menor = Math.min(antes.length, depois.length);
    let inicio = 0;
    while (inicio < menor && antes.charCodeAt(inicio) === depois.charCodeAt(inicio)) inicio++;
    const meio = depois.charCodeAt(inicio - 1);
    if (inicio > 0 && meio >= 0xd800 && meio <= 0xdbff) inicio--; // não parte um emoji
    if (inicio === depois.length) return [];
    return [...this.mudar(null), { tipo: 'texto', inicio, texto: depois.slice(inicio) }];
  }

  private terminar(i: Extract<ItemClaude, { tipo: 'fim' }>): Mudanca[] {
    let mudancas: Mudanca[] = [];
    if (i.ok && !this.aviso && this.texto.trim() === '' && i.texto.trim() !== '' && !/^\s*API Error/i.test(i.texto)) {
      this.trechos = [];
      this.abrir(-1, i.texto);
      mudancas = this.refazerTexto();
    }
    const ok = i.ok && this.texto.trim() !== '';
    const mensagem = ok ? null : (this.aviso?.texto || i.texto || null);
    this.fim = {
      ok, categoria: ok ? null : (this.aviso?.categoria ?? null), mensagem, status: i.status,
      renovaEm: ok ? null : this.renovaEm, recusada: !ok && i.recusada, demorou: false,
    };
    return mudancas;
  }
}
