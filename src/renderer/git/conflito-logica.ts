// A aba de leitura de um arquivo com conflito, sem DOM: cada linha entre as marcas do git é do seu lado, do que chega ou da
// versão de antes dos dois (estilo diff3), e cada parte começa com o nome dela ("o seu: main", "o que chega: feature/x").
// Testado em test/git-commit-logica.test.ts.

export type ParteConflito = 'marca' | 'seu' | 'base' | 'chega';
export interface LinhaConflito {
  parte: ParteConflito;
  /** Na linha da marca: o nome da parte que começa nela. */
  rotulo: string | null;
  /** O que o leitor de tela diz antes do texto da linha. */
  leitor: string;
}
export interface NomesConflito { seu: string; chega: string }
export interface Conflitos {
  /** Por linha do arquivo; null fora dos conflitos. */
  partes: (LinhaConflito | null)[];
  /** A linha onde começa cada conflito (a marca <<<<<<<). */
  inicios: number[];
}

const COMECO = /^<{7}(?: |$)/;
const BASE = /^\|{7}(?: |$)/;
const MEIO = /^={7}$/;
const FIM = /^>{7}(?: |$)/;
const LEITOR: Readonly<Record<Exclude<ParteConflito, 'marca'>, string>> = { seu: 'o seu', base: 'antes dos dois lados', chega: 'o que chega' };

/** null: o arquivo não tem marcas de conflito. */
export function marcarConflitos(linhas: readonly string[], nomes: NomesConflito): Conflitos | null {
  const partes: (LinhaConflito | null)[] = [];
  const inicios: number[] = [];
  let estado: 'fora' | 'seu' | 'base' | 'chega' = 'fora';
  const marca = (rotulo: string, leitor: string): LinhaConflito => ({ parte: 'marca', rotulo, leitor });
  linhas.forEach((l, i) => {
    if (estado === 'fora') {
      if (COMECO.test(l)) { inicios.push(i); estado = 'seu'; partes.push(marca(`o seu: ${nomes.seu}`, 'começa o conflito')); } else partes.push(null);
    } else if (estado === 'seu' && BASE.test(l)) {
      estado = 'base';
      partes.push(marca(LEITOR.base, 'marca do conflito'));
    } else if (estado !== 'chega' && MEIO.test(l)) {
      estado = 'chega';
      partes.push(marca(`o que chega: ${nomes.chega}`, 'marca do conflito'));
    } else if (estado === 'chega' && FIM.test(l)) {
      estado = 'fora';
      partes.push(marca('fim do conflito', 'termina o conflito'));
    } else {
      partes.push({ parte: estado, rotulo: null, leitor: LEITOR[estado] });
    }
  });
  return inicios.length === 0 ? null : { partes, inicios };
}

/** As faixas da régua: cada parte, em fração da altura do texto (como faixasDaRegua, com a mesma margem e altura de linha). */
export function faixasDoConflito(partes: readonly (LinhaConflito | null)[], g: { altura: number; margem: number }): { tipo: Exclude<ParteConflito, 'marca'>; inicio: number; tamanho: number }[] {
  const r: { tipo: Exclude<ParteConflito, 'marca'>; inicio: number; tamanho: number }[] = [];
  const total = 2 * g.margem + partes.length * g.altura;
  for (let i = 0; i < partes.length;) {
    const p = partes[i]?.parte;
    let j = i + 1;
    while (j < partes.length && partes[j]?.parte === p) j++;
    if (p && p !== 'marca') r.push({ tipo: p, inicio: (g.margem + i * g.altura) / total, tamanho: ((j - i) * g.altura) / total });
    i = j;
  }
  return r;
}

const plural = (n: number, um: string, varios: string): string => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;
/** O topo da aba de leitura no arquivo com conflito. */
export const textoDosConflitos = (n: number): string => `${plural(n, 'conflito', 'conflitos')} neste arquivo`;
