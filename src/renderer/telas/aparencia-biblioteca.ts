// Abas "Explorar biblioteca" e "Instalados": busca, filtros, grade de temas e as ações de cada cartão.
import { TEMAS, TEMA_PADRAO } from '../../shared/temas.ts';
import { avisar } from '../componentes/avisos.ts';
import { confirmar } from '../componentes/confirmar.ts';
import { ICONE_BAIXAR, botao, el, icone, pilulas } from '../componentes/dom.ts';
import { filtrarTemas, type ModoFiltro, type TemaPessoal } from './aparencia-logica.ts';
import { legendaTema, pintarTema, previaCartao } from './aparencia-previa.ts';
import {
  acaoDoTema, aplicar, baixar, podeRemover, remover, temasInstalados, type EstadoTemas, type Resultado, type Salvar,
} from './temas-estado.ts';

export type AbaTemas = 'explorar' | 'instalados';

/** O que a biblioteca e o editor recebem da tela. */
export interface ContextoTemas {
  estado: () => EstadoTemas;
  /** Guarda o estado já gravado e, se o tema em uso mudou, aplica. */
  mudar: (e: EstadoTemas) => void;
  salvar: Salvar;
  /** Uma gravação por vez em toda a tela (ver umPorVez). */
  exclusivo: (fn: () => Promise<void>) => Promise<void>;
  nomeUsuario: () => string;
}

export interface Biblioteca {
  mostrar: (aba: AbaTemas) => void;
  /** Mostra todos (sem filtro nem busca) e leva o foco ao botão do tema. */
  destacar: (id: string) => void;
  focar: (chave: string) => void;
}

const MODOS = [['todos', 'Todos'], ['escuros', 'Escuros'], ['claros', 'Claros']] as const;

