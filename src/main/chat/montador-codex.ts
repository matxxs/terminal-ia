// Monta uma resposta a partir dos itens do Codex. Ele não manda pedaços: cada mensagem chega inteira, e a resposta aparece
// no fim. Numa nova tentativa ("Reconnecting") ele refaz o pedido do começo, e a mensagem que tinha chegado dele sai.
import type { AtividadeChat } from '../../shared/chat.ts';
import type { FimResposta, Mudanca } from './montador.ts';
import type { ItemCodex } from './protocolo-codex.ts';

const mesma = (a: AtividadeChat | null, b: AtividadeChat | null): boolean =>
  a?.tipo === b?.tipo && (a?.tipo !== 'pesquisando' || b?.tipo !== 'pesquisando' || a.termo === b.termo);

export class MontadorCodex {
  texto = '';
  atividade: AtividadeChat | null = { tipo: 'pensando' };
  fim: FimResposta | null = null;
  /** Quando o Codex deu o último sinal de que avança (no começo, quando a pergunta foi feita). */
  ultimoSinal = Date.now();
  /**
   * Ele fica calado enquanto o modelo escreve a resposta inteira: vale o limite do pedido sem stream (servico.ts). Desliga
   * quando ele tenta de novo sem conseguir conectar, com o limite curto contado da primeira dessas tentativas: sem rede, ele
   * tentaria sem fim. Outra nova tentativa (queda no meio, WebSocket recusado antes de cair para HTTPS) não mexe no prazo:
   * a resposta refeita vem calada como a primeira. A troca para HTTPS religa (as tentativas sem conexão eram do WebSocket).
   */
  semStream = true;
  /** As mensagens; as de antes da última ferramenta já não se perdem numa nova tentativa. */
  private mensagens: { texto: string; firme: boolean }[] = [];
  private ultimoErro: string | null = null;

  receber(i: ItemCodex): Mudanca[] {
    if (i.tipo !== 'reconexao' && i.tipo !== 'erro' && i.tipo !== 'nota' && i.tipo !== 'fim') {
      this.ultimoSinal = Date.now();
      this.semStream = true;
    }
    switch (i.tipo) {
      case 'mensagem':
        if (i.texto.trim() === '') return [];
        this.mensagens.push({ texto: i.texto, firme: false });
        return [...this.refazer(), ...this.mudar({ tipo: 'pensando' })];
      case 'raciocinio': return this.mudar({ tipo: 'pensando' });
      // A ferramenta só é pedida numa resposta que chegou inteira: o texto de antes dela não é refeito.
      case 'pesquisa': {
        this.firmar();
        const antes = i.fim && this.atividade?.tipo === 'pesquisando' ? this.atividade.termo : null;
        return this.mudar({ tipo: 'pesquisando', termo: i.termo ?? antes });
      }
      case 'ferramenta':
        this.firmar();
        return this.mudar({ tipo: 'pensando' });
      case 'reconexao': return this.tentarDeNovo(i);
      case 'erro':
        if (i.mensagem !== '') this.ultimoErro = i.mensagem;
        return [];
      case 'nota':
        // Caiu do WebSocket para o HTTPS: as tentativas sem conexão eram do WebSocket (antivírus ou firewall que o corta com
        // "os error"); pelo HTTPS a resposta vem calada até chegar inteira, então volta o prazo do pedido inteiro, daqui.
        if (i.transporte === true && !this.semStream) { this.semStream = true; this.ultimoSinal = Date.now(); }
        return [];
      case 'inicio-turno': return [];
      case 'fim': return this.terminar(i);
    }
  }

  /** "Reconnecting": o Codex vai refazer o pedido do começo (os prazos estão em semStream). */
  private tentarDeNovo(i: Extract<ItemCodex, { tipo: 'reconexao' }>): Mudanca[] {
    if (i.semConexao) {
      if (this.semStream) this.ultimoSinal = Date.now();
      this.semStream = false;
    }
    if (i.motivo !== '') this.ultimoErro = i.motivo;
    this.mensagens = this.mensagens.filter((m) => m.firme);
    return [...this.refazer(), ...this.mudar({ tipo: 'pensando' })];
  }

  private terminar(i: Extract<ItemCodex, { tipo: 'fim' }>): Mudanca[] {
    const ok = i.ok && this.texto.trim() !== '';
    this.fim = { ok, categoria: null, mensagem: ok ? null : (i.mensagem ?? this.ultimoErro), status: null, renovaEm: null, recusada: false, demorou: false };
    return [];
  }

  /** Como a resposta termina quando o Chat desiste de esperar: com o motivo da última tentativa, se houve. */
  desistir(): FimResposta {
    return { ok: false, categoria: null, status: null, mensagem: this.ultimoErro, renovaEm: null, recusada: false, demorou: true };
  }

  private firmar(): void {
    for (const m of this.mensagens) m.firme = true;
  }

  private mudar(a: AtividadeChat | null): Mudanca[] {
    if (mesma(this.atividade, a)) return [];
    this.atividade = a;
    return [{ tipo: 'atividade', atividade: a }];
  }

  /** O texto todo de novo, do primeiro caractere que mudou; vazio quando uma nova tentativa tirou tudo. */
  private refazer(): Mudanca[] {
    const antes = this.texto;
    const depois = this.mensagens.map((m) => m.texto).join('\n\n');
    if (antes === depois) return [];
    this.texto = depois;
    let inicio = 0;
    while (inicio < Math.min(antes.length, depois.length) && antes.charCodeAt(inicio) === depois.charCodeAt(inicio)) inicio++;
    const meio = depois.charCodeAt(inicio - 1);
    if (inicio > 0 && meio >= 0xd800 && meio <= 0xdbff) inicio--; // não parte um emoji
    // A tela troca a atividade pelo texto ao receber um pedaço: a atividade volta logo depois, porque ele continua.
    this.atividade = null;
    return [{ tipo: 'texto', inicio, texto: depois.slice(inicio) }];
  }
}
