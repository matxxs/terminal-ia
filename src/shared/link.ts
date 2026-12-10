/** O maior endereço que o shell.openExternal do Electron abre no Windows. */
export const MAX_LINK = 2_081;

/**
 * Endereço que pode virar link na tela e ser aberto pelo main, que confere de novo com esta mesma regra: só http e https, sem
 * usuário e senha. O tamanho é o do endereço como o navegador o entende, que é o que se abre: "ç" vira "%C3%A7".
 */
export function lerLink(cru: string): URL | null {
  if (!/^https?:\/\//i.test(cru) || /\p{Cc}/u.test(cru) || !URL.canParse(cru)) return null;
  const u = new URL(cru);
  const serve = (u.protocol === 'https:' || u.protocol === 'http:') && u.host !== '' && u.username === '' && u.password === '' && u.href.length <= MAX_LINK;
  return serve ? u : null;
}
