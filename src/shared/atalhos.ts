// Atalhos de teclado configuráveis: ações, leitura da tecla, textos, conflitos e o que é gravado. Lógica pura.
//
// Uma combinação é um texto em forma única: modificadores na ordem Ctrl, Alt, Shift, Win e a tecla ("Ctrl+Shift+N",
// "Ctrl+,", "F6"). Duas combinações são a mesma quando os textos são iguais.
//
// `key` ou `code`, por tipo de tecla (o teclado do usuário é ABNT2):
// - Letras: `key`, em maiúscula. É a letra impressa na tecla em qualquer layout, e Shift e Caps Lock só mudam a caixa.
//   `code` entra só se o alfabeto não é o latino, ou se Ctrl+Alt trocou a letra pelo símbolo do AltGr (Ctrl+Alt+C = ₢).
// - Números da fileira de cima: `code`. Com Shift, `key` vira o símbolo (! @ #) e, no 6 do ABNT2, um acento (¨).
// - Pontuação: `key`, desfazendo o Shift (< volta a ser vírgula). `code` dá o nome da posição no teclado americano: no
//   ABNT2 a tecla ; é "Slash" e a / é "IntlRo", e a tela mostraria uma tecla que não é a que o usuário apertou.
// - Teclado numérico: `code`. Ctrl+1 de cima e Ctrl+1 do numérico são teclas diferentes, e a vírgula do numérico não abre
//   as Configurações. Sem Num Lock (ou com Shift, que o Windows desfaz), a tecla já chega como End, seta etc. e vale como
//   a tecla comum. O Enter do numérico é Enter.
// - Teclas com nome (Enter, Tab, F6, setas): `key`, que é a função delas em qualquer layout.

/** Chave da tabela config: `{ [id da ação]: combinação | null }`, só com o que difere do padrão; null é "sem atalho". */
export const CHAVE_ATALHOS = 'atalhos';

export type Combinacao = string;

export type IdAcao =
  | 'terminal.novo' | 'terminal.novoMesmaCli' | 'terminal.fechar' | 'terminal.renomear'
  | 'aba.proxima' | 'aba.anterior' | 'projeto.outro'
  | 'terminal.sairProximo' | 'terminal.sairAnterior' | 'terminal.copiar' | 'terminal.colar'
  | 'app.abrirPasta' | 'app.novaConversa' | 'app.lateral' | 'app.configuracoes'
  | 'arquivo.proximaMudanca' | 'arquivo.mudancaAnterior';

export interface Acao {
  readonly id: IdAcao;
  readonly grupo: string;
  readonly rotulo: string;
  readonly padrao: Combinacao;
  /** Nunca fica sem tecla. */
  readonly obrigatoria?: true;
  /** Só age com o foco no terminal: fora dele, a tecla continua como antes. */
  readonly soNoTerminal?: true;
  /** Com a tecla segurada, age de novo a cada repetição. */
  readonly repete?: true;
}

export const ACOES: readonly Acao[] = [
  { id: 'terminal.novo', grupo: 'Terminais', rotulo: 'Novo terminal', padrao: 'Ctrl+Shift+N' },
  { id: 'terminal.novoMesmaCli', grupo: 'Terminais', rotulo: 'Novo terminal da mesma CLI', padrao: 'Ctrl+Shift+T' },
  { id: 'terminal.fechar', grupo: 'Terminais', rotulo: 'Fechar o terminal à vista', padrao: 'Ctrl+Shift+W' },
  { id: 'terminal.renomear', grupo: 'Terminais', rotulo: 'Renomear o terminal à vista', padrao: 'F2' },
  { id: 'aba.proxima', grupo: 'Abas', rotulo: 'Próxima aba', padrao: 'Ctrl+Tab', repete: true },
  { id: 'aba.anterior', grupo: 'Abas', rotulo: 'Aba anterior', padrao: 'Ctrl+Shift+Tab', repete: true },
  { id: 'projeto.outro', grupo: 'Abas', rotulo: 'Ir para o outro projeto à vista', padrao: 'Ctrl+Shift+P' },
  { id: 'terminal.sairProximo', grupo: 'Dentro do terminal', rotulo: 'Sair do terminal para o próximo', padrao: 'F6', obrigatoria: true },
  { id: 'terminal.sairAnterior', grupo: 'Dentro do terminal', rotulo: 'Sair do terminal para o anterior', padrao: 'Shift+F6', obrigatoria: true },
  { id: 'terminal.copiar', grupo: 'Dentro do terminal', rotulo: 'Copiar no terminal', padrao: 'Ctrl+Shift+C', soNoTerminal: true },
  { id: 'terminal.colar', grupo: 'Dentro do terminal', rotulo: 'Colar no terminal', padrao: 'Ctrl+Shift+V', soNoTerminal: true },
  { id: 'app.abrirPasta', grupo: 'Aplicativo', rotulo: 'Abrir pasta', padrao: 'Ctrl+Shift+O' },
  { id: 'app.novaConversa', grupo: 'Aplicativo', rotulo: 'Nova conversa no Chat', padrao: 'Ctrl+Shift+L' },
  { id: 'app.lateral', grupo: 'Aplicativo', rotulo: 'Recolher ou expandir o menu lateral', padrao: 'Ctrl+Shift+B' },
  { id: 'app.configuracoes', grupo: 'Aplicativo', rotulo: 'Abrir Configurações', padrao: 'Ctrl+,' },
  // Só com o foco numa aba de arquivo que tem mudanças: no terminal e nos campos, a tecla continua como antes.
  { id: 'arquivo.proximaMudanca', grupo: 'Aba de arquivo', rotulo: 'Próxima mudança no arquivo', padrao: 'Ctrl+ArrowDown', repete: true },
  { id: 'arquivo.mudancaAnterior', grupo: 'Aba de arquivo', rotulo: 'Mudança anterior no arquivo', padrao: 'Ctrl+ArrowUp', repete: true },
];

