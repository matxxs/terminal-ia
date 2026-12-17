// A janela "Contas desta pasta": em que conta de cada IA os terminais novos da pasta abrem. Só aparecem as IAs com mais de uma conta. Cada
// escolha grava na hora; os terminais que já estão abertos continuam na conta deles. Abre pelo "⋯" da tela de terminais e pelo botão direito
// na pasta, no menu lateral.
import type { Projeto } from '../../main/db.ts';
import { IAS_DA_TELA, temContas, type IaComConta } from '../../shared/contas.ts';
import { NOME_DA_CLI } from '../../shared/nome-terminal.ts';
import { contasDoApp } from '../contas-estado.ts';
import { el } from '../componentes/dom.ts';
import { abrirModal } from '../componentes/modal.ts';

const IAS_COM_CONTAS: readonly IaComConta[] = IAS_DA_TELA.filter(temContas);
const comVariasContas = (): IaComConta[] => IAS_COM_CONTAS.filter((ia) => contasDoApp.daIa(ia).length > 1);

/** Há o que escolher: alguma IA tem mais de uma conta. Sem isso, o item do menu nem aparece. */
export const podeEscolherConta = (): boolean => comVariasContas().length > 0;

export function abrirContasDaPasta(projeto: Projeto): void {
  const ias = comVariasContas();
  if (ias.length === 0) return;
  const corpo = el('div', 'cl-janela');
  const texto = el('p', 'cl-texto', 'Os terminais novos desta pasta abrem nestas contas. Os que já estão abertos continuam onde estão. No "+", dá para abrir em outra conta só daquela vez.');
  texto.id = 'cp-texto';
  const status = el('p', 'cl-status');
  status.setAttribute('role', 'status');
  const dizer = (t: string, erro = false): void => { status.textContent = t; status.toggleAttribute('data-erro', erro); };
  let aberta = true;
  corpo.append(texto);

  for (const ia of ias) {
    const id = `cp-${ia}`;
    const rotulo = el('label', undefined, NOME_DA_CLI[ia]);
    rotulo.htmlFor = id;
    const escolha = el('select');
    escolha.id = id;
    escolha.setAttribute('aria-describedby', 'cp-texto');
    escolha.append(...contasDoApp.daIa(ia).map((c) => {
      const o = el('option', undefined, c.nome);
      o.value = c.id;
      return o;
    }));
    escolha.value = contasDoApp.daPasta(projeto.id, ia);
    const linha = el('div', 'cl-campo cp-campo');
    linha.append(rotulo, escolha);
    corpo.append(linha);
    // Com as setas, cada passo grava: só a resposta do último pedido vale para o que a janela mostra.
    let pedidos = 0;
    escolha.addEventListener('change', () => {
      const este = ++pedidos;
      const valor = escolha.value;
      void contasDoApp.definirDaPasta(projeto.id, ia, valor).then((motivo) => {
        if (!aberta || este !== pedidos) return;
        if (motivo === null) { dizer(`Salvo. Os próximos terminais do ${NOME_DA_CLI[ia]} nesta pasta abrem em ${contasDoApp.nome(ia, valor) ?? 'outra conta'}.`); return; }
        escolha.value = contasDoApp.daPasta(projeto.id, ia); // volta à que vale
        dizer(motivo, true);
      });
    });
  }
  corpo.append(status);
  void abrirModal({ titulo: `Contas de ${projeto.nome}`, corpo, acoes: [{ rotulo: 'Fechar', aoClicar: () => {} }] })
    .then(() => { aberta = false; });
}
