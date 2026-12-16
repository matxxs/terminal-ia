// O que cada tecla já faz fora dos atalhos do app: no Windows, nas CLIs, no editor de arquivo e nos campos e botões. Diz o que se
// perde ao usar a tecla como atalho (atalhos.ts: classificar) e onde a interface fica com ela. Lógica pura.
import { decompor, textoCombinacao, type Combinacao, type Partes } from './teclas.ts';

export function motivoRecusa({ ctrl, alt, shift, win, tecla }: Partes): string | null {
  if (win) return 'As combinações com a tecla Windows são do próprio Windows e não chegam ao app.';
  if (tecla === 'PrintScreen') return 'O Windows usa Print Screen para a captura de tela.';
  if (tecla === 'CapsLock' || tecla === 'NumLock' || tecla === 'ScrollLock') return 'Essa tecla liga e desliga um modo do teclado e não serve de atalho.';
  if (alt && tecla === 'Tab') return 'O Windows usa Alt+Tab para trocar de janela.';
  if (tecla === 'Escape') {
    if (alt && !ctrl) return 'O Windows usa Alt+Esc para trocar de janela.';
    if (ctrl && !alt) return shift ? 'O Windows usa Ctrl+Shift+Esc para abrir o Gerenciador de Tarefas.' : 'O Windows usa Ctrl+Esc para abrir o menu Iniciar.';
    if (!ctrl && !alt && !shift) return 'Esc cancela a escolha de tecla e fecha as janelas do app.';
  }
  if (ctrl && alt && tecla === 'Delete') return 'O Windows usa Ctrl+Alt+Delete para a tela de segurança.';
  if (alt && !ctrl) {
    if (tecla === 'F4') return 'O Windows usa Alt+F4 para fechar a janela.';
    if (tecla === 'Space') return 'O Windows usa Alt+Espaço para abrir o menu da janela.';
    if (/^Num\d$/.test(tecla)) return 'O Windows usa Alt com os números do teclado numérico para digitar caracteres pelo código.';
  }
  return null;
}

/** O que Ctrl+letra costuma fazer nas CLIs. */
const USO_CTRL: Readonly<Record<string, string>> = {
  A: 'ir para o início da linha', B: 'voltar no texto ou mandar a tarefa para segundo plano', C: 'interromper o que está rodando',
  D: 'encerrar a CLI', E: 'ir para o fim da linha', F: 'avançar no texto', G: 'abrir o texto em um editor', H: 'apagar o caractere anterior',
  I: 'funcionar como Tab', J: 'quebrar a linha sem enviar', K: 'apagar até o fim da linha', L: 'limpar a tela', M: 'funcionar como Enter',
  N: 'ir para o próximo comando', O: 'mostrar os detalhes da resposta', P: 'voltar ao comando anterior', Q: 'continuar a saída pausada',
  R: 'buscar no histórico', S: 'pausar a saída ou guardar o texto', T: 'mostrar a lista de tarefas', U: 'apagar a linha', V: 'colar',
  W: 'apagar a palavra anterior', X: 'começar atalhos de duas teclas', Y: 'recolocar o texto apagado', Z: 'desfazer ou suspender a CLI',
};

function usoNavegacao({ ctrl, alt, shift, tecla }: Partes): string | null {
  switch (tecla) {
    case 'Enter': return alt ? 'quebrar a linha sem enviar' : 'enviar o que você digitou'; // com Shift ou Ctrl, o xterm manda o mesmo Enter
    case 'Tab': return shift ? 'trocar o modo da CLI' : 'completar comandos e nomes';
    case 'Escape': return 'interromper ou voltar';
    case 'Backspace': case 'Delete': return 'apagar texto';
    case 'Insert': return shift ? 'colar' : ctrl ? 'copiar' : 'trocar entre inserir e substituir texto';
    case 'PageUp': case 'PageDown': return 'rolar o texto';
    case 'ArrowUp': case 'ArrowDown': return 'andar pelo histórico e pelos menus';
    case 'ArrowLeft': case 'ArrowRight': case 'Home': case 'End': return 'andar pelo texto';
    default: return null;
  }
}

const ehTeclaF = (tecla: string): boolean => /^F\d+$/.test(tecla);
/** Teclas que acionam ou percorrem botões e listas. */
const ehTeclaDeControle = (tecla: string): boolean => /^(Enter|Space|Arrow.+|Home|End|PageUp|PageDown)$/.test(tecla);

/** Com Ctrl, as que editam um campo de texto: selecionar tudo, copiar, colar, desfazer, andar e apagar por palavra… */
const editaCampo = ({ ctrl, alt, win, shift, tecla }: Partes): boolean =>
  ctrl && !alt && !win && (shift ? /^([VZ]|Arrow.+|Home|End|Backspace|Delete|Insert)$/ : /^([ACVXYZ]|Arrow.+|Home|End|Backspace|Delete|Insert)$/).test(tecla);