const POR_ID = new Map(ACOES.map((a) => [a.id, a]));
export function acaoDe(id: IdAcao): Acao { return POR_ID.get(id)!; }

// ---------- teclas ----------

/** Teclas com nome: como aparecem na tela e, se for diferente, como o leitor de tela as fala. */
const NOMES = new Map<string, { texto: string; fala?: string }>([
  ['Enter', { texto: 'Enter' }], ['Tab', { texto: 'Tab' }], ['Space', { texto: 'Espaço' }], ['Escape', { texto: 'Esc' }],
  ['Backspace', { texto: 'Backspace' }], ['Delete', { texto: 'Delete' }], ['Insert', { texto: 'Insert' }],
  ['Home', { texto: 'Home' }], ['End', { texto: 'End' }], ['PageUp', { texto: 'Page Up' }], ['PageDown', { texto: 'Page Down' }],
  ['ArrowUp', { texto: 'Seta para cima' }], ['ArrowDown', { texto: 'Seta para baixo' }],
  ['ArrowLeft', { texto: 'Seta para a esquerda' }], ['ArrowRight', { texto: 'Seta para a direita' }],
  ['Pause', { texto: 'Pause' }], ['ContextMenu', { texto: 'Menu' }], ['PrintScreen', { texto: 'Print Screen' }],
  ['CapsLock', { texto: 'Caps Lock' }], ['NumLock', { texto: 'Num Lock' }], ['ScrollLock', { texto: 'Scroll Lock' }],
  ...Array.from({ length: 24 }, (_v, i): [string, { texto: string }] => [`F${i + 1}`, { texto: `F${i + 1}` }]),
  ...Array.from({ length: 10 }, (_v, i): [string, { texto: string; fala: string }] =>
    [`Num${i}`, { texto: `Num ${i}`, fala: `${i} do teclado numérico` }]),
  ['NumAdd', { texto: 'Num mais', fala: 'mais do teclado numérico' }],
  ['NumSubtract', { texto: 'Num menos', fala: 'menos do teclado numérico' }],
  ['NumMultiply', { texto: 'Num asterisco', fala: 'asterisco do teclado numérico' }],
  ['NumDivide', { texto: 'Num barra', fala: 'barra do teclado numérico' }],
  ['NumDecimal', { texto: 'Num vírgula', fala: 'vírgula do teclado numérico' }],
  ['NumComma', { texto: 'Num ponto', fala: 'ponto do teclado numérico' }], // tecla a mais do ABNT2
]);

const PONTUACAO: Readonly<Record<string, string>> = {
  ',': 'vírgula', '.': 'ponto', ';': 'ponto e vírgula', '/': 'barra', '\\': 'barra invertida', '[': 'abre colchete',
  ']': 'fecha colchete', "'": 'apóstrofo', '-': 'hífen', '=': 'igual', '+': 'mais', '`': 'crase', '~': 'til',
};