export function montarBiblioteca(raiz: HTMLElement, ctx: ContextoTemas, aoEditar: (t: TemaPessoal) => void): Biblioteca {
  let aba: AbaTemas = 'explorar';
  let modo: ModoFiltro = 'todos';

  const rotulo = el('label', 'so-leitor', 'Buscar tema por nome ou autor');
  rotulo.htmlFor = 'ap-busca';
  const busca = el('input', 'ap-busca');
  busca.id = 'ap-busca';
  busca.type = 'search';
  busca.autocomplete = 'off';
  busca.spellcheck = false;
  busca.placeholder = 'Buscar tema ou autor…';
  busca.addEventListener('input', () => desenhar());
  const filtros = pilulas<ModoFiltro>('Mostrar temas', 'ap-modo', MODOS, modo, (m) => { modo = m; desenhar(); });
  const barra = el('div', 'ap-filtros');
  barra.append(rotulo, busca, filtros.raiz);

  const contagem = el('p', 'so-leitor');
  contagem.setAttribute('role', 'status');
  const lista = el('ul', 'ap-grade');
  const vazio = el('p', 'ap-vazio', 'Nenhum tema encontrado. Mude a busca ou o filtro.');
  raiz.append(barra, contagem, lista, vazio);

  const porFoco = (chave: string): HTMLElement | null => lista.querySelector<HTMLElement>(`[data-foco="${CSS.escape(chave)}"]`);

  function temas(): TemaPessoal[] {
    if (aba === 'explorar') return TEMAS;
    // O autor dos temas criados aqui é o usuário: acompanha o nome de agora, não o de quando foi salvo.
    const nome = ctx.nomeUsuario();
    return temasInstalados(ctx.estado()).map((t) => (t.proprio && nome ? { ...t, autor: nome } : t));
  }

  function cartao(t: TemaPessoal): HTMLElement {
    const e = ctx.estado();
    const acao = acaoDoTema(e, t.id);
    const li = el('li', acao === 'em-uso' ? 'ap-cartao ap-tema ap-ativo' : 'ap-cartao ap-tema');
    pintarTema(li, t);
    const pessoal = e.pessoais.some((x) => x.id === t.id);
    const origem = pessoal ? (t.proprio ? 'Criado por você' : 'Importado') : undefined;

    // O mesmo botão em todos os estados (aria-disabled em vez de disabled): ao baixar ou aplicar, o foco fica nele.
    const principal = botao('btn ap-acao', '', () => {
      if (acao === 'baixar') void baixarTema(t);
      else if (acao === 'aplicar') void aplicarTemaDaLista(t);
    });
    principal.dataset.foco = `tema-${t.id}`;
    if (acao === 'baixar') {
      principal.append(icone(ICONE_BAIXAR), 'Baixar');
      principal.setAttribute('aria-label', `Baixar tema ${t.nome}`);
    } else if (acao === 'aplicar') {
      principal.classList.add('btn-primario');
      principal.textContent = 'Aplicar';
      principal.setAttribute('aria-label', `Aplicar tema ${t.nome}`);
    } else {
      principal.textContent = 'Em uso';
      principal.setAttribute('aria-label', `Em uso: tema ${t.nome}`);
      principal.setAttribute('aria-disabled', 'true');
    }
    const acoes = el('div', 'ap-acoes');
    acoes.append(principal);
    if (aba === 'instalados') {
      const extra = (texto: string, chave: string, aoClicar: () => void): void => {
        const b = botao('btn ap-acao-extra', texto, aoClicar);
        b.dataset.foco = `${chave}-${t.id}`;
        b.setAttribute('aria-label', `${texto} tema ${t.nome}`);
        acoes.append(b);
      };
      if (t.proprio) extra('Editar', 'editar', () => aoEditar(t));
      if (podeRemover(t.id)) extra('Remover', 'remover', () => { void removerTema(t, pessoal); });
    }
    li.append(previaCartao(), ...legendaTema(t, { emUso: acao === 'em-uso', origem, titulo: 'h3' }), acoes);
    return li;
  }

  function desenhar(): void {
    const ativo = document.activeElement;
    const foco = ativo instanceof HTMLElement && lista.contains(ativo) ? ativo.dataset.foco : undefined;
    const visiveis = filtrarTemas(temas(), modo, busca.value);
    lista.setAttribute('aria-label', aba === 'explorar' ? 'Temas da biblioteca' : 'Temas instalados');
    lista.replaceChildren(...visiveis.map(cartao));
    lista.hidden = visiveis.length === 0;
    vazio.hidden = visiveis.length > 0;
    const texto = `${visiveis.length} ${visiveis.length === 1 ? 'tema' : 'temas'}`;
    if (contagem.textContent !== texto) contagem.textContent = texto;
    if (foco) porFoco(foco)?.focus();
  }

  /** Guarda o que ficou gravado (mesmo numa falha pela metade), redesenha e avisa. */
  function concluir(r: Resultado, certo: string, errado: string): void {
    ctx.mudar(r.estado);
    desenhar();
    if (r.ok) avisar(certo); else avisar(errado, 'erro');
  }

  const baixarTema = (t: TemaPessoal): Promise<void> => ctx.exclusivo(async () => {
    concluir(await baixar(ctx.estado(), t.id, ctx.salvar),
      `Tema ${t.nome} baixado. Já pode ser aplicado.`, `Não foi possível baixar o tema ${t.nome}. Tente de novo.`);
  });

  const aplicarTemaDaLista = (t: TemaPessoal): Promise<void> => ctx.exclusivo(async () => {
    concluir(await aplicar(ctx.estado(), t.id, ctx.salvar),
      `Tema ${t.nome} aplicado.`, `Não foi possível aplicar o tema ${t.nome}. Tente de novo.`);
  });

  async function removerTema(t: TemaPessoal, pessoal: boolean): Promise<void> {
    const emUso = ctx.estado().ativoId === t.id;
    // Embutido fora de uso sai sem pergunta: é só baixar de novo. Importado ou criado não tem volta.
    if (emUso || pessoal) {
      const volta = emUso ? ` Ele está em uso: o app volta para o tema ${TEMA_PADRAO.nome}.` : '';
      const perda = pessoal ? ' Esta ação não pode ser desfeita.' : ' Você pode baixá-lo de novo na biblioteca.';
      if (!(await confirmar({ titulo: 'Remover tema?', texto: `O tema "${t.nome}" sai de Instalados.${volta}${perda}`, sim: 'Remover tema' }))) return;
    }
    await ctx.exclusivo(async () => {
      const ids = [...lista.querySelectorAll<HTMLElement>('.ap-acao')].map((b) => b.dataset.foco!);
      const i = ids.indexOf(`tema-${t.id}`);
      const vizinho = ids[i + 1] ?? ids[i - 1];
      const r = await remover(ctx.estado(), t.id, ctx.salvar);
      const voltou = emUso && r.estado.ativoId !== t.id;
      concluir(r, `Tema ${t.nome} removido.${voltou ? ` O app voltou para o tema ${TEMA_PADRAO.nome}.` : ''}`,
        voltou ? `O app voltou para o tema ${TEMA_PADRAO.nome}, mas não foi possível remover o tema ${t.nome}. Tente de novo.`
          : `Não foi possível remover o tema ${t.nome}. Tente de novo.`);
      // O cartão removido levou o foco: vai para o vizinho ou, sem nenhum à vista, para a busca.
      if (r.ok) ((vizinho && porFoco(vizinho)) || busca).focus();
    });
  }

  return {
    mostrar: (a) => { aba = a; desenhar(); },
    destacar: (id) => {
      modo = 'todos';
      filtros.marcar('todos');
      busca.value = '';
      desenhar();
      porFoco(`tema-${id}`)?.focus();
    },
    focar: (chave) => { porFoco(chave)?.focus(); },
  };
}
