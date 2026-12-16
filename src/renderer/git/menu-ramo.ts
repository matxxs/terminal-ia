// O menu do ramo, aberto pelo "main ▾" do painel Commit e pelo ramo no rodapé: o ramo e as contas com o servidor no alto,
// e Puxar, Enviar, Trocar de ramo…, Criar ramo… e Juntar outro ramo em <atual>…. E os diálogos desses três: escolher um
// ramo da lista e dar nome ao ramo novo. Quem faz cada coisa é git-tela.ts.
import type { EstadoGit, OperacaoDeRede } from '../../shared/git.ts';
import { el } from '../componentes/dom.ts';
import { montarMenu } from '../componentes/menu.ts';
import { abrirModal } from '../componentes/modal.ts';
import { botao } from '../componentes/pecas.ts';
import { contasDoRamo, TEXTO_CANCELAR_REDE } from './commit-logica.ts';
import { MAX_NOME_RAMO } from '../../shared/git.ts';

export interface AcoesRamo {
  estado(): EstadoGit | null;
  puxar(): void;
  enviar(): void;
  /** Puxar ou enviar na rede: o item dela vira "Cancelar". */
  rede(): OperacaoDeRede | null;
  cancelarRede(): void;
  trocar(): void;
  criar(): void;
  juntar(): void;
}

/** O menu vai no DOM logo depois do botão. `acima`: abre para cima (o do rodapé). */
export function montarMenuRamo(botaoRamo: HTMLButtonElement, acoes: AcoesRamo, id: string, acima: boolean): HTMLElement {
  const item = (texto: string, classe = ''): { b: HTMLButtonElement; texto: HTMLSpanElement; conta: HTMLSpanElement } => {
    const b = botao(`menu-item gm-item ${classe}`.trim(), '');
    const t = el('span', 'gm-texto', texto);
    const c = el('span', 'gm-conta');
    c.setAttribute('aria-hidden', 'true');
    b.append(t, c);
    return { b, texto: t, conta: c };
  };
  const puxar = item('Puxar');
  const enviar = item('Enviar');
  const trocar = item('Trocar de ramo…', 'gm-separa');
  const criar = item('Criar ramo…');
  const juntar = item('Juntar outro ramo…');
  const cabeca = el('div', 'menu-nota gm-cabeca');
  const titulo = el('p', 'gm-titulo');
  const contas = el('p', 'gm-contas');
  cabeca.append(titulo, contas);

  let naRede: OperacaoDeRede | null = null; // como o menu abriu: o clique faz o que o item diz
  const menu = montarMenu(botaoRamo, [puxar.b, enviar.b, trocar.b, criar.b, juntar.b], {
    id,
    nota: cabeca,
    aoAbrir: () => {
      const e = acoes.estado();
      const ramo = e?.ramo ?? null;
      const juncao = e?.juncao != null; // com a junção parada, nada daqui: ela se conclui ou se desfaz no painel
      titulo.replaceChildren('Ramo ', el('span', 'gm-ramo', ramo ?? 'nenhum (fora de um ramo)'));
      contas.textContent = juncao ? 'Junção parada: conclua ou desfaça a junção no painel Commit.' : e ? contasDoRamo(e) : '';
      puxar.b.hidden = !e?.servidor;
      puxar.conta.textContent = e && e.puxar > 0 ? `↓${e.puxar}` : '';
      puxar.texto.textContent = e && e.puxar > 0 ? `Puxar ${e.puxar === 1 ? '1 commit' : `${e.puxar} commits`}` : 'Puxar';
      enviar.b.hidden = !e?.temRemoto;
      let semEnvio: boolean;
      if (e?.servidor) {
        enviar.texto.textContent = e.enviar > 0 ? `Enviar ${e.enviar === 1 ? '1 commit' : `${e.enviar} commits`}` : 'Nada para enviar';
        enviar.conta.textContent = e.enviar > 0 ? `↑${e.enviar}` : '';
        semEnvio = e.enviar === 0;
      } else {
        enviar.texto.textContent = 'Publicar o ramo no servidor…';
        enviar.conta.textContent = '';
        semEnvio = ramo === null;
      }
      juntar.texto.textContent = ramo ? `Juntar outro ramo em ${ramo}…` : 'Juntar outro ramo…';
      for (const [i, parado] of [[puxar, juncao], [enviar, juncao || semEnvio], [trocar, juncao], [criar, juncao], [juntar, juncao || ramo === null]] as const) {
        i.b.setAttribute('aria-disabled', String(parado));
      }
      naRede = acoes.rede();
      if (naRede) {
        const i = naRede === 'puxar' ? puxar : enviar;
        i.texto.textContent = TEXTO_CANCELAR_REDE[naRede];
        i.conta.textContent = '';
        i.b.setAttribute('aria-disabled', 'false');
      }
    },
  });
  if (acima) menu.classList.add('gm-acima');
  const seLivre = (b: HTMLButtonElement, f: () => void): void => {
    b.addEventListener('click', () => { if (b.getAttribute('aria-disabled') !== 'true') f(); });
  };
  seLivre(puxar.b, () => { if (naRede === 'puxar') acoes.cancelarRede(); else acoes.puxar(); });
  seLivre(enviar.b, () => { if (naRede === 'enviar') acoes.cancelarRede(); else acoes.enviar(); });
  seLivre(trocar.b, acoes.trocar);
  seLivre(criar.b, acoes.criar);
  seLivre(juntar.b, acoes.juntar);
  return menu;
}

