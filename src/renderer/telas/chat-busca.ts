// O campo "Buscar conversa…" do histórico do Chat: procura pouco depois da última tecla, e na hora quando ele fica vazio.
import { el } from '../componentes/dom.ts';

const ESPERA_BUSCA_MS = 200;

export interface CampoDeBusca {
  rotulo: HTMLElement;
  busca: HTMLElement;
  /** A tela saiu: o que ainda ia ser procurado não é mais. */
  destruir(): void;
}

/** `primeiro`: a primeira conversa da lista, aonde a seta para baixo leva. */
export function criarBusca(aoBuscar: (texto: string) => void, primeiro: () => HTMLElement | null): CampoDeBusca {
  const rotulo = el('label', 'so-leitor', 'Buscar nas conversas, pelo nome ou pelas mensagens');
  rotulo.htmlFor = 'ch-busca';
  const busca = el('input', 'ch-busca');
  busca.id = 'ch-busca';
  busca.type = 'search';
  busca.autocomplete = 'off';
  busca.spellcheck = false;
  busca.placeholder = 'Buscar conversa…';
  let timer: ReturnType<typeof setTimeout> | undefined;
  busca.addEventListener('input', () => {
    clearTimeout(timer);
    if (busca.value.trim() === '') aoBuscar(''); else timer = setTimeout(() => aoBuscar(busca.value), ESPERA_BUSCA_MS);
  });
  busca.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      const item = primeiro();
      if (item) { e.preventDefault(); item.focus(); }
    } else if (e.key === 'Escape' && busca.value !== '') { // o primeiro Esc limpa a busca; só o seguinte fecha a lista
      e.preventDefault();
      e.stopPropagation();
      busca.value = '';
      clearTimeout(timer);
      aoBuscar('');
    }
  });
  return { rotulo, busca, destruir() { clearTimeout(timer); } };
}
