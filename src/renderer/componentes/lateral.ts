// O menu lateral: monta, redesenha (guardando o foco e a rolagem) e mostra a dica do que está com o foco do teclado. As peças
// dele são de lateral-itens.ts; o grupo PASTAS e o menu de cada pasta, de lateral-pastas.ts.
import type { Projeto } from '../../main/db.ts';
import { aoMudarTela, type Tela } from '../roteador.ts';
import { criarMarca, criarNav, criarPerfil } from './lateral-itens.ts';
import { montarMenuDaPasta, type GrupoPastas } from './lateral-pastas.ts';

export interface EstadoLateral extends GrupoPastas {
  nome: string;
  projetos: Projeto[];
  contagem: Record<number, number>;
  /** Com dois projetos lado a lado, o do lado em uso. */
  projetoAtivo: number | null;
  /** Os que aparecem na tela de terminais, da esquerda para a direita. */
  projetosNaTela: readonly number[];
  aoEscolherPasta: () => void;
  aoEscolherProjeto: (id: number) => void;
  /** Recolhida: só ícones (nome acessível em aria-label e dica em title). */
  recolhida: boolean;
  aoAlternarLateral: () => void;
}

// Largura animada só sem "reduzir movimento"; durante a animação os textos somem (nada pela metade).
let timerAnimacao: ReturnType<typeof setTimeout> | null = null;
function animarLargura(app: HTMLElement): void {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  app.classList.add('lateral-animando');
  if (timerAnimacao) clearTimeout(timerAnimacao);
  timerAnimacao = setTimeout(() => { timerAnimacao = null; app.classList.remove('lateral-animando'); }, 200);
}

// Itens com dica (todos, na barra recolhida; na aberta, os "em breve", o perfil e o botão de recolher): o texto do
// title também aparece com o foco do teclado, ao lado da barra. É só visual (aria-hidden): o nome acessível já está no aria-label do item.
// Devolve como escondê-la.
function montarDica(raiz: HTMLElement): () => void {
  const dica = document.createElement('div');
  dica.className = 'lateral-dica';
  dica.setAttribute('aria-hidden', 'true');
  dica.hidden = true;
  document.body.append(dica);
  const esconderDica = (): void => { dica.hidden = true; };
  raiz.addEventListener('focusin', (e) => {
    const alvo = e.target;
    if (!(alvo instanceof HTMLElement) || !alvo.title || !alvo.matches(':focus-visible')) {
      esconderDica();
      return;
    }
    const r = alvo.getBoundingClientRect();
    dica.textContent = alvo.title;
    dica.style.top = `${Math.round(r.top + r.height / 2)}px`;
    // No título de PASTAS os botões ficam lado a lado: a dica vai para a borda da barra, sem cobrir o vizinho.
    const fim = alvo.closest('.nav-grupo') ? raiz.getBoundingClientRect().right : r.right;
    dica.style.left = `${Math.round(fim + 8)}px`;
    dica.hidden = false;
  });
  raiz.addEventListener('focusout', esconderDica);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') esconderDica(); });
  return esconderDica;
}

export function montarLateral(estado: EstadoLateral): () => void {
  const raiz = document.getElementById('lateral')!;
  let atual: Tela | null = null;

  const esconderDica = montarDica(raiz);
  const menuDaPasta = montarMenuDaPasta(estado);

  const desenhar = (): void => {
    menuDaPasta.fechar(); // antes de ver onde está o foco: fechar o devolve à pasta
    esconderDica();
    const recolhida = estado.recolhida;
    const app = document.getElementById('app');
    app?.classList.toggle('lateral-recolhida', recolhida);
    // Redesenhar troca os botões: o foco volta ao equivalente novo (mesmo data-foco).
    const comFoco = document.activeElement;
    const focoAntes = comFoco instanceof HTMLElement && raiz.contains(comFoco) ? comFoco.dataset.foco : undefined;
    const rolagem = raiz.querySelector('nav')?.scrollTop ?? 0;

    const marca = criarMarca(recolhida, () => {
      if (app) animarLargura(app);
      estado.aoAlternarLateral();
    });
    const nav = criarNav(estado, atual);
    nav.addEventListener('scroll', esconderDica, { passive: true });
    menuDaPasta.ligar(nav);
    raiz.replaceChildren(marca, nav, criarPerfil(estado.nome));
    if (rolagem > 0) nav.scrollTop = rolagem; // a lista não volta ao topo a cada terminal criado ou fechado
    if (focoAntes) raiz.querySelector<HTMLElement>(`[data-foco="${CSS.escape(focoAntes)}"]`)?.focus();
  };

  aoMudarTela((t) => {
    atual = t;
    desenhar();
    // Aberta pelo perfil, o item dela pode estar fora da parte visível da lista. Nas outras telas a lista não se mexe.
    if (t === 'configuracoes') raiz.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
  });
  desenhar();
  return desenhar;
}
