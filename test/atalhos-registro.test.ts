import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { atalhos, criarRegistro } from '../src/renderer/atalhos-registro.ts';
import { mapaEfetivo, type LocalDoFoco } from '../src/shared/atalhos.ts';

class Tecla extends Event {
  readonly key: string;
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly metaKey = false;
  readonly repeat: boolean;
  readonly isComposing = false;
  readonly keyCode = 0;
  parou = false;
  constructor(tipo: string, key: string, code: string, mods: string, repeat: boolean) {
    super(tipo, { bubbles: true, cancelable: true });
    this.key = key;
    this.code = code;
    this.ctrlKey = mods.includes('c');
    this.shiftKey = mods.includes('s');
    this.altKey = mods.includes('a');
    this.repeat = repeat;
  }
  getModifierState(): boolean { return false; }
  override stopPropagation(): void { this.parou = true; super.stopPropagation(); }
}

interface Opcoes { local?: LocalDoFoco; instalar?: boolean; bloqueado?: () => boolean }

// Janela (fase de captura) e, se o evento não parou nela, o terminal, que pergunta ao filtro como o xterm faz.
function montar({ local = 'terminal', instalar = true, bloqueado }: Opcoes = {}) {
  const janela = new EventTarget();
  const reg = criarRegistro({ localDoFoco: () => local, ...(bloqueado ? { bloqueado } : {}) });
  if (instalar) reg.instalar(janela);
  const chegou: string[] = []; // o que o terminal recebeu
  const evento = (tipo: string, key: string, code: string, mods = '', repeat = false): Tecla => {
    const e = new Tecla(tipo, key, code, mods, repeat);
    janela.dispatchEvent(e);
    if (!e.parou && reg.filtroXterm(e as unknown as KeyboardEvent)) chegou.push(`${tipo}:${key}`);
    return e;
  };
  return { reg, janela, chegou, evento };
}

function capturarErros(t: TestContext): unknown[] {
  const g = globalThis as unknown as Record<string, unknown>; // reportError só existe no navegador
  const antes = g.reportError;
  const erros: unknown[] = [];
  g.reportError = (e: unknown) => { erros.push(e); };
  t.after(() => { g.reportError = antes; });
  return erros;
}

for (const instalar of [true, false]) {
  const via = instalar ? 'ouvinte da janela' : 'só o filtro do xterm';
  test(`${via}: roda uma vez por tecla apertada e nada dela chega ao terminal`, () => {
    const { reg, chegou, evento } = montar({ instalar });
    let vezes = 0;
    reg.registrar('terminal.novo', () => { vezes++; });
    const e = evento('keydown', 'N', 'KeyN', 'cs');
    assert.equal(e.defaultPrevented, true);
    evento('keypress', 'N', 'KeyN', 'cs');
    evento('keydown', 'N', 'KeyN', 'cs', true);
    evento('keydown', 'N', 'KeyN', 'cs', true);
    evento('keydown', 'N', 'KeyN', 's', true); // soltou o Ctrl antes da letra: a repetição não vira um N digitado
    evento('keypress', 'N', 'KeyN', 's');
    evento('keyup', 'n', 'KeyN');
    assert.equal(vezes, 1);
    assert.deepEqual(chegou, []);
    evento('keydown', 'N', 'KeyN', 'cs');
    assert.equal(vezes, 2);
  });
}

test('a tecla do app para na janela, do apertar ao soltar; a que não é do app segue sem ser tocada', () => {
  const { reg, evento } = montar();
  reg.registrar('terminal.novo', () => {});
  for (const [tipo, repeat] of [['keydown', false], ['keypress', false], ['keydown', true], ['keyup', false]] as const) {
    const e = evento(tipo, 'N', 'KeyN', 'cs', repeat);
    assert.deepEqual([e.parou, e.defaultPrevented], [true, true], `${tipo} ${repeat}`);
  }
  for (const tipo of ['keydown', 'keypress', 'keyup']) {
    const e = evento(tipo, 'a', 'KeyA');
    assert.deepEqual([e.parou, e.defaultPrevented], [false, false], tipo);
  }
  const usada = new Tecla('keydown', 'Enter', 'Enter', '', false);
  reg.prender(usada as unknown as KeyboardEvent);
  assert.deepEqual([usada.parou, usada.defaultPrevented], [true, true]);
});

