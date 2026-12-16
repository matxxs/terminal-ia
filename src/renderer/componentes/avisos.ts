import { INCOMPLETO } from '../../shared/arquivos.ts';

/** Quanto o aviso fica na tela: precisam de mais o comprido e o de que um arquivo pode ter ficado incompleto, com ou sem a cópia. */
const tempoDe = (texto: string): number => (texto.length > 160 || texto.includes(INCOMPLETO) ? 30_000 : 8000);

/** Os avisos à vista que têm chave. */
const comChave = new Map<string, HTMLElement>();

/**
 * 'fala': só para o leitor de tela, quando a tela já mostra o que aconteceu. Com `chave`, o aviso toma o lugar do que está na tela
 * com a mesma, em vez de se somar a ele.
 */
export function avisar(texto: string, tipo: 'info' | 'erro' | 'fala' = 'info', chave?: string): void {
  const area = document.getElementById('avisos');
  if (!area) return;
  const item = document.createElement('div');
  item.className = { info: 'aviso', erro: 'aviso aviso-erro', fala: 'so-leitor' }[tipo];
  if (tipo === 'erro') item.setAttribute('role', 'alert');
  item.textContent = texto;
  if (chave !== undefined) { comChave.get(chave)?.remove(); comChave.set(chave, item); }
  area.append(item);
  setTimeout(() => {
    item.remove();
    if (chave !== undefined && comChave.get(chave) === item) comChave.delete(chave);
  }, tempoDe(texto));
}
