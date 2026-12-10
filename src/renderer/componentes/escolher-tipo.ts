// Modal "Novo terminal": uma opção por CLI detectada (ausentes desabilitadas, com o texto
// "não encontrada") e o terminal comum, sempre disponível.
import type { Api, CliInfo } from '../../shared/api.ts';
import type { TipoCli } from '../../shared/eventos.ts';
import { opcoesNovoTerminal, type OpcaoTerminal } from '../telas/terminais-logica.ts';
import { abrirModal, fecharModal } from './modal.ts';
import { logoCli } from './logo-cli.ts';
import { indiceDaTecla } from '../a11y.ts';

function botaoOpcao(o: OpcaoTerminal, aoEscolher: (tipo: TipoCli) => void): HTMLLIElement {
  const li = document.createElement('li');
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'tt-tipo';
  b.dataset.tipo = o.tipo;
  const logo = document.createElement('span');
  logo.className = 'tt-tipo-logo';
  logo.append(logoCli(o.tipo, 'tt-tipo-logo-img'));
  const nome = document.createElement('span');
  nome.className = 'tt-tipo-nome';
  nome.textContent = o.nome;
  b.append(logo, nome);
  if (!o.disponivel) {
    // aria-disabled (e não disabled): continua no Tab, e o leitor de tela lê o motivo.
    b.setAttribute('aria-disabled', 'true');
    const s = document.createElement('span');
    s.className = 'tt-tipo-situacao';
    s.textContent = o.situacao ?? 'não encontrada';
    b.append(s);
  }
  b.addEventListener('click', () => {
    if (!o.disponivel) return;
    fecharModal();
    aoEscolher(o.tipo);
  });
  li.append(b);
  return li;
}

export async function escolherTipoTerminal(api: Api, aoEscolher: (tipo: TipoCli) => void): Promise<void> {
  let clis: CliInfo[] = [];
  let falhou = false;
  try { clis = await api.clis.detectar(); } catch { falhou = true; }
  const corpo = document.createElement('div');
  corpo.className = 'tt-escolha';
  const nota = document.createElement('p');
  nota.className = 'tt-escolha-nota';
  nota.textContent = falhou
    ? 'Não foi possível verificar as CLIs agora. O terminal comum continua disponível.'
    : 'Escolha a CLI de IA ou um terminal comum. O terminal abre na pasta do projeto.';
  const lista = document.createElement('ul');
  lista.className = 'tt-tipos';
  lista.setAttribute('aria-label', 'Tipos de terminal');
  lista.append(...opcoesNovoTerminal(clis).map((o) => botaoOpcao(o, aoEscolher)));
  // Setas, Home e End também andam entre as opções (Tab continua valendo).
  lista.addEventListener('keydown', (e) => {
    const botoes = [...lista.querySelectorAll<HTMLButtonElement>('.tt-tipo')];
    const i = botoes.indexOf(e.target as HTMLButtonElement);
    if (i === -1) return;
    const destino = indiceDaTecla(e.key, i, botoes.length);
    if (destino === null) return;
    e.preventDefault();
    botoes[destino]!.focus();
  });
  corpo.append(nota, lista);
  const aberto = abrirModal({ titulo: 'Novo terminal', corpo, acoes: [{ rotulo: 'Cancelar', aoClicar: () => {} }] });
  // O modal foca o primeiro botão; melhor começar na primeira opção que pode ser criada.
  lista.querySelector<HTMLElement>('.tt-tipo:not([aria-disabled="true"])')?.focus();
  await aberto;
}