/** Símbolo com Shift → tecla sem Shift. Os pares são os mesmos no ABNT2 e no teclado americano. */
const SEM_SHIFT: Readonly<Record<string, string>> = {
  '<': ',', '>': '.', ':': ';', '?': '/', '{': '[', '}': ']', '|': '\\', '"': "'", '_': '-', '+': '=',
};

interface Partes { ctrl: boolean; alt: boolean; shift: boolean; win: boolean; tecla: string }

function decompor(c: Combinacao): Partes {
  const m = /^(Ctrl\+)?(Alt\+)?(Shift\+)?(Win\+)?(.*)$/su.exec(c)!;
  return { ctrl: !!m[1], alt: !!m[2], shift: !!m[3], win: !!m[4], tecla: m[5]! };
}

function modificadores(p: Omit<Partes, 'tecla'>): string {
  return `${p.ctrl ? 'Ctrl+' : ''}${p.alt ? 'Alt+' : ''}${p.shift ? 'Shift+' : ''}${p.win ? 'Win+' : ''}`;
}

/** Caractere como está na tecla: letra maiúscula e pontuação sem o efeito do Shift. */
function caractere(c: string, shift: boolean): string {
  const base = shift ? SEM_SHIFT[c] ?? c : c;
  const maiuscula = base.toUpperCase();
  return [...maiuscula].length === 1 ? maiuscula : base; // ß viraria SS
}

/** O que a leitura usa de um KeyboardEvent. */
export interface TeclaEvento {
  key: string; code: string;
  ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean;
  isComposing?: boolean; keyCode?: number;
  getModifierState?(tecla: string): boolean;
}

export type Leitura =
  | { tipo: 'combinacao'; combinacao: Combinacao }
  /** Só modificadores até agora; `texto` mostra o que está apertado ("Ctrl+Shift+"), ou vazio. */
  | { tipo: 'modificadores'; texto: string }
  | { tipo: 'ignorada'; motivo: 'altgr' | 'acento' | 'composicao' | 'desconhecida' };

export function lerTecla(e: TeclaEvento): Leitura {
  const { key, code } = e;
  const mods = { ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, win: e.metaKey };
  const pronta = (tecla: string): Leitura => ({ tipo: 'combinacao', combinacao: modificadores(mods) + tecla });
  if (e.isComposing || e.keyCode === 229 || key === 'Process') return { tipo: 'ignorada', motivo: 'composicao' };
  // O AltGr chega como Ctrl+Alt com a marca AltGraph: é o usuário digitando / ? ° etc.
  if (key === 'AltGraph' || e.getModifierState?.('AltGraph')) return { tipo: 'ignorada', motivo: 'altgr' };
  if (key === 'Control' || key === 'Shift' || key === 'Alt' || key === 'Meta') return { tipo: 'modificadores', texto: modificadores(mods) };

  const num = /^Numpad(\d|Add|Subtract|Multiply|Divide|Decimal|Comma)$/.exec(code)?.[1];
  // Alt+número do teclado numérico digita um caractere por código, com ou sem Num Lock.
  const codigoAlt = num !== undefined && /^\d$/.test(num) && mods.alt && !mods.ctrl;
  if (num !== undefined && (key.length === 1 || codigoAlt)) return pronta(`Num${num}`);

  const digito = /^Digit(\d)$/.exec(code)?.[1];
  if (digito !== undefined && (key !== 'Dead' || mods.ctrl || mods.alt)) return pronta(digito);
  if (key === 'Dead') return { tipo: 'ignorada', motivo: 'acento' };

  if (key === ' ') return pronta('Space');
  if (NOMES.has(key)) return pronta(key);
  if ([...key].length !== 1) return { tipo: 'ignorada', motivo: 'desconhecida' };

  const letraDaPosicao = /^Key([A-Z])$/.exec(code)?.[1];
  if (mods.ctrl && mods.alt) {
    // O Windows trata Ctrl+Alt como AltGr: `key` pode ser o símbolo, e não a tecla.
    if (letraDaPosicao && !/^[a-z]$/i.test(key)) return pronta(letraDaPosicao);
    if (!/^[!-~çÇ]$/.test(key)) return { tipo: 'ignorada', motivo: 'altgr' };
  }
  if (letraDaPosicao && /^\p{L}$/u.test(key) && !/^\p{Script=Latin}$/u.test(key)) return pronta(letraDaPosicao);
  return pronta(caractere(key, mods.shift));
}