test('o mesmo evento visto pela janela e pelo filtro roda a ação uma vez só', () => {
  const { reg } = montar({ instalar: false });
  let vezes = 0;
  reg.registrar('terminal.novo', () => { vezes++; });
  const e = new Tecla('keydown', 'N', 'KeyN', 'cs', false) as unknown as KeyboardEvent;
  assert.equal(reg.filtroXterm(e), false);
  assert.equal(reg.filtroXterm(e), false);
  assert.equal(vezes, 1);
});

test('sem quem trate a ação, a tecla passa intacta', () => {
  const { reg, chegou, evento } = montar();
  const tirar = reg.registrar('terminal.novo', () => {});
  tirar();
  const e = evento('keydown', 'N', 'KeyN', 'cs');
  evento('keyup', 'N', 'KeyN', 'cs');
  evento('keydown', 'c', 'KeyC', 'c');
  assert.equal(e.defaultPrevented, false);
  assert.deepEqual(chegou, ['keydown:N', 'keyup:N', 'keydown:c']);
});

test('duas telas na mesma ação: vale a última; ao sair, a anterior volta, e sair duas vezes não tira a outra', () => {
  const { reg, evento } = montar();
  const rodou: string[] = [];
  reg.registrar('terminal.novo', () => { rodou.push('a'); });
  const tirarB = reg.registrar('terminal.novo', () => { rodou.push('b'); });
  evento('keydown', 'N', 'KeyN', 'cs');
  tirarB();
  tirarB();
  evento('keydown', 'N', 'KeyN', 'cs');
  assert.deepEqual(rodou, ['b', 'a']);
});

test('condição: quando não se aplica, a tecla passa (ou vai para quem registrou antes)', () => {
  const { reg, chegou, evento } = montar();
  let pode = false;
  const rodou: string[] = [];
  reg.registrar('terminal.copiar', () => { rodou.push('copiar'); }, () => pode);
  evento('keydown', 'C', 'KeyC', 'cs');
  assert.deepEqual(chegou, ['keydown:C']);
  pode = true;
  evento('keydown', 'C', 'KeyC', 'cs');
  assert.deepEqual(rodou, ['copiar']);
});

test('atalho trocado vale na hora, e a tecla antiga volta para o terminal', () => {
  const { reg, chegou, evento } = montar();
  let vezes = 0;
  let avisos = 0;
  reg.registrar('terminal.novo', () => { vezes++; });
  const parar = reg.aoMudar(() => { avisos++; });
  reg.definir(mapaEfetivo({ 'terminal.novo': 'Ctrl+,', 'app.configuracoes': null }));
  evento('keydown', ',', 'Comma', 'c');
  evento('keydown', 'N', 'KeyN', 'cs');
  assert.equal(vezes, 1);
  assert.deepEqual(chegou, ['keydown:N']);
  assert.equal(reg.mapa()['terminal.novo'], 'Ctrl+,');
  parar();
  reg.definir(mapaEfetivo({}));
  assert.equal(avisos, 1);
});

test('quem ouve a troca do mapa e falha não impede os outros, e o erro não some', (t) => {
  const { reg } = montar();
  const erros = capturarErros(t);
  const falha = new Error('falhou');
  const ouviram: string[] = [];
  reg.aoMudar(() => { ouviram.push('a'); });
  reg.aoMudar(() => { throw falha; });
  reg.aoMudar(() => { ouviram.push('c'); });
  reg.definir(mapaEfetivo({ 'terminal.novo': 'F9' }));
  assert.deepEqual([ouviram, erros, reg.mapa()['terminal.novo']], [['a', 'c'], [falha], 'F9']);
});

