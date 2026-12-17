// O que o histórico do Chat faz com uma conversa, sempre com uma pergunta antes: renomear e apagar.
import { MAX_TITULO_CONVERSA } from '../../shared/chat.ts';
import type { ConversaChat } from '../../shared/chat.ts';
import { avisar } from '../componentes/avisos.ts';
import { confirmar } from '../componentes/confirmar.ts';
import { el } from '../componentes/dom.ts';
import { abrirModal } from '../componentes/modal.ts';
import type { EstadoChat } from './chat-estado.ts';
import { validarTitulo } from './chat-logica.ts';

/** "Nome da conversa", com o nome de agora. */
function criarCampoDoNome(titulo: string): { corpo: HTMLElement; campo: HTMLInputElement } {
  const corpo = el('div', 'rn');
  const rotulo = el('label', undefined, 'Nome da conversa');
  rotulo.htmlFor = 'rn-nome';
  const campo = el('input');
  campo.type = 'text';
  campo.id = 'rn-nome';
  campo.maxLength = MAX_TITULO_CONVERSA;
  campo.value = titulo;
  campo.autocomplete = 'off';
  campo.spellcheck = false;
  corpo.append(rotulo, campo);
  return { corpo, campo };
}

export async function renomearConversa(estado: EstadoChat, c: ConversaChat): Promise<void> {
  const { corpo, campo } = criarCampoDoNome(c.titulo);
  const fechou = abrirModal({
    titulo: 'Renomear conversa', corpo,
    acoes: [
      { rotulo: 'Cancelar', aoClicar: () => {} },
      {
        rotulo: 'Salvar', primaria: true,
        aoClicar: async () => {
          const v = validarTitulo(campo.value);
          if (!v.ok) throw new Error(v.erro);
          const erro = v.titulo === c.titulo ? null : await estado.renomear(c.id, v.titulo);
          if (erro) throw new Error(erro);
        },
      },
    ],
  });
  campo.select(); // o modal já focou o campo: digitar troca o nome inteiro
  const salvar = document.querySelector<HTMLButtonElement>('#modal-acoes .btn-primario');
  campo.addEventListener('input', () => { if (salvar) salvar.disabled = !validarTitulo(campo.value).ok; });
  campo.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    if (!e.repeat) salvar?.click();
  });
  await fechou;
}

export async function apagarConversa(estado: EstadoChat, c: ConversaChat): Promise<void> {
  const sim = await confirmar({ titulo: 'Apagar conversa?', texto: `“${c.titulo}” e todas as mensagens dela serão apagadas. Não dá para desfazer.`, sim: 'Apagar' });
  if (!sim) return;
  const erro = await estado.apagar(c.id);
  if (erro) avisar(erro, 'erro');
}