/** Valor gravado → combinação, ou null se não está na forma que o app grava ou se a tecla nunca chegaria. */
/** `id`: a ação que vai usar a tecla (a de mudança no arquivo recusa as teclas do editor). */
export function validarCombinacao(v: unknown, id?: IdAcao): Combinacao | null {
  if (typeof v !== 'string') return null;
  const { tecla, shift } = decompor(v);
  const simples = /^[^\s\p{C}]$/u.test(tecla) && caractere(tecla, shift) === tecla;
  if (!simples && !NOMES.has(tecla)) return null;
  return classificar(v, id).classe === 'recusada' ? null : v;
}

export function mesmaCombinacao(a: Combinacao | null, b: Combinacao | null): boolean {
  return a !== null && a === b;
}

// ---------- textos ----------

/** Uma parte por tecla, para a tela: ["Ctrl", "Shift", "vírgula"]. */
export function partesCombinacao(c: Combinacao): string[] {
  const p = decompor(c);
  return [...modificadores(p).split('+').slice(0, -1), NOMES.get(p.tecla)?.texto ?? PONTUACAO[p.tecla] ?? p.tecla];
}

export function textoCombinacao(c: Combinacao): string { return partesCombinacao(c).join('+'); }

/** Por extenso, para o leitor de tela: "Control mais Shift mais N". */
export function falaCombinacao(c: Combinacao): string {
  const partes = partesCombinacao(c).map((p) => (p === 'Ctrl' ? 'Control' : p === 'Win' ? 'Windows' : p));
  const fala = NOMES.get(decompor(c).tecla)?.fala;
  if (fala) partes[partes.length - 1] = fala;
  return partes.join(' mais ');
}

/** Dica do mouse com a tecla da ação ("Novo terminal (Ctrl+Shift+N)"); sem tecla, só o texto. */
export function comTecla(texto: string, c: Combinacao | null): string {
  return c === null ? texto : `${texto} (${textoCombinacao(c)})`;
}

// ---------- classes de combinação ----------

export type Classe =
  | { classe: 'livre' }
  /** Uma CLI usa a tecla: o usuário decide sabendo o que se perde. */
  | { classe: 'confirmar'; perda: string }
  /** O Windows ou o Electron não entrega a tecla, ou faz outra coisa com ela. */
  | { classe: 'recusada'; motivo: string };

const PADROES: ReadonlySet<Combinacao> = new Set(ACOES.map((a) => a.padrao));

