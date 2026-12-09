import xterm from '@xterm/headless';

const { Terminal } = xterm;

export type EstadoTerminal = 'ocupado' | 'ocioso' | 'pergunta';

const PADRAO_PERGUNTA = /\(y\/n\)|\[y\/n\]|Do you want to|Allow this|Permitir\?|Press enter to continue/i;

export function pareceUmaPergunta(linhas: string[]): boolean {
  const ultimas = linhas.filter((l) => l.trim() !== '').slice(-6);
  return ultimas.some((l) => PADRAO_PERGUNTA.test(l));
}

export class StatusTerminal {
  private term: InstanceType<typeof Terminal>;
  private agora: () => number;
  private silencioMs: number;
  private ultima: number;

  constructor(cols: number, rows: number, agora: () => number = Date.now, silencioMs = 2500) {
    this.term = new Terminal({ cols, rows, allowProposedApi: true, scrollback: 200 });
    this.agora = agora;
    this.silencioMs = silencioMs;
    this.ultima = agora();
  }

  escrever(dados: string): Promise<void> {
    return new Promise((resolve) => {
      this.term.write(dados, () => {
        this.ultima = this.agora();
        resolve();
      });
    });
  }

  redimensionar(cols: number, rows: number): void {
    this.term.resize(cols, rows);
  }

  estado(): EstadoTerminal {
    if (pareceUmaPergunta(this.linhasVisiveis())) return 'pergunta';
    if (this.agora() - this.ultima < this.silencioMs) return 'ocupado';
    return 'ocioso';
  }

  linhasVisiveis(): string[] {
    const buf = this.term.buffer.active;
    const linhas: string[] = [];
    for (let i = 0; i < buf.length; i++) {
      linhas.push(buf.getLine(i)?.translateToString(true) ?? '');
    }
    while (linhas.length > 0 && (linhas.at(-1) ?? '').trim() === '') linhas.pop();
    return linhas;
  }

  liberar(): void {
    this.term.dispose();
  }
}