test('suspenso: nada vira atalho até todos os que suspenderam liberarem', () => {
  const { reg, chegou, evento } = montar();
  let vezes = 0;
  reg.registrar('terminal.novo', () => { vezes++; });
  const a = reg.suspender();
  const b = reg.suspender();
  a();
  a(); // liberar duas vezes não conta pelo outro
  const e = evento('keydown', 'N', 'KeyN', 'cs');
  assert.equal(e.defaultPrevented, false);
  assert.deepEqual([vezes, chegou], [0, ['keydown:N']]);
  b();
  evento('keydown', 'N', 'KeyN', 'cs');
  assert.equal(vezes, 1);
});

test('com um modal aberto nada vira atalho; a repetição da tecla que abriu o modal não cai nos botões dele', () => {
  let modal = false;
  const { reg, chegou, evento } = montar({ local: 'controle', bloqueado: () => modal });
  let vezes = 0;
  reg.registrar('terminal.novo', () => { vezes++; modal = true; });
  reg.definir(mapaEfetivo({ 'terminal.novo': 'Ctrl+Shift+Enter' }));
  evento('keydown', 'Enter', 'Enter', 'cs');
  const repetida = evento('keydown', 'Enter', 'Enter', 'cs', true);
  assert.equal(repetida.defaultPrevented, true);
  evento('keyup', 'Enter', 'Enter', 'cs');
  assert.deepEqual([vezes, chegou], [1, []]);
  evento('keydown', 'Enter', 'Enter', 'cs'); // outra vez: agora é do modal
  assert.deepEqual([vezes, chegou], [1, ['keydown:Enter']]);
});

test('tecla que já vinha apertada (repetição) não dispara a ação', () => {
  const { reg, chegou, evento } = montar();
  let vezes = 0;
  const liberar = reg.suspender(); // a tela escutava a nova combinação
  reg.registrar('terminal.novo', () => { vezes++; });
  evento('keydown', 'N', 'KeyN', 'cs');
  liberar();
  chegou.length = 0;
  evento('keydown', 'N', 'KeyN', 'cs', true);
  assert.deepEqual([vezes, chegou], [0, []]);
});

test('prender: quem usou a tecla por conta própria fica com a repetição e o soltar dela, e a próxima volta ao normal', () => {
  const { reg, chegou, evento } = montar({ local: 'controle' });
  const liberar = reg.suspender();
  const usado = evento('keydown', 'Enter', 'Enter'); // a tela escutava e ficou com o Enter
  reg.prender(usado as unknown as KeyboardEvent);
  liberar();
  assert.equal(usado.defaultPrevented, true);
  chegou.length = 0;
  evento('keypress', 'Enter', 'Enter');
  evento('keydown', 'Enter', 'Enter', '', true); // não pode clicar no botão que acabou de receber o foco
  evento('keyup', 'Enter', 'Enter');
  assert.deepEqual(chegou, []);
  evento('keydown', 'Enter', 'Enter');
  assert.deepEqual(chegou, ['keydown:Enter']);
});

test('a janela perdeu o foco com a tecla apertada: a próxima vez que ela for digitada não some', () => {
  const { reg, janela, chegou, evento } = montar();
  reg.registrar('terminal.novo', () => {});
  evento('keydown', 'N', 'KeyN', 'cs');
  janela.dispatchEvent(new Event('blur')); // o keyup vai para outra janela
  evento('keypress', 'n', 'KeyN');
  assert.deepEqual(chegou, ['keypress:n']);
});

test('tecla simples como atalho: dentro do terminal vale; num campo de texto continua digitando', () => {
  for (const [local, rodou] of [['terminal', 1], ['texto', 0], ['controle', 1]] as const) {
    const { reg, evento } = montar({ local });
    let vezes = 0;
    reg.registrar('terminal.novo', () => { vezes++; });
    reg.definir(mapaEfetivo({ 'terminal.novo': 'N' }));
    const e = evento('keydown', 'n', 'KeyN');
    assert.deepEqual([vezes, e.defaultPrevented], [rodou, rodou === 1], local);
  }
});

