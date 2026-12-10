import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarRegistro } from '../src/renderer/atalhos-registro.ts';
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
  reg.registrar('painel.maximizar', () => { vezes++; modal = true; });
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

test('ação que falha não trava o teclado', () => {
  const { reg } = montar({ instalar: false });
  reg.registrar('terminal.novo', () => { throw new Error('falhou'); });
  const baixo = new Tecla('keydown', 'N', 'KeyN', 'cs', false) as unknown as KeyboardEvent;
  assert.throws(() => reg.filtroXterm(baixo), /falhou/);
  assert.equal(baixo.defaultPrevented, true);
  assert.equal(reg.filtroXterm(new Tecla('keyup', 'N', 'KeyN', 'cs', false) as unknown as KeyboardEvent), false);
  assert.equal(reg.filtroXterm(new Tecla('keydown', 'a', 'KeyA', '', false) as unknown as KeyboardEvent), true);
});
