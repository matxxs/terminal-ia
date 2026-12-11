// As duas opções de terminal de administrador, no fim do menu "+": abrem uma janela do Windows, com a confirmação do Windows.
import { el, icone } from './dom.ts';
import { botao } from './pecas.ts';

export type ShellAdm = 'powershell' | 'cmd';
export const OPCOES_ADM: readonly (readonly [ShellAdm, string])[] = [
  ['powershell', 'PowerShell como administrador'], ['cmd', 'Prompt de Comando como administrador'],
];
export const DICA_ADM = 'Abre numa janela do Windows, com a confirmação do Windows';
const ESCUDO = 'M12 3l7 3v5c0 5-3 8.5-7 10-4-1.5-7-5-7-10V6z';

/** Um botão por opção, com o escudo; o primeiro tem uma linha de separação acima. */
export function montarOpcoesAdm(aoEscolher: (shell: ShellAdm) => void): HTMLButtonElement[] {
  return OPCOES_ADM.map(([shell, nome], i) => {
    const b = botao(i === 0 ? 'op op-adm op-adm-primeira' : 'op op-adm');
    const ic = icone(ESCUDO);
    ic.classList.add('op-logo');
    b.append(ic, el('span', 'op-nome', nome));
    b.title = DICA_ADM;
    b.dataset.adm = shell;
    b.addEventListener('click', (e) => { if (e.detail < 2) aoEscolher(shell); });
    // Enter segurado ao abrir o menu não escolhe sozinho: pediria a confirmação do Windows.
    b.addEventListener('keydown', (e) => { if (e.repeat && e.key === 'Enter') e.preventDefault(); });
    return b;
  });
}
