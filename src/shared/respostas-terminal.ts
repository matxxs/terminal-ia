// Bytes que o terminal (xterm) manda ao processo sem a pessoa: respostas a perguntas que a CLI faz na saída e o aviso de
// foco. A tela descarta as respostas ao reproduzir um terminal antigo (corpo-terminal.ts); o main separa esses bytes da
// digitação para saber se a pessoa já usou a aba retomada (pty-manager.ts).

// Respostas que o próprio xterm gera ao processar perguntas na saída: posição do cursor (CSI…R),
// atributos do dispositivo (CSI ?…c / CSI >…c), status (CSI…n), modos (CSI ?…$y), teclado (CSI ?…u),
// cores e afins (OSC … BEL/ST).
const RESPOSTA = /(?:\x1b\[[\d;]*R|\x1b\[[?>][\d;]*c|\x1b\[\d*n|\x1b\[\?[\d;]*\$y|\x1b\[\?[\d;]*u|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\))/y;
// Aviso de foco (modo 1004, que o ConPTY e as CLIs ligam): CSI I ao ganhar o foco, CSI O ao perder.
const FOCO = /\x1b\[[IO]/y;

/** `d` é só uma sequência (uma ou mais) dos padrões, sem nada no meio. */
function soDe(d: string, padroes: readonly RegExp[]): boolean {
  let i = 0;
  while (i < d.length) {
    let n = 0;
    for (const p of padroes) {
      p.lastIndex = i;
      const m = p.exec(d);
      if (m && m[0].length > 0) { n = m[0].length; break; }
    }
    if (n === 0) return false;
    i += n;
  }
  return true;
}

/** true se `d` é só uma (ou mais) respostas automáticas do terminal, sem nada digitado junto. */
export function ehRespostaAutomatica(d: string): boolean {
  return d !== '' && soDe(d, [RESPOSTA]);
}

/** true se `d` tem algo que a pessoa mandou (tecla, colar): o aviso de foco e as respostas automáticas não contam. */
export function ehDigitacao(d: string): boolean {
  return d !== '' && !soDe(d, [RESPOSTA, FOCO]);
}
