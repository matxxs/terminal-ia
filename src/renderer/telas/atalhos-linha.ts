// Uma linha da tela de Atalhos: a ação, a combinação dela e o que acontece em Alterar (escutar as teclas e, se for o caso, perguntar),
// Remover e Restaurar. A tela (atalhos.ts) cuida da lista, da busca e de "Restaurar todos".
import { lerTecla, propor, remover, textoCombinacao } from '../../shared/atalhos.ts';
import type { Acao, Combinacao, IdAcao, Leitura, Proposta } from '../../shared/atalhos.ts';
import { atalhos } from '../atalhos-registro.ts';
import { avisar } from '../componentes/avisos.ts';
import { el } from '../componentes/dom.ts';
import { citar, gravar, mudarPara, textoBloqueada, textoFica } from './atalhos-gravar.ts';
import { botao, criarEscuta, montarLinha, teclas } from './atalhos-pecas.ts';

const OUTRA = 'Pressione outra combinação, ou Esc para cancelar.';
const IGNORADAS: Record<Extract<Leitura, { tipo: 'ignorada' }>['motivo'], string> = {
  altgr: `AltGr serve para digitar símbolos e não vira atalho. ${OUTRA}`,
  acento: `Essa tecla é de acento e não vira atalho. ${OUTRA}`,
  composicao: `O teclado está compondo um caractere. ${OUTRA}`,
  desconhecida: `O app não reconhece essa tecla. ${OUTRA}`,
};

/** Roda depois do clique que está em andamento, ou assim que se vê que o botão do mouse já não está apertado. */
function depoisDeSoltar(cb: () => void): void {
  const fim = new AbortController();
  const aoSoltar = (e: Event): void => {
    if (e.type === 'pointermove' && (e as PointerEvent).buttons !== 0) return;
    fim.abort();
    setTimeout(cb); // o click vem logo depois do pointerup
  };
  // pointermove e keydown: soltou fora da janela, e o pointerup não chegou.
  for (const t of ['pointerup', 'mouseup', 'pointercancel', 'pointermove', 'keydown']) {
    window.addEventListener(t, aoSoltar, { capture: true, signal: fim.signal });
  }
}

export interface Linha {
  id: IdAcao;
  el: HTMLLIElement;
  pintar(): void;
}

type Fechar = (devolverFoco: boolean) => void;

/** Qual linha está aberta, escutando ou perguntando: só uma por vez em toda a tela. */
export interface Vez {
  /** Volta a linha aberta ao estado normal e, se pedido, devolve o foco a Alterar. null: nenhuma está aberta. */
  fechar: Fechar | null;
  /** A linha aberta que já mandou gravar: Cancelar não desfaz mais, então espera. */
  salvando: Fechar | null;
}

