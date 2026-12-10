// Títulos de janela (OSC 0 e OSC 2) na saída de um PTY, que chega em blocos cortados em qualquer ponto. Só lê:
// a saída segue para a tela como veio. Fora de um título só procura o próximo "ESC ]", então custa pouco.

/** Um título maior que isto é uma sequência que nunca terminou, ou lixo: é descartado. */
export const LIMITE_TITULO = 2048;

const FIM = /[\x07\x18\x1a\x1b]/g; // BEL, CAN, SUB e ESC

export class LeitorTitulo {
  /** O bloco anterior acabou num ESC: o próximo caractere diz se começa um OSC ou termina o atual. */
  private esc = false;
  /** Texto do OSC aberto ("0;Nome"); null: fora de um OSC, ou dentro de um que não interessa. */
  private texto: string | null = null;
  private dentro = false;

  /** Títulos que terminaram neste bloco, em ordem. */
  ler(bloco: string): string[] {
    const titulos: string[] = [];
    let i = 0;
    while (i < bloco.length) {
      if (this.esc) {
        this.esc = false;
        const c = bloco[i];
        if (this.dentro && c === '\\') this.terminar(titulos);
        this.dentro = c === ']'; // qualquer outro depois do ESC cancela o OSC aberto
        this.texto = this.dentro ? '' : null;
        if (c === '\x1b') this.esc = true;
        i++;
      } else if (this.dentro) {
        FIM.lastIndex = i;
        const fim = FIM.exec(bloco)?.index ?? bloco.length;
        this.guardar(bloco, i, fim);
        if (fim === bloco.length) break;
        if (bloco[fim] === '\x1b') {
          this.esc = true;
        } else {
          if (bloco[fim] === '\x07') this.terminar(titulos);
          this.dentro = false;
          this.texto = null;
        }
        i = fim + 1;
      } else {
        const inicio = bloco.indexOf('\x1b]', i);
        if (inicio === -1) {
          this.esc = bloco.endsWith('\x1b');
          break;
        }
        this.dentro = true;
        this.texto = '';
        i = inicio + 2;
      }
    }
    return titulos;
  }

  private guardar(bloco: string, de: number, ate: number): void {
    if (this.texto === null) return;
    // Corta antes de juntar: um OSC enorme (ex.: área de transferência) não é copiado.
    this.texto += bloco.slice(de, Math.min(ate, de + LIMITE_TITULO + 3));
    const outro = !'0;'.startsWith(this.texto.slice(0, 2)) && !'2;'.startsWith(this.texto.slice(0, 2));
    if (outro || this.texto.length > LIMITE_TITULO + 2) this.texto = null;
  }

  private terminar(titulos: string[]): void {
    if (this.texto !== null && this.texto.length >= 2) titulos.push(this.texto.slice(2));
  }
}