test('ação ou condição que falha não trava o teclado nem tira a tecla do terminal, e o erro não some', (t) => {
  const erros = capturarErros(t);
  const { reg, chegou, evento } = montar();
  reg.registrar('terminal.novo', () => { throw new Error('ação'); });
  reg.registrar('terminal.copiar', () => {}, () => { throw new Error('condição'); });
  evento('keydown', 'N', 'KeyN', 'cs');
  evento('keyup', 'N', 'KeyN', 'cs');
  evento('keydown', 'C', 'KeyC', 'cs'); // não se sabe se a ação se aplica: a tecla segue
  evento('keydown', 'a', 'KeyA');
  assert.deepEqual([chegou, erros.map((e) => (e as Error).message)], [['keydown:C', 'keydown:a'], ['ação', 'condição']]);
});

test('tecla segurada: trocar de aba repete; as outras ações rodam uma vez', () => {
  const { reg, chegou, evento } = montar();
  const rodou: string[] = [];
  for (const id of ['aba.proxima', 'aba.anterior', 'terminal.novo', 'terminal.fechar', 'terminal.renomear'] as const) reg.registrar(id, () => { rodou.push(id); });
  const segurar = (key: string, code: string, mods: string): void => {
    for (const repeat of [false, true, true]) evento('keydown', key, code, mods, repeat);
    evento('keyup', key, code, mods);
  };
  const repeticoes: boolean[] = [];
  reg.registrar('arquivo.proximaMudanca', (e) => { repeticoes.push(e.repeat); });
  segurar('Tab', 'Tab', 'c');
  segurar('N', 'KeyN', 'cs');
  segurar('W', 'KeyW', 'cs');
  segurar('F2', 'F2', '');
  segurar('ArrowDown', 'ArrowDown', 'c');
  assert.deepEqual(rodou, ['aba.proxima', 'aba.proxima', 'aba.proxima', 'terminal.novo', 'terminal.fechar', 'terminal.renomear']);
  assert.deepEqual(repeticoes, [false, true, true], 'a ação recebe a tecla: o primeiro aperto e as repetições se distinguem');
  // Com o Shift apertado no meio, a tecla passa a ser a de outra ação: só uma tecla apertada de novo a aciona.
  evento('keydown', 'Tab', 'Tab', 'c');
  evento('keydown', 'Tab', 'Tab', 'cs', true);
  evento('keydown', 'Tab', 'Tab', '', true); // soltou o Ctrl: não vira um Tab no terminal
  assert.deepEqual([rodou.slice(6), chegou], [['aba.proxima'], []]);
});

// O despachante do app, com o mínimo de página que ele consulta: onde está o foco e se há modal aberto.
class Elemento extends EventTarget {
  readonly tag: string;
  readonly atributos: string[];
  readonly noXterm: boolean;
  readonly noEditor: boolean;
  readonly isContentEditable: boolean;
  constructor(tag: string, { atributos = [], noXterm = false, noEditor = false, editavel = false }: { atributos?: string[]; noXterm?: boolean; noEditor?: boolean; editavel?: boolean } = {}) {
    super();
    this.tag = tag;
    this.atributos = atributos;
    this.noXterm = noXterm;
    this.noEditor = noEditor;
    this.isContentEditable = editavel;
  }
  closest(seletor: string): Elemento | null { return (seletor === '.xterm' && this.noXterm) || (seletor === '.ed' && this.noEditor) ? this : null; }
  matches(seletor: string): boolean {
    return seletor.split(',').some((parte) => {
      const [, tag, atributo] = /^([a-z]*)(?:\[([^\]]+)\])?/.exec(parte.trim())!;
      return (!tag || tag === this.tag) && (!atributo || this.atributos.includes(atributo));
    });
  }
}

