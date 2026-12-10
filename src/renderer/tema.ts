import type { Tema } from '../shared/temas.ts';

const TOKENS: [keyof Tema, string][] = [
  ['fundo', '--fundo'], ['painel', '--painel'], ['principal', '--principal'], ['borda', '--borda'],
  ['bordaCampo', '--borda-campo'], ['texto', '--texto'], ['suave', '--suave'], ['acento', '--acento'],
  ['acentoTexto', '--acento-texto'], ['sobreAcento', '--sobre-acento'], ['verde', '--verde'],
  ['amarelo', '--amarelo'], ['vermelho', '--vermelho'],
];

/** Leitor de token CSS a partir de um tema que não está aplicado (prévias e cores do terminal dele). */
export function lerTokenDe(t: Tema): (token: string) => string {
  return (token) => {
    const par = TOKENS.find(([, nome]) => nome === token);
    return par ? (t[par[0]] as string) : '';
  };
}

/** Disparado em `document` depois de aplicar um tema (o xterm relê as cores dos tokens). */
export const EVENTO_TEMA = 'tema-aplicado';

export function aplicarTema(t: Tema): void {
  const estilo = document.documentElement.style;
  for (const [chave, token] of TOKENS) estilo.setProperty(token, t[chave] as string);
  document.documentElement.style.colorScheme = t.escuro ? 'dark' : 'light';
  document.dispatchEvent(new CustomEvent(EVENTO_TEMA, { detail: t.id }));
}
