// Modal "Renomear", das CLIs que não dão o próprio nome (nomeAutomatico).
// Campo com o nome atual; Enter ou Salvar grava, Esc ou Cancelar desiste. Vazio (ou o
// próprio nome padrão) volta ao nome da CLI. A limpeza e o limite de 40 caracteres valem no main.
import type { Api } from '../../shared/api.ts';
import type { TerminalReg } from '../../main/db.ts';
import { MAX_NOME_TERMINAL, ROTULO_CLI, nomeExibicao } from '../../shared/nome-terminal.ts';
import { criarGravacao, type ResultadoGravacao } from './gravacao.ts';
import { abrirModal } from './modal.ts';

/**
 * Devolve o registro atualizado se gravou (mesmo que Esc tenha fechado o modal durante a gravação); null se
 * desistiu ou falhou (a falha já foi avisada).
 */
export async function abrirRenomear(t: TerminalReg, titulo: string, api: Api): Promise<ResultadoGravacao<TerminalReg> | null> {
  const padrao = ROTULO_CLI[t.tipo];
  const corpo = document.createElement('div');
  corpo.className = 'rn';
  const rotulo = document.createElement('label');
  rotulo.htmlFor = 'rn-nome';
  rotulo.textContent = 'Nome do terminal';
  const campo = document.createElement('input');
  campo.type = 'text';
  campo.id = 'rn-nome';
  campo.maxLength = MAX_NOME_TERMINAL;
  campo.value = nomeExibicao(t);
  campo.autocomplete = 'off';
  campo.spellcheck = false;
  const dica = document.createElement('p');
  dica.className = 'rn-dica';
  dica.id = 'rn-dica';
  dica.textContent = `Até ${MAX_NOME_TERMINAL} caracteres. Deixe vazio para voltar ao nome padrão (${padrao}).`;
  campo.setAttribute('aria-describedby', dica.id);
  corpo.append(rotulo, campo, dica);

  const gravacao = criarGravacao<TerminalReg>();
  const aberto = abrirModal({
    titulo: `Renomear ${titulo}`, corpo,
    acoes: [
      { rotulo: 'Cancelar', aoClicar: () => {} },
      {
        rotulo: 'Salvar', primaria: true,
        aoClicar: () => gravacao.gravar(async () => {
          const valor = campo.value.trim() === padrao ? '' : campo.value;
          let r: Awaited<ReturnType<Api['terminais']['renomear']>>;
          try { r = await api.terminais.renomear(t.id, valor); } catch { r = { ok: false, erro: 'Não foi possível renomear o terminal.' }; }
          if (!r.ok) throw new Error(r.erro);
          return r.dados;
        }),
      },
    ],
  });
  campo.select(); // o modal já focou o campo: digitar troca o nome inteiro
  const btnSalvar = document.querySelector<HTMLButtonElement>('#modal-acoes .btn-primario');
  campo.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    btnSalvar?.click();
  });
  return gravacao.resultado(aberto);
}