export function criarLinha(a: Acao, vez: Vez): Linha {
  const gravando = (): boolean => vez.fechar !== null && vez.fechar === vez.salvando;
  const idMsg = `at-${a.id.replace('.', '-')}-msg`;
  const { li, selo, celula, acoes, detalhe, alterar, tirar, restaurar } = montarLinha(a, { alterar: escutar, remover: aoRemover, restaurar: aoRestaurar });

  let aberta = false; // esta linha
  function pintar(): void {
    const c = atalhos.mapa()[a.id];
    const focado = document.activeElement;
    selo.hidden = restaurar.hidden = c === a.padrao;
    tirar.hidden = c === null || !!a.obrigatoria;
    if ([tirar, restaurar].some((b) => b === focado && b.hidden)) alterar.focus();
    if (aberta) return;
    celula.replaceChildren(...teclas(c));
    if (alterar.parentNode !== acoes) acoes.replaceChildren(alterar, tirar, restaurar); // recolocar tiraria o foco
  }

  /** Abre a linha com outro conteúdo, fechando a que estiver aberta; `aoFechar` solta o que ela prendeu. */
  function abrir(aoFechar: () => void): void {
    vez.fechar?.(false);
    aberta = true;
    li.classList.add('at-aberta');
    detalhe.hidden = false;
    vez.fechar = (devolverFoco) => {
      vez.fechar = null;
      aberta = false;
      const focoAqui = li.contains(document.activeElement);
      aoFechar();
      li.classList.remove('at-aberta');
      detalhe.hidden = true;
      detalhe.replaceChildren();
      pintar();
      if (devolverFoco && (focoAqui || document.activeElement === document.body)) alterar.focus();
    };
  }
  const cancelar = (): HTMLButtonElement => botao('Cancelar', () => { if (!gravando()) vez.fechar?.(true); });

  function escutar(): void {
    const liberar = atalhos.suspender();
    const { campo, msg } = criarEscuta(a, idMsg);

    let apertado = false; // o botão do mouse (no toque, o mousedown só vem depois do pointerup)
    const eventosMouse = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'pointercancel'];
    const aoMouse = (e: Event): void => { apertado = e.type.endsWith('down'); };
    const parar = (): void => {
      liberar();
      for (const t of eventosMouse) window.removeEventListener(t, aoMouse, true);
      window.removeEventListener('keydown', aoApertar, true);
      window.removeEventListener('keyup', aoSoltar, true);
      li.removeEventListener('focusout', aoPerderFoco);
    };
    const recusar = (texto: string): void => { msg.className = 'at-msg at-msg-erro'; msg.textContent = texto; };
    const usar = (c: Combinacao): void => {
      campo.value = textoCombinacao(c);
      const p = propor(atalhos.mapa(), a.id, c);
      if (p.tipo === 'recusada') { recusar(`${textoCombinacao(c)} não pode ser usada. ${p.motivo} ${OUTRA}`); return; }
      if (p.tipo === 'bloqueada') { recusar(`${textoBloqueada(a.id, c, p.outra)} ${OUTRA}`); return; }
      parar();
      // 'igual' também entra na fila: pode haver uma mudança desta mesma ação ainda sendo salva.
      if (p.tipo === 'livre' || p.tipo === 'igual') { msg.className = 'at-msg'; msg.textContent = 'Salvando…'; void concluir(c, p); return; }
      perguntar(c, p);
    };
    const aoApertar = (e: KeyboardEvent): void => {
      const l = lerTecla(e);
      const esc = l.tipo === 'combinacao' && l.combinacao === 'Escape';
      if (!esc && document.activeElement !== campo) return; // no botão Cancelar, as outras teclas são do botão
      atalhos.prender(e); // nada chega ao app, nem a repetição desta tecla depois que a escuta acabar
      if (e.repeat) return; // inclusive o Enter que acionou Alterar e ainda não foi solto
      if (esc) { vez.fechar?.(true); return; }
      if (l.tipo === 'combinacao') { usar(l.combinacao); return; }
      campo.value = l.tipo === 'modificadores' ? l.texto : '';
      if (l.tipo === 'ignorada' && e.key !== 'AltGraph') recusar(IGNORADAS[l.motivo]);
    };
    const aoSoltar = (e: KeyboardEvent): void => {
      const l = lerTecla(e);
      if (e.key === 'PrintScreen' && l.tipo === 'combinacao') usar(l.combinacao); // só o soltar chega ao app
      else if (l.tipo === 'modificadores' && /^$|\+$/.test(campo.value)) campo.value = l.texto;
    };
    const aoPerderFoco = (e: FocusEvent): void => {
      if (e.relatedTarget instanceof Node && li.contains(e.relatedTarget)) return;
      const saiuDaJanela = !document.hasFocus();
      if (apertado && !saiuDaJanela) {
        // Fechar já faria as linhas de baixo subirem, e o clique cairia fora do botão. Os atalhos voltam agora.
        const minha = vez.fechar;
        parar();
        depoisDeSoltar(() => { if (minha && vez.fechar === minha) minha(false); });
        return;
      }
      vez.fechar?.(saiuDaJanela);
      if (saiuDaJanela) avisar(`O atalho de ${citar(a.id)} não mudou: a janela perdeu o foco. Combinações do Windows, como Alt+Tab, não chegam ao app.`);
    };

    abrir(parar);
    celula.replaceChildren(campo);
    acoes.replaceChildren(cancelar());
    detalhe.replaceChildren(msg);
    campo.focus();
    window.addEventListener('keydown', aoApertar, true);
    window.addEventListener('keyup', aoSoltar, true);
    li.addEventListener('focusout', aoPerderFoco);
    for (const t of eventosMouse) window.addEventListener(t, aoMouse, true);
    li.scrollIntoView({ block: 'nearest' });
  }

  function perguntar(c: Combinacao, p: Extract<Proposta, { tipo: 'conflito' | 'confirmar' | 'bloqueada' }>): void {
    const t = textoCombinacao(c);
    let texto: string;
    let sim: HTMLButtonElement | null = null;
    if (p.tipo === 'bloqueada') texto = textoBloqueada(a.id, c, p.outra);
    else if (p.tipo === 'confirmar') {
      texto = p.perda;
      sim = botao('Usar mesmo assim', () => { void concluir(c, p); }, 'btn btn-primario');
    } else {
      texto = `${t} já é o atalho de ${citar(p.outra)}. Se você trocar, ${citar(p.outra)} ${textoFica(p.outraFica)}.`;
      sim = botao('Trocar', () => { void concluir(c, p); }, 'btn btn-primario');
    }
    const msg = el('p', 'at-msg', texto);
    msg.id = idMsg;
    const nao = cancelar();
    nao.setAttribute('aria-describedby', msg.id); // recebe o foco: o leitor de tela lê a pergunta
    const opcoes = el('div', 'at-opcoes');
    opcoes.append(nao, botao('Escolher outra tecla', () => { if (!gravando()) escutar(); }), ...(sim ? [sim] : []));
    const aoTeclar = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !gravando()) { atalhos.prender(e); vez.fechar?.(true); }
    };

    abrir(() => { li.removeEventListener('keydown', aoTeclar); });
    li.addEventListener('keydown', aoTeclar);
    celula.replaceChildren(...teclas(c));
    acoes.replaceChildren();
    detalhe.replaceChildren(msg, opcoes);
    nao.focus();
    li.scrollIntoView({ block: 'nearest' });
  }

  async function concluir(c: Combinacao, aceita: Proposta): Promise<void> {
    if (gravando()) return;
    const minha = vez.salvando = vez.fechar;
    try {
      await gravar(mudarPara(a, c, aceita), a.id);
    } finally { // mesmo com um erro inesperado, a linha não fica presa em "Salvando…"
      if (minha && vez.fechar === minha) minha(true);
    }
  }

  function aoRemover(): void {
    vez.fechar?.(false);
    void gravar((atual) => {
      const r = remover(atual, a.id);
      return r.ok && atual[a.id] !== null ? { mapa: r.mapa, aviso: `${citar(a.id)} ficou sem atalho.` } : null;
    }, a.id);
  }

  function aoRestaurar(): void {
    const p = propor(atalhos.mapa(), a.id, a.padrao);
    if (p.tipo === 'conflito' || p.tipo === 'bloqueada') { perguntar(a.padrao, p); return; }
    vez.fechar?.(false);
    void gravar(mudarPara(a, a.padrao, p), a.id);
  }

  return { id: a.id, el: li, pintar };
}