const CTRL_NO_EDITOR: Readonly<Record<string, string>> = {
  A: 'seleciona todo o texto', C: 'copia', V: 'cola', X: 'recorta', Y: 'refaz', Z: 'desfaz', Insert: 'copia', S: 'salva o arquivo', F: 'abre a busca',
};
/**
 * O que a tecla faz no editor de arquivo; null: ele não a usa. Ctrl+↑ e Ctrl+↓ são as teclas de mudança (os padrões); as
 * outras de edição (Ctrl+setas, Ctrl+Z…), as que digitam e andam pelo texto, Tab (recuo), Ctrl+S e Ctrl+F são dele.
 */
export function usoNoEditor(p: Partes): string | null {
  const { ctrl, alt, shift, tecla } = p;
  if (alt || ehTeclaF(tecla) || tecla === 'Pause') return null;
  const anda = /^(Arrow.+|Home|End|PageUp|PageDown)$/.test(tecla);
  if (!ctrl) {
    if (anda) return shift ? 'seleciona o texto' : 'anda pelo texto';
    if (tecla === 'Backspace' || tecla === 'Delete') return 'apaga o texto';
    if (tecla === 'Enter') return 'quebra a linha';
    if (tecla === 'Tab') return 'muda o recuo das linhas';
    if (tecla === 'Insert') return shift ? 'cola' : null;
    if (tecla === 'ContextMenu') return 'abre o menu do texto';
    return 'digita no texto';
  }
  if (!shift && (tecla === 'ArrowUp' || tecla === 'ArrowDown')) return null;
  if (!editaCampo(p) && !(!shift && (tecla === 'S' || tecla === 'F'))) return null;
  if (anda) return shift ? 'seleciona o texto' : 'anda pelo texto';
  if (tecla === 'Backspace' || tecla === 'Delete') return 'apaga uma palavra';
  if (shift && tecla === 'Z') return 'refaz';
  return CTRL_NO_EDITOR[tecla] ?? null;
}

/** O que muda fora dos terminais. Acompanha `cedeParaInterface`. */
export function efeitoNoApp(p: Partes): string {
  const { ctrl, alt, tecla } = p;
  if (ctrl || alt) return editaCampo(p) ? ' Nos campos do app, continua funcionando como antes.' : '';
  if (tecla === 'Tab') return ' Fora dos terminais, continua passando de um controle para outro.';
  return ehTeclaDeControle(tecla)
    ? ' Nos botões e campos do app, continua funcionando como antes. Fora deles, ela aciona o atalho.'
    : ' Nos campos do app, continua funcionando como antes. Fora dos campos, ela aciona o atalho.';
}

// Segue o que o xterm manda para a CLI: combinação que ele não traduz em nada (Ctrl+Shift+letra, Ctrl+Alt+letra…) é livre.
export function perdaNaCli(c: Combinacao, p: Partes): string | null {
  const { ctrl, alt, shift, tecla } = p;
  if (ehTeclaF(tecla) || tecla === 'Pause' || tecla === 'ContextMenu') return null;
  const texto = textoCombinacao(c);
  const usada = (uso: string): string => `Nas CLIs, ${texto} costuma ${uso}. Como atalho, deixa de chegar aos terminais.`;

  const navegacao = usoNavegacao(p);
  if (navegacao) return usada(navegacao);
  if (!ctrl && !alt) return `Você deixa de digitar com a tecla ${texto} nos terminais.`;
  if (tecla === 'Space') return usada('abrir sugestões ou marcar texto');
  if (tecla.startsWith('Num') || (ctrl && alt)) return null;
  if (alt) return usada('acionar um comando da própria CLI');
  if (shift) return tecla === '-' ? usada('desfazer') : tecla === '2' ? usada('marcar texto') : null;
  const uso = USO_CTRL[tecla];
  if (uso) return usada(uso);
  return /^[3-8[\]\\]$/.test(tecla) ? usada('enviar um comando de controle') : null;
}

/**
 * Onde está o foco quando a tecla chega: no xterm, em campo de texto ou lista, no editor de arquivo (o texto e a busca dele),
 * em outro controle, ou em nada disso.
 */
export type LocalDoFoco = 'terminal' | 'texto' | 'editor' | 'controle' | 'livre';

/**
 * Atalho que, neste lugar, a interface precisa para ela: sem Ctrl nem Alt (Enter, Tab, uma letra…) ou, num campo de texto,
 * uma tecla de edição (Ctrl+V, Ctrl+Z…). A tecla segue o caminho normal. Sem isto, quem só usa o teclado escolheria Tab ou
 * Enter e não conseguiria voltar para desfazer. No editor de arquivo, também Ctrl+S e Ctrl+F: as teclas dele são fixas,
 * como no VS Code (TECLAS_DO_EDITOR), e nenhum atalho do app as toma lá dentro.
 */
export function cedeParaInterface(c: Combinacao, local: LocalDoFoco): boolean {
  const p = decompor(c);
  const { ctrl, alt, win, tecla } = p;
  if (local === 'editor') {
    if (usoNoEditor(p) !== null) return true;
    local = 'texto';
  }
  if (local === 'texto' && editaCampo(p)) return true;
  if (local === 'terminal' || ctrl || alt || win || ehTeclaF(tecla)) return false;
  if (tecla === 'Tab' || local === 'texto') return true;
  return local === 'controle' && ehTeclaDeControle(tecla);
}
