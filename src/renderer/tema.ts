import type { Tema } from '../shared/temas.ts';

const TOKENS: [keyof Tema, string][] = [
  ['fundo', '--fundo'], ['painel', '--painel'], ['principal', '--principal'], ['borda', '--borda'],
  ['bordaCampo', '--borda-campo'], ['texto', '--texto'], ['suave', '--suave'], ['acento', '--acento'],
  ['acentoTexto', '--acento-texto'], ['sobreAcento', '--sobre-acento'], ['verde', '--verde'],
  ['amarelo', '--amarelo'], ['vermelho', '--vermelho'],
];

/** Disparado em `document` depois de aplicar um tema (o xterm relê as cores dos tokens). */
export const EVENTO_TEMA = 'tema-aplicado';

export function aplicarTema(t: Tema): void {
  const estilo = document.documentElement.style;
  for (const [chave, token] of TOKENS) estilo.setProperty(token, t[chave] as string);
  document.documentElement.style.colorScheme = t.escuro ? 'dark' : 'light';
  document.dispatchEvent(new CustomEvent(EVENTO_TEMA, { detail: t.id }));
}