function naPagina(t: TestContext, corpo: (pagina: { modal: { hidden: boolean }; aciona: (alvo: EventTarget, key: string, code: string, mods?: string) => boolean }) => void): void {
  const modal = { hidden: true };
  const g = globalThis as unknown as Record<string, unknown>;
  const antes = { HTMLElement: g.HTMLElement, document: g.document };
  g.HTMLElement = Elemento;
  g.document = { getElementById: (id: string) => (id === 'modal-fundo' ? modal : null) };
  let vezes = 0;
  const tirar = atalhos.registrar('terminal.novo', () => { vezes++; });
  t.after(() => { tirar(); atalhos.definir(mapaEfetivo({})); Object.assign(g, antes); });
  corpo({
    modal,
    aciona(alvo, key, code, mods = '') {
      const antesDaTecla = vezes;
      for (const tipo of ['keydown', 'keyup']) {
        alvo.addEventListener(tipo, (e) => { atalhos.filtroXterm(e as KeyboardEvent); }, { once: true });
        alvo.dispatchEvent(new Tecla(tipo, key, code, mods, false));
      }
      return vezes > antesDaTecla;
    },
  });
}

test('no app: o campo escondido do xterm é terminal, e não campo de texto', (t) => {
  naPagina(t, ({ aciona }) => {
    const lugares = {
      xterm: new Elemento('textarea', { noXterm: true }),
      textarea: new Elemento('textarea'),
      campo: new Elemento('input'),
      lista: new Elemento('select'),
      editavel: new Elemento('div', { editavel: true }),
      botao: new Elemento('button'),
      caixa: new Elemento('input', { atributos: ['type="checkbox"'] }), // nela não se digita
      aba: new Elemento('div', { atributos: ['tabindex'] }),
      fundo: new Elemento('div'),
      janela: new EventTarget(), // não é elemento
    };
    const onde = (key: string, code: string): string[] => Object.entries(lugares).filter(([, alvo]) => aciona(alvo, key, code)).map(([nome]) => nome);
    atalhos.definir(mapaEfetivo({ 'terminal.novo': 'N' }));
    assert.deepEqual(onde('n', 'KeyN'), ['xterm', 'botao', 'caixa', 'aba', 'fundo', 'janela']);
    atalhos.definir(mapaEfetivo({ 'terminal.novo': 'Enter' }));
    assert.deepEqual(onde('Enter', 'Enter'), ['xterm', 'fundo', 'janela']);
    atalhos.definir(mapaEfetivo({ 'terminal.novo': 'Tab' }));
    assert.deepEqual(onde('Tab', 'Tab'), ['xterm']);
    atalhos.definir(mapaEfetivo({ 'terminal.novo': 'F9' }));
    assert.deepEqual(onde('F9', 'F9'), Object.keys(lugares));
  });
});

test('no app: no editor de arquivo (o texto e a busca), Ctrl+S e Ctrl+F são dele, mesmo que um atalho as use; fora dele, o atalho vale', (t) => {
  naPagina(t, ({ aciona }) => {
    const lugares = {
      editor: new Elemento('textarea', { noEditor: true }),
      busca: new Elemento('input', { noEditor: true }),
      textarea: new Elemento('textarea'),
      botao: new Elemento('button'),
    };
    const onde = (key: string, code: string): string[] => Object.entries(lugares).filter(([, alvo]) => aciona(alvo, key, code, 'c')).map(([nome]) => nome);
    atalhos.definir(mapaEfetivo({ 'terminal.novo': 'Ctrl+S' }));
    assert.deepEqual(onde('s', 'KeyS'), ['textarea', 'botao']);
    atalhos.definir(mapaEfetivo({ 'terminal.novo': 'Ctrl+F' }));
    assert.deepEqual(onde('f', 'KeyF'), ['textarea', 'botao']);
    atalhos.definir(mapaEfetivo({ 'terminal.novo': 'Ctrl+Y' }));
    assert.deepEqual(onde('y', 'KeyY'), ['botao']);
  });
});

test('no app: com o modal aberto nenhum atalho age, nem no terminal; fechado, voltam', (t) => {
  naPagina(t, ({ modal, aciona }) => {
    const alvos = [new Elemento('textarea', { noXterm: true }), new Elemento('button')];
    for (const [hidden, age] of [[true, true], [false, false], [true, true]] as const) {
      modal.hidden = hidden;
      for (const alvo of alvos) assert.equal(aciona(alvo, 'N', 'KeyN', 'cs'), age, `${alvo.tag}, modal ${hidden ? 'fechado' : 'aberto'}`);
    }
  });
});
