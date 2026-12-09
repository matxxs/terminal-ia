import type { Projeto } from '../../main/db.ts';
import { iniciais } from '../../shared/nome.ts';
import { irPara, aoMudarTela, type Tela } from '../roteador.ts';

export interface EstadoLateral {
  nome: string;
  projetos: Projeto[];
  contagem: Record<number, number>;
  projetoAtivo: number | null;
  aoEscolherPasta: () => void;
  aoEscolherProjeto: (id: number) => void;
}

interface Item { tela: Tela; rotulo: string; breve?: boolean }

const NS = 'http://www.w3.org/2000/svg';
function icone(d: string): SVGElement {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', 'icone');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
}
const ICONES = {
  inicio: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  pasta: 'M3 6a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z',
  mais: 'M12 5v14M5 12h14',
  terminais: 'M4 5h16v14H4zM7 9l3 3-3 3M12 15h5',
  orquestrar: 'M12 4v6M12 10l-6 6M12 10l6 6M5 16a2 2 0 104 0 2 2 0 10-4 0M15 16a2 2 0 104 0 2 2 0 10-4 0',
  memoria: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h4',
  permissoes: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  clis: 'M7 7h10v10H7zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4',
  uso: 'M4 20h16M7 20v-7M12 20V6M17 20v-10',
  aparencia: 'M12 3a9 9 0 100 18c1.5 0 2-1 1.5-2s0-2 1.5-2h2a3 3 0 003-3c0-6-4-11-8-11z',
};

function criarItem(i: Item, atual: Tela | null): HTMLElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'nav-item';
  b.dataset.foco = 'nav-' + i.tela;
  b.append(icone(ICONES[i.tela as keyof typeof ICONES] ?? ICONES.terminais));
  const t = document.createElement('span');
  t.className = 'nav-rotulo';
  t.textContent = i.rotulo;
  b.append(t);
  if (i.breve) {
    b.setAttribute('aria-disabled', 'true');
    const e = document.createElement('span');
    e.className = 'nav-breve';
    e.textContent = 'em breve';
    b.append(e);
  } else {
    b.addEventListener('click', () => irPara(i.tela));
    if (atual === i.tela) b.setAttribute('aria-current', 'page');
  }
  return b;
}

function secao(titulo: string, mono?: string): HTMLElement {
  const h = document.createElement('div');
  h.className = 'nav-secao';
  h.textContent = titulo;
  if (mono) {
    const m = document.createElement('span');
    m.className = 'nav-mono';
    m.textContent = mono;
    h.append(m);
  }
  return h;
}

export function montarLateral(estado: EstadoLateral): () => void {
  const raiz = document.getElementById('lateral')!;
  let atual: Tela | null = null;

  const desenhar = (): void => {
    const filhos: Node[] = [];

    const marca = document.createElement('div');
    marca.className = 'marca';
    const logo = document.createElement('span');
    logo.className = 'marca-logo';
    logo.append(icone(ICONES.terminais));
    const nome = document.createElement('span');
    nome.className = 'marca-nome';
    nome.textContent = 'Terminal IA';
    marca.append(logo, nome);
    filhos.push(marca);

    const nav = document.createElement('nav');
    nav.setAttribute('aria-label', 'Principal');
    nav.append(criarItem({ tela: 'inicio', rotulo: 'Início' }, atual));

    nav.append(secao('PROJETOS (PASTAS)'));
    for (const p of estado.projetos) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nav-item nav-projeto';
      b.dataset.foco = `projeto-${p.id}`;
      b.append(icone(ICONES.pasta));
      const t = document.createElement('span');
      t.className = 'nav-rotulo nav-mono';
      t.textContent = p.nome;
      const n = estado.contagem[p.id] ?? 0;
      const c = document.createElement('span');
      c.className = 'contador';
      const num = document.createElement('span');
      num.setAttribute('aria-hidden', 'true');
      num.textContent = String(n);
      const leitor = document.createElement('span');
      leitor.className = 'so-leitor';
      leitor.textContent = `${n} ${n === 1 ? 'terminal' : 'terminais'}`;
      c.append(num, leitor);
      b.append(t, c);
      if (p.id === estado.projetoAtivo) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => estado.aoEscolherProjeto(p.id));
      nav.append(b);
    }
    const abrir = document.createElement('button');
    abrir.type = 'button';
    abrir.className = 'nav-item nav-abrir';
    abrir.dataset.foco = 'abrir-pasta';
    abrir.append(icone(ICONES.mais));
    const at = document.createElement('span');
    at.className = 'nav-rotulo';
    at.textContent = 'Abrir pasta…';
    abrir.append(at);
    abrir.addEventListener('click', estado.aoEscolherPasta);
    nav.append(abrir);

    const ativo = estado.projetos.find((p) => p.id === estado.projetoAtivo);
    nav.append(ativo ? secao('EM ', ativo.nome) : secao('NO PROJETO'));
    nav.append(criarItem({ tela: 'terminais', rotulo: 'Terminais' }, atual));
    nav.append(criarItem({ tela: 'orquestrar', rotulo: 'Orquestrar', breve: true }, atual));
    nav.append(criarItem({ tela: 'memoria', rotulo: 'Memória e conhecimento', breve: true }, atual));
    nav.append(criarItem({ tela: 'permissoes', rotulo: 'Permissões', breve: true }, atual));

    nav.append(secao('MINHA CONTA'));
    nav.append(criarItem({ tela: 'clis', rotulo: 'CLIs e modelos', breve: true }, atual));
    nav.append(criarItem({ tela: 'uso', rotulo: 'Uso e custos', breve: true }, atual));
    nav.append(criarItem({ tela: 'aparencia', rotulo: 'Aparência e temas' }, atual));
    filhos.push(nav);

    const rodape = document.createElement('div');
    rodape.className = 'rodape-lateral';
    const av = document.createElement('span');
    av.className = 'avatar';
    av.setAttribute('aria-hidden', 'true');
    av.textContent = estado.nome ? iniciais(estado.nome) : '?';
    const dados = document.createElement('span');
    dados.className = 'perfil';
    const n = document.createElement('span');
    n.className = 'perfil-nome';
    n.textContent = estado.nome || 'Seu nome';
    const s = document.createElement('span');
    s.className = 'perfil-sub';
    s.textContent = 'Perfil local';
    dados.append(n, s);
    rodape.append(av, dados);
    filhos.push(rodape);

    raiz.replaceChildren(...filhos);
  };

  aoMudarTela((t) => { atual = t; desenhar(); });
  desenhar();
  return desenhar;
}
