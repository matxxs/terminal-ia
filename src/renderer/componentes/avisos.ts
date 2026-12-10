/** 'fala': só para o leitor de tela, quando a tela já mostra o que aconteceu. */
export function avisar(texto: string, tipo: 'info' | 'erro' | 'fala' = 'info'): void {
  const area = document.getElementById('avisos');
  if (!area) return;
  const item = document.createElement('div');
  item.className = { info: 'aviso', erro: 'aviso aviso-erro', fala: 'so-leitor' }[tipo];
  if (tipo === 'erro') item.setAttribute('role', 'alert');
  item.textContent = texto;
  area.append(item);
  setTimeout(() => item.remove(), 8000);
}
