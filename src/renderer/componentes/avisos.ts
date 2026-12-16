/** Quanto o aviso fica na tela: o comprido, como o que diz onde ficou a cópia de um arquivo (main/arquivos/gravar.ts), precisa de mais. */
const tempoDe = (texto: string): number => (texto.length > 160 ? 30_000 : 8000);

/** 'fala': só para o leitor de tela, quando a tela já mostra o que aconteceu. */
export function avisar(texto: string, tipo: 'info' | 'erro' | 'fala' = 'info'): void {
  const area = document.getElementById('avisos');
  if (!area) return;
  const item = document.createElement('div');
  item.className = { info: 'aviso', erro: 'aviso aviso-erro', fala: 'so-leitor' }[tipo];
  if (tipo === 'erro') item.setAttribute('role', 'alert');
  item.textContent = texto;
  area.append(item);
  setTimeout(() => item.remove(), tempoDe(texto));
}
