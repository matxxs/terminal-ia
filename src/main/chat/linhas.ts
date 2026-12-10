// Saída do Claude em linhas. Junta bytes, e não texto: um acento cortado entre dois blocos só é lido com a linha inteira.

/** Muito acima de qualquer linha real (a maior traz o resultado de uma pesquisa); só protege a memória. */
const LIMITE_LINHA = 64 * 1024 * 1024;

export class LeitorLinhas {
  private aoLer: (linha: string) => void;
  private limite: number;
  private partes: Buffer[] = [];
  private tamanho = 0;
  private descartando = false;

  constructor(aoLer: (linha: string) => void, limite: number = LIMITE_LINHA) {
    this.aoLer = aoLer;
    this.limite = limite;
  }

  receber(bloco: Buffer): void {
    let inicio = 0;
    for (let fim = bloco.indexOf(10); fim !== -1; fim = bloco.indexOf(10, inicio)) {
      this.guardar(bloco.subarray(inicio, fim));
      this.soltar();
      inicio = fim + 1;
    }
    this.guardar(bloco.subarray(inicio));
  }

  /** Fim da saída: a última linha pode não ter fim de linha. */
  terminar(): void {
    this.soltar();
  }

  private guardar(parte: Buffer): void {
    if (this.descartando || parte.length === 0) return;
    this.tamanho += parte.length;
    if (this.tamanho > this.limite) {
      this.descartando = true;
      this.partes = [];
    } else {
      this.partes.push(parte);
    }
  }

  private soltar(): void {
    const linha = this.descartando ? '' : Buffer.concat(this.partes).toString('utf8').trim();
    this.partes = [];
    this.tamanho = 0;
    this.descartando = false;
    if (linha !== '') this.aoLer(linha);
  }
}
