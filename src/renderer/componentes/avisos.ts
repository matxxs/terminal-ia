export function avisar(texto: string, tipo: 'info' | 'erro' = 'info'): void {
  const area = document.getElementById('avisos');
  if (!area) return;
  const item = document.createElement('div');
  item.className = tipo === 'erro' ? 'aviso aviso-erro' : 'aviso';
  if (tipo === 'erro') item.setAttribute('role', 'alert');
  item.textContent = texto;
  area.append(item);
  setTimeout(() => item.remove(), 8000);
}
