// As janelas "Como instalar" e "Adicionar conta" da tela "CLIs e modelos".
import type { CliInfo } from '../../shared/api.ts';
import { temContas, type Conta, type IaDaTela } from '../../shared/contas.ts';
import { NOME_DA_CLI } from '../../shared/nome-terminal.ts';
import { avisar } from '../componentes/avisos.ts';
import { copiarTexto } from '../componentes/copiar.ts';
import { el } from '../componentes/dom.ts';
import { umPorVez } from '../componentes/gravacao.ts';
import { abrirModal, fecharModal } from '../componentes/modal.ts';
import { erroDoNome, INSTALAR, ondeAdicionar } from './clis-logica.ts';

/** O comando oficial, com "Copiar", e a página oficial. O app não instala nada. */
export function abrirComoInstalar(ia: IaDaTela): void {
  const { comando, node, pagina } = INSTALAR[ia];
  const corpo = el('div', 'cl-janela');
  const codigo = el('code', undefined, comando);
  codigo.id = 'cl-comando';
  const copiar = el('button', 'btn', 'Copiar');
  copiar.type = 'button';
  copiar.setAttribute('aria-label', 'Copiar o comando');
  let volta: ReturnType<typeof setTimeout> | undefined;
  copiar.addEventListener('click', () => {
    if (!copiarTexto(comando)) { avisar('Não foi possível copiar.', 'erro'); return; }
    copiar.textContent = 'Copiado';
    avisar('Comando copiado.', 'fala');
    clearTimeout(volta);
    volta = setTimeout(() => { copiar.textContent = 'Copiar'; }, 2000);
  });
  const linha = el('div', 'cl-comando');
  linha.append(codigo, copiar);
  const site = el('p', 'cl-texto', 'Página oficial: ');
  site.append(el('span', 'cl-url', pagina));
  corpo.append(
    el('p', 'cl-texto', `Rode este comando no PowerShell${node ? ', com o Node.js já instalado' : ''}. Depois, volte aqui e use "Atualizar".`),
    linha, site, el('p', 'cl-aviso', 'O app não instala nada: ele usa o programa que estiver no seu computador.'),
  );
  void abrirModal({ titulo: `Como instalar o ${NOME_DA_CLI[ia]}`, corpo, acoes: [{ rotulo: 'Fechar', aoClicar: () => {} }] });
}

/** Pede a IA e o nome. O erro aparece embaixo do campo, e o que foi digitado fica. `aoCriar`: vale mesmo com a janela já fechada. */
export function abrirAdicionar(contas: readonly Conta[], clis: readonly CliInfo[] | null, aoCriar: (conta: Conta) => void): void {
  const form = el('form', 'cl-janela');
  form.noValidate = true;
  const grupo = el('fieldset', 'cl-ias');
  grupo.append(el('legend', undefined, 'IA'));
  let marcou = false;
  for (const o of ondeAdicionar(contas, clis)) {
    const r = el('input');
    Object.assign(r, { type: 'radio', name: 'cl-nova-ia', value: o.ia, id: `cl-nova-${o.ia}`, disabled: o.motivo !== null });
    if (!r.disabled && !marcou) { r.checked = true; marcou = true; }
    const rotulo = el('label', 'cl-ia-opcao');
    rotulo.htmlFor = r.id;
    rotulo.append(r, ` ${o.rotulo}${o.motivo === null ? '' : ` (${o.motivo})`}`);
    grupo.append(rotulo);
  }
  const rotuloNome = el('label', undefined, 'Nome');
  rotuloNome.htmlFor = 'cl-nova-nome';
  const nome = el('input');
  Object.assign(nome, { id: 'cl-nova-nome', type: 'text', maxLength: 200, autocomplete: 'off', spellcheck: false, placeholder: 'Ex.: Trabalho' });
  const erro = el('p', 'bv-erro');
  erro.id = 'cl-nova-erro';
  erro.setAttribute('role', 'alert');
  const campo = el('div', 'cl-campo');
  campo.append(rotuloNome, nome);
  form.append(grupo, campo, erro);
  const mostrarErro = (msg: string): void => {
    erro.textContent = msg;
    if (msg) nome.setAttribute('aria-invalid', 'true'); else nome.removeAttribute('aria-invalid');
    if (msg) nome.setAttribute('aria-describedby', erro.id); else nome.removeAttribute('aria-describedby');
  };
  nome.addEventListener('input', () => { if (erro.textContent) mostrarErro(''); });

  let aberta = true;
  const criando = umPorVez(); // Enter ou clique repetido não cria duas
  const enviar = (): Promise<void> => criando(async () => {
    const ia = form.querySelector<HTMLInputElement>('input[name="cl-nova-ia"]:checked')?.value;
    if (ia === undefined || !temContas(ia)) { mostrarErro('Escolha a IA.'); return; }
    const motivo = erroDoNome(nome.value);
    if (motivo !== null) { mostrarErro(motivo); nome.focus(); return; }
    let r;
    try { r = await window.api.contas.criar({ ia, nome: nome.value }); } catch { r = { ok: false as const, erro: 'Não deu para adicionar a conta.' }; }
    if (r.ok) {
      if (aberta) fecharModal();
      aoCriar(r.dados);
      avisar(`Conta "${r.dados.nome}" adicionada.`);
      return;
    }
    if (aberta) { mostrarErro(r.erro); nome.focus(); }
  });
  form.addEventListener('submit', (ev) => { ev.preventDefault(); void enviar(); });
  void abrirModal({
    titulo: 'Adicionar conta', corpo: form,
    acoes: [{ rotulo: 'Cancelar', aoClicar: () => {} }, { rotulo: 'Adicionar', primaria: true, fica: true, aoClicar: () => { void enviar(); } }],
  }).then(() => { aberta = false; });
  nome.focus();
}