function motivoRecusa({ ctrl, alt, shift, win, tecla }: Partes): string | null {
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

/** As ações que o editor de arquivo trata ele mesmo, antes do campo de texto (editor.ts): a tecla dele não pode ser delas. */
const DO_EDITOR: ReadonlySet<IdAcao> = new Set<IdAcao>(['arquivo.proximaMudanca', 'arquivo.mudancaAnterior']);
const CTRL_NO_EDITOR: Readonly<Record<string, string>> = {
  A: 'seleciona todo o texto', C: 'copia', V: 'cola', X: 'recorta', Y: 'refaz', Z: 'desfaz', Insert: 'copia', S: 'salva o arquivo', F: 'abre a busca',
};
/**
 * O que a tecla faz no editor de arquivo; null: ele não a usa. Ctrl+↑ e Ctrl+↓ são as teclas de mudança (os padrões); as
 * outras de edição (Ctrl+setas, Ctrl+Z…), as que digitam e andam pelo texto, Tab (recuo), Ctrl+S e Ctrl+F são dele.
 */
function usoNoEditor(p: Partes): string | null {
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
function efeitoNoApp(p: Partes): string {
  const { ctrl, alt, tecla } = p;
  if (ctrl || alt) return editaCampo(p) ? ' Nos campos do app, continua funcionando como antes.' : '';
  if (tecla === 'Tab') return ' Fora dos terminais, continua passando de um controle para outro.';
  return ehTeclaDeControle(tecla)
    ? ' Nos botões e campos do app, continua funcionando como antes. Fora deles, ela aciona o atalho.'
    : ' Nos campos do app, continua funcionando como antes. Fora dos campos, ela aciona o atalho.';
}

// Segue o que o xterm manda para a CLI: combinação que ele não traduz em nada (Ctrl+Shift+letra, Ctrl+Alt+letra…) é livre.
function perdaNaCli(c: Combinacao, p: Partes): string | null {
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

/** `id` é a ação que vai usar a tecla: o que se perde fora dos terminais depende dela, e a de mudança no arquivo não fica com
 * tecla que o editor usa. */
export function classificar(c: Combinacao, id?: IdAcao): Classe {
  const p = decompor(c);
  const motivo = motivoRecusa(p);
  if (motivo) return { classe: 'recusada', motivo };
  const doEditor = id && DO_EDITOR.has(id) ? usoNoEditor(p) : null;
  if (doEditor) return { classe: 'recusada', motivo: `No editor de arquivo, ${textoCombinacao(c)} ${doEditor}.` };
  const perda = PADROES.has(c) ? null : perdaNaCli(c, p); // os padrões foram escolhidos por não fazerem falta
  if (!perda) return { classe: 'livre' };
  return { classe: 'confirmar', perda: id && acaoDe(id).soNoTerminal ? perda : perda + efeitoNoApp(p) };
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

// ---------- mapa de atalhos ----------

export type MapaAtalhos = Readonly<Record<IdAcao, Combinacao | null>>;

/**
 * Mapa em vigor a partir do valor gravado. Nunca deixa duas ações na mesma tecla, nem "Sair do terminal" sem tecla:
 * 1. as ações obrigatórias ocupam a tecla delas (as duas voltam ao padrão se disputarem a mesma);
 * 2. depois as escolhas do usuário, na ordem da lista; a que encontra a tecla ocupada volta ao padrão;
 * 3. por fim os padrões; se a tecla do padrão foi escolhida para outra ação, esta fica sem atalho.
 */
export function mapaEfetivo(salvo: unknown): MapaAtalhos {
  const escolhas = new Map<IdAcao, Combinacao | null>();
  if (typeof salvo === 'object' && salvo !== null && !Array.isArray(salvo)) {
    for (const a of ACOES) {
      if (!Object.hasOwn(salvo, a.id)) continue;
      const v = (salvo as Record<string, unknown>)[a.id];
      if (v === null) { if (!a.obrigatoria) escolhas.set(a.id, null); continue; }
      const c = validarCombinacao(v, a.id);
      if (c) escolhas.set(a.id, c);
    }
  }
  const mapa: Partial<Record<IdAcao, Combinacao | null>> = {};
  const ocupadas = new Set<Combinacao>();
  const ocupar = (id: IdAcao, c: Combinacao): void => { mapa[id] = c; ocupadas.add(c); };

  const obrigatorias = ACOES.filter((a) => a.obrigatoria);
  const querem = obrigatorias.map((a) => escolhas.get(a.id) ?? a.padrao);
  const disputam = new Set(querem).size < querem.length;
  obrigatorias.forEach((a, i) => ocupar(a.id, disputam ? a.padrao : querem[i]!));

  const outras = ACOES.filter((a) => !a.obrigatoria);
  for (const a of outras) {
    const c = escolhas.get(a.id);
    if (c === null) mapa[a.id] = null;
    else if (c !== undefined && !ocupadas.has(c)) ocupar(a.id, c);
  }
  for (const a of outras) {
    if (a.id in mapa) continue;
    if (ocupadas.has(a.padrao)) mapa[a.id] = null; else ocupar(a.id, a.padrao);
  }
  return mapa as MapaAtalhos;
}

export const MAPA_PADRAO: MapaAtalhos = mapaEfetivo({});

/** Só o que difere do padrão. */
export function diferencas(mapa: MapaAtalhos): Partial<Record<IdAcao, Combinacao | null>> {
  return Object.fromEntries(ACOES.filter((a) => mapa[a.id] !== a.padrao).map((a) => [a.id, mapa[a.id]]));
}

/** O que é gravado: as diferenças e, sem mexer, o que `salvo` tem de ações que só uma versão mais nova conhece. */
export function valorParaGravar(mapa: MapaAtalhos, salvo: unknown): Record<string, unknown> {
  const antes = typeof salvo === 'object' && salvo !== null && !Array.isArray(salvo) ? Object.entries(salvo) : [];
  return { ...Object.fromEntries(antes.filter(([id]) => !POR_ID.has(id as IdAcao))), ...diferencas(mapa) };
}

export function donaDaCombinacao(mapa: MapaAtalhos, c: Combinacao): IdAcao | null {
  return ACOES.find((a) => mesmaCombinacao(mapa[a.id], c))?.id ?? null;
}

export type Proposta =
  | { tipo: 'igual' }
  | { tipo: 'recusada'; motivo: string }
  | { tipo: 'livre'; mapa: MapaAtalhos }
  | { tipo: 'confirmar'; perda: string; mapa: MapaAtalhos }
  /** A tecla é de `outra`, que com a troca fica com `outraFica` (null: sem atalho). */
  | { tipo: 'conflito'; outra: IdAcao; outraFica: Combinacao | null; mapa: MapaAtalhos }
  /** A tecla é de `outra`, que não pode ficar sem, e não há tecla para dar em troca. */
  | { tipo: 'bloqueada'; outra: IdAcao };

/** O que acontece se a ação passar a usar a combinação. Restaurar o padrão é propor o padrão. */
export function propor(mapa: MapaAtalhos, id: IdAcao, c: Combinacao): Proposta {
  const atual = mapa[id];
  if (mesmaCombinacao(atual, c)) return { tipo: 'igual' };
  const classe = classificar(c, id);
  if (classe.classe === 'recusada') return { tipo: 'recusada', motivo: classe.motivo };
  const novo = { ...mapa, [id]: c };
  const outra = donaDaCombinacao(mapa, c);
  if (outra) {
    // Em troca, a outra ação recebe a tecla desta; se esta não tinha (ou a outra não pode ficar com ela: a de mudança no
    // arquivo e uma tecla do editor), volta ao padrão dela, se estiver livre.
    const padrao = acaoDe(outra).padrao;
    const daTroca = atual !== null && classificar(atual, outra).classe !== 'recusada' ? atual : null;
    const outraFica = daTroca ?? (donaDaCombinacao(novo, padrao) ? null : padrao);
    if (outraFica === null && acaoDe(outra).obrigatoria) return { tipo: 'bloqueada', outra };
    return { tipo: 'conflito', outra, outraFica, mapa: { ...novo, [outra]: outraFica } };
  }
  return classe.classe === 'confirmar' ? { tipo: 'confirmar', perda: classe.perda, mapa: novo } : { tipo: 'livre', mapa: novo };
}

export const MOTIVO_OBRIGATORIA = 'Sempre tem uma tecla: é a saída do terminal pelo teclado.';

export function remover(mapa: MapaAtalhos, id: IdAcao): { ok: true; mapa: MapaAtalhos } | { ok: false; motivo: string } {
  return acaoDe(id).obrigatoria ? { ok: false, motivo: MOTIVO_OBRIGATORIA } : { ok: true, mapa: { ...mapa, [id]: null } };
}

// ---------- busca ----------

const normalizar = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Ações cujo nome contém a busca, ou cujo atalho atual tem todas as teclas digitadas ("ctrl n", "shift+f6", "vírgula"). */
/** A busca de Configurações › Atalhos: pelo nome da ação, ou pelas teclas de alguma das combinações dela. */
function achada(busca: string, rotulo: string, combinacoes: readonly (Combinacao | null)[]): boolean {
  const termo = normalizar(busca);
  if (termo === '' || normalizar(rotulo).includes(termo)) return true;
  const digitadas = termo.split(/[\s+]+/).filter(Boolean);
  return digitadas.length > 0 && combinacoes.some((c) => {
    const nomes = c === null ? 'sem atalho' : `${partesCombinacao(c).join(' ')} ${falaCombinacao(c)} ${decompor(c).tecla}`;
    const teclas = normalizar(nomes).split(/\s+/);
    // Uma letra só vale como a tecla inteira: "n" é a tecla N, e não toda tecla que começa com n.
    return digitadas.every((d) => teclas.some((t) => (d.length === 1 ? t === d : t.startsWith(d))));
  });
}

export function filtrarAcoes(mapa: MapaAtalhos, busca: string): Acao[] {
  return ACOES.filter((a) => achada(busca, a.rotulo, [mapa[a.id]]));
}

/** Uma tecla do editor de arquivo: fixa, como no VS Code, e por isso só mostrada em Configurações › Atalhos. */
export interface TeclaFixa {
  readonly rotulo: string;
  readonly teclas: readonly Combinacao[];
}

/** As teclas do editor de arquivo (arquivos/editor.ts e historico.ts). Lá dentro, nenhum atalho do app as toma (cedeParaInterface). */
export const TECLAS_DO_EDITOR: readonly TeclaFixa[] = [
  { rotulo: 'Salvar o arquivo', teclas: ['Ctrl+S'] },
  { rotulo: 'Desfazer', teclas: ['Ctrl+Z'] },
  { rotulo: 'Refazer', teclas: ['Ctrl+Y', 'Ctrl+Shift+Z'] },
  { rotulo: 'Procurar no arquivo', teclas: ['Ctrl+F'] },
];

export function filtrarFixas(busca: string): TeclaFixa[] {
  return TECLAS_DO_EDITOR.filter((t) => achada(busca, t.rotulo, t.teclas));
}