/** Um item da lista (botões de opção): um ramo, ou o servidor onde publicar; null: desistiu. */
export async function escolherDaLista(p: { titulo: string; texto: string; opcoes: { valor: string; rotulo: string }[]; sim: string }): Promise<string | null> {
  const corpo = el('div', 'gm-escolha');
  const legenda = el('p', 'confirmar-texto', p.texto);
  const grupo = el('fieldset', 'gm-lista');
  grupo.append(el('legend', 'so-leitor', p.titulo));
  const nome = `gm-ramo-${Date.now()}`;
  const radios = p.opcoes.map((o, i) => {
    const r = el('input');
    r.type = 'radio';
    r.name = nome;
    r.value = o.valor;
    r.checked = i === 0;
    const l = el('label', 'gm-opcao');
    const t = el('span', '', o.rotulo);
    t.dir = 'auto';
    l.append(r, t);
    grupo.append(l);
    return r;
  });
  corpo.append(legenda, grupo);
  let escolhido: string | null = null;
  const aberto = abrirModal({
    titulo: p.titulo, corpo,
    acoes: [{ rotulo: 'Cancelar', aoClicar: () => {} }, { rotulo: p.sim, primaria: true, aoClicar: () => { escolhido = radios.find((r) => r.checked)?.value ?? null; } }],
  });
  grupo.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    document.querySelector<HTMLButtonElement>('#modal-acoes .btn-primario')?.click();
  });
  await aberto;
  return escolhido;
}

/** O nome do ramo novo; null: desistiu. Quem confere o nome é o git. */
export async function pedirNomeRamo(atual: string | null): Promise<string | null> {
  const corpo = el('div', 'rn');
  const rotulo = el('label', '', 'Nome do ramo novo');
  rotulo.htmlFor = 'gm-nome';
  const campo = el('input');
  campo.type = 'text';
  campo.id = 'gm-nome';
  campo.maxLength = MAX_NOME_RAMO;
  campo.autocomplete = 'off';
  campo.spellcheck = false;
  const dica = el('p', 'rn-dica', `Sai do ramo ${atual ?? 'atual'}, com o que ele tem agora, e passa a ser o ramo do projeto. Sem espaços; use "-" ou "/" (ex.: feature/desconto).`);
  dica.id = 'gm-nome-dica';
  campo.setAttribute('aria-describedby', dica.id);
  corpo.append(rotulo, campo, dica);
  let nome: string | null = null;
  const aberto = abrirModal({
    titulo: 'Criar ramo', corpo,
    acoes: [{ rotulo: 'Cancelar', aoClicar: () => {} }, { rotulo: 'Criar ramo', primaria: true, aoClicar: () => { nome = campo.value.trim() || null; } }],
  });
  campo.focus();
  campo.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    document.querySelector<HTMLButtonElement>('#modal-acoes .btn-primario')?.click();
  });
  await aberto;
  return nome;
}

/**
 * O que fica num conflito que não é de texto: um botão por escolha, cada um com o nome do que faz, e Cancelar (o primeiro, que
 * recebe o foco). null: desistiu.
 */
export async function escolherLado<T extends string>(p: { titulo: string; texto: string[]; opcoes: { valor: T; rotulo: string }[] }): Promise<T | null> {
  const corpo = el('div', 'gm-escolha');
  for (const t of p.texto) corpo.append(el('p', 'confirmar-texto', t));
  let escolhido: T | null = null;
  await abrirModal({
    titulo: p.titulo, corpo,
    acoes: [{ rotulo: 'Cancelar', aoClicar: () => {} }, ...p.opcoes.map((o) => ({ rotulo: o.rotulo, aoClicar: () => { escolhido = o.valor; } }))],
  });
  return escolhido;
}

/** Um aviso que pede leitura (um commit ficou para trás): numa janela, e não só na linha de situação. */
export function mostrarAtencao(titulo: string, texto: string): void {
  const corpo = el('div', 'gm-erro');
  corpo.append(el('p', 'confirmar-texto gm-atencao', texto));
  void abrirModal({ titulo: `${titulo}: atenção`, corpo, acoes: [{ rotulo: 'Entendi', primaria: true, aoClicar: () => {} }] });
}

/** O erro do git: o resumo em português e, logo abaixo, o texto original. */
export function mostrarErroGit(titulo: string, erro: string, detalhe?: string): void {
  const corpo = el('div', 'gm-erro');
  corpo.append(el('p', 'confirmar-texto gm-erro-resumo', erro));
  if (detalhe) {
    corpo.append(el('p', 'gc-erro-git-titulo', 'O git disse:'));
    const pre = el('pre', 'gc-erro-texto', detalhe);
    pre.tabIndex = 0;
    pre.setAttribute('aria-label', 'Mensagem do git');
    corpo.append(pre);
  }
  void abrirModal({ titulo, corpo, acoes: [{ rotulo: 'Fechar', primaria: true, aoClicar: () => {} }] });
}
