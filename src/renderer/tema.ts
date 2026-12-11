import type { Tema } from '../shared/temas.ts';
import { derivarCodigo } from './tema-codigo.ts';
import { derivar } from './tema-derivado.ts';

const TOKENS: [keyof Tema, string][] = [
  ['fundo', '--fundo'], ['painel', '--painel'], ['principal', '--principal'], ['borda', '--borda'],
  ['bordaCampo', '--borda-campo'], ['texto', '--texto'], ['suave', '--suave'], ['acento', '--acento'],
  ['acentoTexto', '--acento-texto'], ['sobreAcento', '--sobre-acento'], ['verde', '--verde'],
  ['amarelo', '--amarelo'], ['vermelho', '--vermelho'],
];

/** Todos os tokens de cor de um tema, com os valores: as 13 cores dele e as que o app calcula. */
export function tokensDoTema(t: Tema): Record<string, string> {
  const d = derivar(t);
  return { ...Object.fromEntries(TOKENS.map(([chave, token]) => [token, t[chave] as string])), ...d, ...derivarCodigo(t, d) };
}

/** Leitor de token CSS a partir de um tema que não está aplicado (prévias e cores do terminal dele). */
export function lerTokenDe(t: Tema): (token: string) => string {
  const tokens = tokensDoTema(t);
  return (token) => tokens[token] ?? '';
}

/** Disparado em `document` depois de aplicar um tema (o xterm relê as cores dos tokens). */
export const EVENTO_TEMA = 'tema-aplicado';

export function aplicarTema(t: Tema): void {
  const estilo = document.documentElement.style;
  for (const [token, valor] of Object.entries(tokensDoTema(t))) estilo.setProperty(token, valor);
  document.documentElement.style.colorScheme = t.escuro ? 'dark' : 'light';
  document.dispatchEvent(new CustomEvent(EVENTO_TEMA, { detail: t.id }));
}
