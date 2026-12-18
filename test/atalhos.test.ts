import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACOES, MAPA_PADRAO, TECLAS_DO_EDITOR, acaoDe, cedeParaInterface, classificar, comTecla, diferencas, donaDaCombinacao, falaCombinacao,
  filtrarAcoes, filtrarFixas, lerTecla, mapaEfetivo, mesmaCombinacao, partesCombinacao, propor, remover, textoCombinacao, validarCombinacao,
  valorParaGravar,
  type IdAcao, type MapaAtalhos, type TeclaEvento,
} from '../src/shared/atalhos.ts';
import { decompor } from '../src/shared/teclas.ts';
import { motivoRecusa, perdaNaCli, usoNoEditor } from '../src/shared/teclas-uso.ts';

// Evento como o Chromium entrega no Windows. mods: c = Ctrl, s = Shift, a = Alt, w = Windows, g = AltGr.
function ev(key: string, code: string, mods = '', extra: Partial<TeclaEvento> = {}): TeclaEvento {
  return {
    key, code, ctrlKey: mods.includes('c'), shiftKey: mods.includes('s'), altKey: mods.includes('a'), metaKey: mods.includes('w'),
    isComposing: false, keyCode: 0, getModifierState: (m: string) => m === 'AltGraph' && mods.includes('g'), ...extra,
  };
}
const ler = (key: string, code: string, mods = '', extra: Partial<TeclaEvento> = {}): string => {
  const l = lerTecla(ev(key, code, mods, extra));
  return l.tipo === 'combinacao' ? l.combinacao : l.tipo === 'modificadores' ? `mods:${l.texto}` : `ignorada:${l.motivo}`;
};

test('padrões: a tabela do desenho, uma tecla por ação e nenhum padrão que peça confirmação', () => {
  const tabela = Object.fromEntries(ACOES.map((a) => [a.rotulo, textoCombinacao(a.padrao)]));
  assert.deepEqual(tabela, {
    'Novo terminal': 'Ctrl+Shift+N',
    'Novo terminal da mesma CLI': 'Ctrl+Shift+T',
    'Fechar o terminal à vista': 'Ctrl+Shift+W',
    'Renomear o terminal à vista': 'F2',
    'Expandir ou restaurar o terminal (tela dividida)': 'Ctrl+Shift+Enter',
    'Recolher terminal': 'Ctrl+Shift+M',
    'Próxima aba': 'Ctrl+Tab',
    'Aba anterior': 'Ctrl+Shift+Tab',
    'Ir para o outro projeto à vista': 'Ctrl+Shift+P',
    'Sair do terminal para o próximo': 'F6',
    'Sair do terminal para o anterior': 'Shift+F6',
    'Copiar no terminal': 'Ctrl+Shift+C',
    'Colar no terminal': 'Ctrl+Shift+V',
    'Abrir pasta': 'Ctrl+Shift+O',
    'Nova conversa no Chat': 'Ctrl+Shift+L',
    'Recolher ou expandir o menu lateral': 'Ctrl+Shift+B',
    'Abrir Configurações': 'Ctrl+vírgula',
    'Próxima mudança no arquivo': 'Ctrl+Seta para baixo',
    'Mudança anterior no arquivo': 'Ctrl+Seta para cima',
  });
  assert.deepEqual([...new Set(ACOES.map((a) => a.grupo))], ['Terminais', 'Abas', 'Dentro do terminal', 'Aplicativo', 'Aba de arquivo']);
  // segurada, só trocar de aba e andar pelas mudanças repetem
  assert.deepEqual(ACOES.filter((a) => a.repete).map((a) => a.id), ['aba.proxima', 'aba.anterior', 'arquivo.proximaMudanca', 'arquivo.mudancaAnterior']);
  assert.equal(new Set(ACOES.map((a) => a.padrao)).size, ACOES.length);
  assert.equal(new Set(ACOES.map((a) => a.id)).size, ACOES.length);
  for (const a of ACOES) {
    assert.equal(validarCombinacao(a.padrao), a.padrao, a.id);
    assert.equal(classificar(a.padrao).classe, 'livre', a.id);
  }
});

test('Recolher terminal (Ctrl+Shift+M): de nenhuma outra ação nem do editor, e nada se perde no Windows, nas CLIs nem nos campos', () => {
  const c = acaoDe('terminal.recolher').padrao;
  assert.equal(c, 'Ctrl+Shift+M');
  assert.deepEqual(ACOES.filter((a) => a.id !== 'terminal.recolher' && mesmaCombinacao(a.padrao, c)).map((a) => a.id), []);
  assert.equal(TECLAS_DO_EDITOR.some((t) => t.teclas.some((x) => mesmaCombinacao(x, c))), false);
  const p = decompor(c);
  // Os padrões nunca pedem confirmação (classificar não olha a CLI para eles): aqui, o que cada lugar faz com a tecla.
  assert.deepEqual([motivoRecusa(p), perdaNaCli(c, p), usoNoEditor(p)], [null, null, null]);
  assert.equal(cedeParaInterface(c, 'texto'), false, 'num campo de texto, Ctrl+Shift+M não edita nada');
  assert.equal(acaoDe('terminal.recolher').grupo, 'Terminais');
});

// ---------- leitura do teclado ----------

test('letras: valem com Shift, com Caps Lock e com os dois juntos', () => {
  assert.equal(ler('N', 'KeyN', 'cs'), 'Ctrl+Shift+N');
  assert.equal(ler('n', 'KeyN', 'cs'), 'Ctrl+Shift+N'); // Caps Lock ligado: Shift devolve a minúscula
  assert.equal(ler('n', 'KeyN', 'c'), 'Ctrl+N');
  assert.equal(ler('N', 'KeyN', 'c'), 'Ctrl+N'); // Caps Lock ligado
  assert.equal(ler('ç', 'Semicolon', 'c'), 'Ctrl+Ç');
  assert.equal(ler('Ç', 'Semicolon', 'cs'), 'Ctrl+Shift+Ç');
});

test('letras: vale a impressa na tecla (AZERTY), e a posição só quando o alfabeto não é o latino', () => {
  assert.equal(ler('a', 'KeyQ', 'c'), 'Ctrl+A');
  assert.equal(ler('т', 'KeyN', 'cs'), 'Ctrl+Shift+N');
});

test('números da fileira de cima: o símbolo do Shift não muda a tecla, nem quando é um acento (Shift+6 no ABNT2)', () => {
  assert.equal(ler('1', 'Digit1', 'c'), 'Ctrl+1');
  assert.equal(ler('!', 'Digit1', 'cs'), 'Ctrl+Shift+1');
  assert.equal(ler('@', 'Digit2', 'cs'), 'Ctrl+Shift+2');
  assert.equal(ler('Dead', 'Digit6', 'cs'), 'Ctrl+Shift+6'); // ¨
  assert.equal(ler('&', 'Digit1', 'c'), 'Ctrl+1'); // AZERTY
  assert.equal(ler('Dead', 'Digit6', 's'), 'ignorada:acento'); // sem Ctrl nem Alt, é o usuário digitando ¨
});

test('pontuação do ABNT2: vale o caractere da tecla, com ou sem Shift, e não o nome da posição', () => {
  const casos: [string, string, string, string][] = [
    // sem Shift, com Shift, code, como aparece
    [',', '<', 'Comma', 'vírgula'],
    ['.', '>', 'Period', 'ponto'],
    [';', ':', 'Slash', 'ponto e vírgula'], // no ABNT2 a posição "Slash" é a do ;
    ['/', '?', 'IntlRo', 'barra'],
    ['[', '{', 'BracketRight', 'abre colchete'],
    [']', '}', 'Backslash', 'fecha colchete'],
    ['\\', '|', 'IntlBackslash', 'barra invertida'],
    ["'", '"', 'Backquote', 'apóstrofo'],
    ['-', '_', 'Minus', 'hífen'],
    ['=', '+', 'Equal', 'igual'],
  ];
  for (const [base, comShift, code, nome] of casos) {
    assert.equal(textoCombinacao(ler(base, code, 'c')), `Ctrl+${nome}`);
    assert.equal(textoCombinacao(ler(comShift, code, 'cs')), `Ctrl+Shift+${nome}`);
  }
});

test('AltGr digita caractere: nunca é Ctrl+Alt', () => {
  assert.equal(ler('/', 'KeyQ', 'g'), 'ignorada:altgr'); // Chromium já tira Ctrl e Alt
  assert.equal(ler('q', 'KeyQ', 'cag'), 'ignorada:altgr'); // tecla sem símbolo no AltGr: vêm os três
  assert.equal(ler('AltGraph', 'AltRight', 'cag'), 'ignorada:altgr');
  assert.equal(ler('n', 'KeyN', 'ca'), 'Ctrl+Alt+N'); // Ctrl e Alt de verdade
});

test('Ctrl+Alt da esquerda: se o Windows devolver o símbolo do AltGr, vale a letra da tecla', () => {
  assert.equal(ler('₢', 'KeyC', 'ca'), 'Ctrl+Alt+C');
  assert.equal(ler('¹', 'Digit1', 'ca'), 'Ctrl+Alt+1');
  assert.equal(ler('ª', 'BracketRight', 'ca'), 'ignorada:altgr'); // pontuação: não há como saber a tecla
});

test('acento (tecla morta) e composição de texto são ignorados', () => {
  assert.equal(ler('Dead', 'Quote', 'c'), 'ignorada:acento');
  assert.equal(ler('Dead', 'BracketLeft'), 'ignorada:acento');
  assert.equal(ler('a', 'KeyA', 'c', { isComposing: true }), 'ignorada:composicao');
  assert.equal(ler('a', 'KeyA', '', { keyCode: 229 }), 'ignorada:composicao');
  assert.equal(ler('Process', 'KeyA'), 'ignorada:composicao');
});

test('teclado numérico: números e sinais são teclas próprias; com função de navegação e Enter, valem como as comuns', () => {
  assert.equal(ler('1', 'Numpad1', 'c'), 'Ctrl+Num1');
  assert.notEqual(ler('1', 'Numpad1', 'c'), ler('1', 'Digit1', 'c'));
  assert.equal(ler('+', 'NumpadAdd', 'c'), 'Ctrl+NumAdd');
  assert.equal(ler(',', 'NumpadDecimal', 'c'), 'Ctrl+NumDecimal'); // no ABNT2 é vírgula: não é Ctrl+vírgula
  assert.equal(ler('.', 'NumpadComma', 'c'), 'Ctrl+NumComma'); // a tecla a mais do ABNT2
  assert.equal(ler('End', 'Numpad1', 'c'), 'Ctrl+End'); // Num Lock desligado, ou Shift (o Windows troca)
  assert.equal(ler('Delete', 'NumpadDecimal', 'c'), 'Ctrl+Delete');
  assert.equal(ler('Enter', 'NumpadEnter', 'cs'), 'Ctrl+Shift+Enter');
  assert.equal(ler('ArrowLeft', 'Numpad4', 'a'), 'Alt+Num4'); // Alt+número digita por código, com ou sem Num Lock
});

test('teclas com nome e modificadores sozinhos', () => {
  assert.equal(ler('F6', 'F6', 's'), 'Shift+F6');
  assert.equal(ler('Tab', 'Tab', 'cs'), 'Ctrl+Shift+Tab');
  assert.equal(ler(' ', 'Space', 'c'), 'Ctrl+Space');
  assert.equal(ler('Control', 'ControlLeft', 'c'), 'mods:Ctrl+');
  assert.equal(ler('Shift', 'ShiftLeft', 'cs'), 'mods:Ctrl+Shift+');
  assert.equal(ler('Shift', 'ShiftLeft'), 'mods:'); // soltou a última
  assert.equal(ler('AudioVolumeUp', 'AudioVolumeUp'), 'ignorada:desconhecida');
  assert.equal(ler('Unidentified', ''), 'ignorada:desconhecida');
});

test('sem code (teclado virtual), a tecla ainda é reconhecida', () => {
  assert.equal(ler('N', '', 'cs'), 'Ctrl+Shift+N');
  assert.equal(ler('1', '', 'c'), 'Ctrl+1');
});

// ---------- texto ----------

test('texto para a tela, em partes e para o leitor de tela', () => {
  assert.equal(textoCombinacao('Ctrl+Shift+N'), 'Ctrl+Shift+N');
  assert.equal(textoCombinacao('Ctrl+,'), 'Ctrl+vírgula');
  assert.equal(textoCombinacao('Alt+ArrowUp'), 'Alt+Seta para cima');
  assert.equal(textoCombinacao('Ctrl+Num1'), 'Ctrl+Num 1');
  assert.deepEqual(partesCombinacao('Ctrl+Shift+,'), ['Ctrl', 'Shift', 'vírgula']);
  assert.deepEqual(partesCombinacao('Ctrl++'), ['Ctrl', 'mais']);
  assert.equal(falaCombinacao('Ctrl+Shift+N'), 'Control mais Shift mais N');
  assert.equal(falaCombinacao('Ctrl+,'), 'Control mais vírgula');
  assert.equal(falaCombinacao('Num1'), '1 do teclado numérico');
});

test('dica com a tecla configurada; a ação sem tecla fica só com o texto', () => {
  assert.equal(comTecla('Novo terminal', 'Ctrl+Shift+N'), 'Novo terminal (Ctrl+Shift+N)');
  assert.equal(comTecla('Configurações', 'Ctrl+,'), 'Configurações (Ctrl+vírgula)');
  assert.equal(comTecla('Novo terminal', null), 'Novo terminal');
});

test('comparação: duas ações sem atalho não estão na mesma tecla', () => {
  assert.equal(mesmaCombinacao('F6', 'F6'), true);
  assert.equal(mesmaCombinacao('F6', 'Shift+F6'), false);
  assert.equal(mesmaCombinacao(null, null), false);
});

// ---------- valor gravado ----------

test('combinação gravada: só a forma que o app grava é aceita', () => {
  for (const c of ['Ctrl+Shift+N', 'F2', 'Ctrl+Alt+Shift+Num1', 'Ctrl+,', 'Ctrl++', 'Ctrl+Ç', 'Enter']) assert.equal(validarCombinacao(c), c);
  for (const c of [
    '', 'Ctrl+', 'Ctrl', 'Shift+Ctrl+N', 'ctrl+n', 'Ctrl+n', 'Ctrl+NN', 'Ctrl+Nada', 'F25', 'Ctrl+Shift+<', 'Ctrl+ ', 'Ctrl+\n',
    'Win+E', 'Alt+F4', 'Escape', 'toString', 'Ctrl+constructor', 1, null, undefined, {}, ['F2'], 'A'.repeat(5000),
  ]) assert.equal(validarCombinacao(c), null, JSON.stringify(c)?.slice(0, 40));
});

const PADRAO = Object.fromEntries(ACOES.map((a) => [a.id, a.padrao])) as MapaAtalhos;
const com = (troca: Partial<MapaAtalhos>): MapaAtalhos => ({ ...PADRAO, ...troca });

test('mapa efetivo: sem nada gravado, ou com algo que não é um objeto, valem os padrões', () => {
  assert.deepEqual(MAPA_PADRAO, PADRAO);
  for (const v of [undefined, null, {}, [], 'x', 3, ['F9']]) assert.deepEqual(mapaEfetivo(v), PADRAO);
});

test('mapa efetivo: valor inválido cai no padrão só daquela ação, id desconhecido é ignorado e null é "sem atalho"', () => {
  assert.deepEqual(
    mapaEfetivo({ 'terminal.novo': 'Ctrl+Alt+N', 'terminal.fechar': 'xyz', 'terminal.renomear': null, 'app.outra': 'F9', __proto__: { 'app.lateral': 'F8' } }),
    com({ 'terminal.novo': 'Ctrl+Alt+N', 'terminal.renomear': null }),
  );
});

test('só as diferenças são gravadas, e o que foi gravado volta igual', () => {
  assert.deepEqual(diferencas(PADRAO), {});
  const mapa = com({ 'terminal.novo': 'Ctrl+Alt+N', 'terminal.renomear': null });
  assert.deepEqual(diferencas(mapa), { 'terminal.novo': 'Ctrl+Alt+N', 'terminal.renomear': null });
  assert.deepEqual(mapaEfetivo(JSON.parse(JSON.stringify(diferencas(mapa)))), mapa);
});

test('gravar mantém os atalhos de ações que esta versão não conhece', () => {
  const antes = { 'app.futura': 'F9', 'app.outra': null, 'terminal.novo': 'F10', 'terminal.fechar': 'F11' };
  assert.deepEqual(valorParaGravar(com({ 'terminal.fechar': 'F12' }), antes), { 'app.futura': 'F9', 'app.outra': null, 'terminal.fechar': 'F12' });
  assert.deepEqual(valorParaGravar(PADRAO, antes), { 'app.futura': 'F9', 'app.outra': null }); // Restaurar todos
  for (const v of [null, undefined, 'x', ['F9'], 3]) assert.deepEqual(valorParaGravar(com({ 'terminal.novo': null }), v), { 'terminal.novo': null });
});

test('duas ações que trocaram de tecla entre si continuam trocadas', () => {
  const troca = { 'terminal.novo': 'Ctrl+Shift+T', 'terminal.novoMesmaCli': 'Ctrl+Shift+N' } as const;
  assert.deepEqual(mapaEfetivo(troca), com(troca));
  assert.deepEqual(diferencas(com(troca)), troca);
});

test('padrão tomado pela escolha de outra ação: vale a escolha, e a dona do padrão fica sem atalho', () => {
  assert.deepEqual(mapaEfetivo({ 'terminal.novo': 'Ctrl+Shift+T' }), com({ 'terminal.novo': 'Ctrl+Shift+T', 'terminal.novoMesmaCli': null }));
});

test('quem já tinha trocado os atalhos antes de existir "Nova conversa no Chat" continua com as mesmas escolhas', () => {
  const tecla = acaoDe('app.novaConversa').padrao;
  const antigas = ACOES.filter((a) => a.id !== 'app.novaConversa');
  assert.deepEqual(mapaEfetivo({ 'terminal.novo': 'F9', 'app.lateral': null }), com({ 'terminal.novo': 'F9', 'app.lateral': null }));
  // A combinação nova já era de outra ação: a escolha fica, também nas obrigatórias, e a ação nova começa sem atalho.
  for (const a of antigas) {
    const salvo = { [a.id]: tecla };
    const mapa = mapaEfetivo(salvo);
    assert.deepEqual(mapa, com({ ...salvo, 'app.novaConversa': null }), a.id);
    assert.deepEqual(mapaEfetivo(valorParaGravar(mapa, salvo)), mapa, a.id);
    // Dá para escolher outra tecla para ela sem mexer na antiga, e Restaurar propõe a troca em vez de tomar a tecla.
    assert.deepEqual(propor(mapa, 'app.novaConversa', 'F9'), { tipo: 'livre', mapa: { ...mapa, 'app.novaConversa': 'F9' } });
    assert.deepEqual(propor(mapa, 'app.novaConversa', tecla), { tipo: 'conflito', outra: a.id, outraFica: a.padrao, mapa: PADRAO }, a.id);
  }
  // Uma troca entre duas ações, com a combinação nova no meio.
  const troca = { 'terminal.novo': tecla, 'terminal.fechar': 'Ctrl+Shift+N' };
  assert.deepEqual(mapaEfetivo(troca), com({ ...troca, 'app.novaConversa': null }));
});

test('a mesma tecla gravada em duas ações: fica com a primeira da lista, e a outra volta ao padrão', () => {
  assert.deepEqual(mapaEfetivo({ 'app.lateral': 'F9', 'terminal.novo': 'F9' }), com({ 'terminal.novo': 'F9' }));
  // sem padrão livre para voltar, fica sem atalho
  assert.deepEqual(
    mapaEfetivo({ 'terminal.novo': 'F9', 'terminal.fechar': 'Ctrl+Shift+B', 'app.lateral': 'F9' }),
    com({ 'terminal.novo': 'F9', 'terminal.fechar': 'Ctrl+Shift+B', 'app.lateral': null }),
  );
});

test('"Sair do terminal" sempre tem tecla, mesmo com o valor gravado estragado', () => {
  assert.deepEqual(mapaEfetivo({ 'terminal.sairProximo': null, 'terminal.sairAnterior': null }), PADRAO);
  assert.deepEqual(mapaEfetivo({ 'terminal.novo': 'F6' }), PADRAO); // a outra não toma a saída: volta ao padrão dela
  assert.deepEqual(mapaEfetivo({ 'terminal.sairProximo': 'Shift+F6' }), PADRAO); // as duas saídas na mesma tecla
  assert.deepEqual(
    mapaEfetivo({ 'terminal.sairProximo': 'Shift+F6', 'terminal.sairAnterior': 'F6' }),
    com({ 'terminal.sairProximo': 'Shift+F6', 'terminal.sairAnterior': 'F6' }),
  );
});

// Gerador simples e repetível. Cada teste que sorteia confere também que os casos interessantes apareceram.
function sorteador(semente: number): (n: number) => number {
  return (n) => {
    semente = (Math.imul(semente, 1103515245) + 12345) >>> 0;
    return Math.floor((semente / 4294967296) * n);
  };
}

test('nenhum valor gravado deixa duas ações na mesma tecla nem "Sair do terminal" sem tecla', () => {
  const sorteio = sorteador(7);
  const padroes = ACOES.map((a) => a.padrao);
  const valores = [...padroes, 'F9', 'Ctrl+C', null, 'lixo', 'Alt+F4'];
  const visto = { diferentes: new Set<string>(), repetidas: 0, trocas: 0, invalidos: 0, nulos: 0, saidaSemTecla: 0 };
  for (let i = 0; i < 4000; i++) {
    const salvo: Record<string, unknown> = {};
    for (const a of ACOES) if (sorteio(2)) salvo[a.id] = valores[sorteio(valores.length)];
    const teclas = Object.values(salvo).filter((v) => v !== null && v !== 'lixo' && v !== 'Alt+F4');
    visto.diferentes.add(JSON.stringify(salvo));
    if (new Set(teclas).size < teclas.length) visto.repetidas++;
    if (ACOES.some((a) => ACOES.some((b) => a !== b && salvo[a.id] === b.padrao && salvo[b.id] === a.padrao))) visto.trocas++;
    if (Object.values(salvo).some((v) => v === 'lixo' || v === 'Alt+F4')) visto.invalidos++;
    if (Object.values(salvo).includes(null)) visto.nulos++;
    if (salvo['terminal.sairProximo'] === null || salvo['terminal.sairAnterior'] === null) visto.saidaSemTecla++;
    const mapa = mapaEfetivo(salvo);
    const usadas = Object.values(mapa).filter((c) => c !== null);
    assert.equal(new Set(usadas).size, usadas.length, JSON.stringify(salvo));
    assert.ok(mapa['terminal.sairProximo'] && mapa['terminal.sairAnterior'], JSON.stringify(salvo));
    assert.deepEqual(mapaEfetivo(diferencas(mapa)), mapa, JSON.stringify(salvo));
  }
  assert.ok(visto.diferentes.size > 3900, `${visto.diferentes.size} configurações diferentes`);
  for (const k of ['repetidas', 'trocas', 'invalidos', 'nulos', 'saidaSemTecla'] as const) assert.ok(visto[k] > 100, `${k}: ${visto[k]}`);
});

// ---------- classes ----------

test('teclas livres: não fazem falta em nenhuma CLI', () => {
  for (const c of ['Ctrl+Shift+K', 'Ctrl+Alt+N', 'F1', 'F12', 'Shift+F9', 'Ctrl+1', 'Ctrl+;', 'Ctrl+Num1', 'Ctrl+Shift+1', 'Ctrl+Ç', 'Pause']) {
    assert.equal(classificar(c).classe, 'livre', c);
  }
});

test('teclas que as CLIs usam pedem confirmação e dizem o que se perde', () => {
  const casos: [string, RegExp][] = [
    ['Ctrl+C', /interromper/], ['Ctrl+R', /buscar no histórico/], ['Enter', /enviar/], ['Alt+Enter', /quebrar a linha/],
    ['Shift+Enter', /enviar/], ['Ctrl+Enter', /enviar/], // o xterm manda o mesmo que Enter
    ['Tab', /completar/], ['Shift+Tab', /modo/], ['ArrowUp', /histórico/], ['Ctrl+ArrowLeft', /texto/], ['Backspace', /apagar/],
    ['Space', /digitar/], ['N', /digitar/], ['Shift+N', /digitar/], ['1', /digitar/], [',', /digitar/], ['Num5', /digitar/], ['Ç', /digitar/],
    ['Alt+P', /Alt\+P/], ['Ctrl+[', /Ctrl\+abre colchete/], ['Ctrl+Shift+-', /desfazer/], ['Ctrl+Shift+ArrowUp', /Seta para cima/], ['Shift+Insert', /colar/],
  ];
  for (const [c, espera] of casos) {
    const r = classificar(c);
    assert.ok(r.classe === 'confirmar', c);
    assert.match(r.perda, espera, c);
  }
  // Teclas de edição que os campos do app também usam: o aviso diz que neles nada muda.
  for (const c of ['Ctrl+V', 'Ctrl+A', 'Ctrl+Z', 'Ctrl+ArrowLeft', 'Ctrl+Backspace']) {
    const r = classificar(c);
    assert.ok(r.classe === 'confirmar');
    assert.match(r.perda, / Nos campos do app, continua funcionando como antes\.$/, c);
  }
});

test('tecla sem Ctrl nem Alt: o aviso diz onde ela continua como antes e onde aciona o atalho', () => {
  const perda = (c: string, id?: IdAcao): string => { const r = classificar(c, id); assert.ok(r.classe === 'confirmar', c); return r.perda; };
  for (const c of ['N', 'Shift+1', ',', 'Backspace']) assert.match(perda(c), /Nos campos do app,.* Fora dos campos, ela aciona o atalho\.$/, c);
  for (const c of ['Enter', 'Space', 'ArrowUp', 'Home']) assert.match(perda(c), /Nos botões e campos do app,.* Fora deles, ela aciona o atalho\.$/, c);
  for (const c of ['Tab', 'Shift+Tab']) { // fora do terminal nunca aciona: é a navegação por teclado
    assert.match(perda(c), /Fora dos terminais, continua passando de um controle para outro\.$/, c);
    assert.doesNotMatch(perda(c), /aciona/, c);
  }
  for (const c of ['Ctrl+R', 'Alt+P']) assert.doesNotMatch(perda(c), /aciona o atalho|campos/, c);
});

test('Copiar e Colar só agem no terminal: o aviso não fala dos campos do app', () => {
  for (const id of ['terminal.copiar', 'terminal.colar'] as const) {
    for (const c of ['Ctrl+C', 'Ctrl+V', 'N', 'Enter', 'Tab']) {
      const r = propor(PADRAO, id, c);
      assert.ok(r.tipo === 'confirmar', c);
      assert.match(r.perda, /termina(l|is)/, c);
      assert.doesNotMatch(r.perda, /camp|bot|aciona|controle/, `${id} ${c}`);
    }
  }
  const outra = propor(PADRAO, 'app.lateral', 'Ctrl+C');
  assert.ok(outra.tipo === 'confirmar');
  assert.match(outra.perda, /campos/);
});

test('teclas que o Windows não entrega ao app são recusadas com o motivo', () => {
  const casos: [string, RegExp][] = [
    ['Win+E', /Windows/], ['Ctrl+Win+N', /Windows/], ['Alt+Tab', /janela/], ['Alt+Shift+Tab', /janela/], ['Ctrl+Alt+Tab', /janela/],
    ['Alt+Escape', /janela/], ['Ctrl+Escape', /Iniciar/], ['Ctrl+Shift+Escape', /Gerenciador de Tarefas/], ['Ctrl+Alt+Delete', /segurança/],
    ['Alt+F4', /fechar/], ['Alt+Space', /menu da janela/], ['PrintScreen', /captura/], ['Alt+PrintScreen', /captura/], ['Alt+Num4', /código/],
    ['CapsLock', /liga e desliga/], ['Ctrl+NumLock', /liga e desliga/], ['Escape', /Esc/],
  ];
  for (const [c, espera] of casos) {
    const r = classificar(c);
    assert.ok(r.classe === 'recusada', c);
    assert.match(r.motivo, espera, c);
  }
  // Parecidas, mas que chegam ao app.
  for (const c of ['Ctrl+F4', 'Ctrl+Alt+F4', 'Ctrl+Alt+Num4', 'Ctrl+Tab']) assert.notEqual(classificar(c).classe, 'recusada', c);
});

test('mudança no arquivo: a tecla que o editor de texto usa é recusada, com o motivo; Ctrl+↑ e Ctrl+↓ (os padrões) e as outras valem', () => {
  const doEditor: [string, RegExp][] = [
    ['Ctrl+ArrowLeft', /anda pelo texto/], ['Ctrl+ArrowRight', /anda pelo texto/], ['Ctrl+Home', /anda pelo texto/], ['Ctrl+End', /anda pelo texto/],
    ['Ctrl+Shift+ArrowDown', /seleciona/], ['Ctrl+Shift+End', /seleciona/], ['Ctrl+Backspace', /apaga/], ['Ctrl+Delete', /apaga/],
    ['Ctrl+Z', /desfaz/], ['Ctrl+Shift+Z', /refaz/], ['Ctrl+Y', /refaz/], ['Ctrl+A', /seleciona todo/], ['Ctrl+C', /copia/],
    ['Ctrl+V', /cola/], ['Ctrl+Shift+V', /cola/], ['Ctrl+X', /recorta/], ['Ctrl+Insert', /copia/], ['Ctrl+S', /salva/], ['Ctrl+F', /busca/],
    ['Tab', /recuo/], ['Shift+Tab', /recuo/], ['Enter', /quebra a linha/], ['ArrowDown', /anda pelo texto/], ['PageDown', /anda pelo texto/],
    ['Shift+Home', /seleciona/], ['Backspace', /apaga/], ['Delete', /apaga/], ['Shift+Insert', /cola/], ['J', /digita/], ['Shift+J', /digita/],
    ['Space', /digita/], ['1', /digita/], [',', /digita/], ['Num5', /digita/], ['ContextMenu', /menu/],
  ];
  for (const id of ['arquivo.proximaMudanca', 'arquivo.mudancaAnterior'] as const) {
    for (const [c, uso] of doEditor) {
      const r = propor(PADRAO, id, c);
      assert.ok(r.tipo === 'recusada', `${id} ${c}: ${JSON.stringify(r)}`);
      assert.ok(r.motivo.startsWith(`No editor de arquivo, ${textoCombinacao(c)} `), r.motivo);
      assert.match(r.motivo, uso, c);
    }
    for (const c of ['F9', 'Shift+F9', 'Pause', 'Insert', 'Alt+ArrowDown', 'Alt+J', 'Ctrl+J', 'Ctrl+Shift+Y', 'Ctrl+Alt+N', 'Ctrl+PageDown']) {
      assert.notEqual(propor(PADRAO, id, c).tipo, 'recusada', `${id} ${c}`);
    }
  }
  assert.equal(propor(PADRAO, 'arquivo.proximaMudanca', 'Ctrl+ArrowUp').tipo, 'conflito', 'as duas trocam entre si');
  assert.equal(classificar('Ctrl+ArrowLeft', 'terminal.novo').classe, 'confirmar', 'as outras ações seguem como antes');
  // a troca não dá a uma ação de mudança a tecla do editor que a outra tinha: ela fica sem atalho (o padrão dela foi tomado)
  const comEnter = propor(PADRAO, 'terminal.novo', 'Enter');
  assert.ok(comEnter.tipo === 'confirmar');
  const troca = propor(comEnter.mapa, 'terminal.novo', 'Ctrl+ArrowDown');
  assert.ok(troca.tipo === 'conflito');
  assert.deepEqual([troca.outra, troca.outraFica, troca.mapa['arquivo.proximaMudanca']], ['arquivo.proximaMudanca', null, null]);
  // gravado à mão (ou por outra versão) numa tecla do editor: volta ao padrão
  assert.equal(mapaEfetivo({ 'arquivo.proximaMudanca': 'Ctrl+ArrowLeft' })['arquivo.proximaMudanca'], 'Ctrl+ArrowDown');
  assert.equal(mapaEfetivo({ 'terminal.novo': 'Ctrl+ArrowLeft' })['terminal.novo'], 'Ctrl+ArrowLeft');
});

// ---------- mudanças ----------

test('propor: tecla livre, a mesma tecla, tecla recusada e tecla de CLI', () => {
  assert.deepEqual(propor(PADRAO, 'terminal.novo', 'F9'), { tipo: 'livre', mapa: com({ 'terminal.novo': 'F9' }) });
  assert.deepEqual(propor(PADRAO, 'terminal.novo', 'Ctrl+Shift+N'), { tipo: 'igual' });
  assert.equal(propor(PADRAO, 'terminal.novo', 'Alt+F4').tipo, 'recusada');
  const r = propor(PADRAO, 'terminal.novo', 'Ctrl+C');
  assert.ok(r.tipo === 'confirmar');
  assert.deepEqual(r.mapa, com({ 'terminal.novo': 'Ctrl+C' }));
});

test('propor: tecla em uso oferece a troca, e cada ação fica com a tecla da outra', () => {
  assert.deepEqual(propor(PADRAO, 'terminal.novo', 'F6'), {
    tipo: 'conflito', outra: 'terminal.sairProximo', outraFica: 'Ctrl+Shift+N',
    mapa: com({ 'terminal.novo': 'F6', 'terminal.sairProximo': 'Ctrl+Shift+N' }),
  });
});

test('propor: ação sem tecla não tem o que dar em troca; a outra volta ao padrão dela, se livre, ou fica sem atalho', () => {
  const base = com({ 'terminal.novo': null });
  assert.deepEqual(propor(base, 'terminal.novo', 'F2'), {
    tipo: 'conflito', outra: 'terminal.renomear', outraFica: null, mapa: com({ 'terminal.novo': 'F2', 'terminal.renomear': null }),
  });
  const movida = com({ 'terminal.novo': null, 'terminal.renomear': 'F9' });
  assert.deepEqual(propor(movida, 'terminal.novo', 'F9'), {
    tipo: 'conflito', outra: 'terminal.renomear', outraFica: 'F2', mapa: com({ 'terminal.novo': 'F9' }),
  });
});

test('propor: não tira a única tecla de "Sair do terminal" sem dar outra', () => {
  const r = propor(com({ 'terminal.novo': null }), 'terminal.novo', 'F6');
  assert.ok(r.tipo === 'bloqueada');
  assert.equal(r.outra, 'terminal.sairProximo');
});

test('restaurar o padrão de uma ação quando outra já usa essa tecla: oferece a mesma troca', () => {
  const base = com({ 'terminal.novo': 'F9', 'app.lateral': 'Ctrl+Shift+N' });
  assert.deepEqual(propor(base, 'terminal.novo', acaoDe('terminal.novo').padrao), {
    tipo: 'conflito', outra: 'app.lateral', outraFica: 'F9', mapa: com({ 'app.lateral': 'F9' }),
  });
});

test('remover: fica sem atalho; "Sair do terminal" não pode', () => {
  assert.deepEqual(remover(PADRAO, 'terminal.novo'), { ok: true, mapa: com({ 'terminal.novo': null }) });
  for (const id of ['terminal.sairProximo', 'terminal.sairAnterior'] as const) {
    const r = remover(PADRAO, id);
    assert.ok(!r.ok);
    assert.match(r.motivo, /teclado/);
  }
});

test('qualquer sequência de mudanças mantém uma ação por tecla e a saída do terminal com tecla', () => {
  const sorteio = sorteador(11);
  const visto: Record<string, number> = {};
  const contar = (k: string): void => { visto[k] = (visto[k] ?? 0) + 1; };
  const teclas = [...ACOES.map((a) => a.padrao), 'F9', 'F10', 'Ctrl+C', 'Enter'];
  let mapa: MapaAtalhos = PADRAO;
  for (let i = 0; i < 4000; i++) {
    const id = ACOES[sorteio(ACOES.length)]!.id;
    if (sorteio(4) === 0) {
      const r = remover(mapa, id);
      contar(r.ok ? 'removida' : 'remoção negada');
      if (r.ok) mapa = r.mapa;
    } else {
      const r = propor(mapa, id, teclas[sorteio(teclas.length)]!);
      contar(r.tipo !== 'conflito' ? r.tipo : r.outraFica === null ? 'troca que deixa a outra sem atalho' : 'troca');
      if ('mapa' in r) mapa = r.mapa;
    }
    const usadas = Object.values(mapa).filter((c) => c !== null);
    assert.equal(new Set(usadas).size, usadas.length);
    assert.ok(mapa['terminal.sairProximo'] && mapa['terminal.sairAnterior']);
    assert.deepEqual(mapaEfetivo(diferencas(mapa)), mapa);
  }
  for (const k of ['livre', 'confirmar', 'igual', 'troca', 'troca que deixa a outra sem atalho', 'bloqueada', 'removida', 'remoção negada']) {
    assert.ok((visto[k] ?? 0) > 20, `${k}: ${visto[k] ?? 0}`);
  }
});

test('dona da combinação', () => {
  assert.equal(donaDaCombinacao(PADRAO, 'F2'), 'terminal.renomear');
  assert.equal(donaDaCombinacao(PADRAO, 'F9'), null);
});

// ---------- teclas simples fora do terminal ----------

test('tecla simples usada como atalho não tira do usuário a navegação nem a digitação fora do terminal', () => {
  // Dentro do terminal o atalho sempre vale.
  for (const c of ['Tab', 'Enter', 'N', 'ArrowUp']) assert.equal(cedeParaInterface(c, 'terminal'), false, c);
  // Tab é a navegação por teclado do app: fora do terminal nunca vira atalho.
  for (const l of ['texto', 'controle', 'livre'] as const) for (const c of ['Tab', 'Shift+Tab']) assert.equal(cedeParaInterface(c, l), true, `${c} ${l}`);
  for (const c of ['N', 'Shift+N', 'Enter', 'Backspace', 'ArrowLeft', 'Num1', ',']) assert.equal(cedeParaInterface(c, 'texto'), true, c);
  for (const c of ['Enter', 'Space', 'ArrowDown', 'Home']) assert.equal(cedeParaInterface(c, 'controle'), true, c);
  assert.equal(cedeParaInterface('N', 'controle'), false); // botão não usa letras
  assert.equal(cedeParaInterface('Enter', 'livre'), false);
  // Com Ctrl ou Alt, e as teclas F, o atalho vale em todo lugar.
  for (const c of ['Ctrl+Shift+O', 'Alt+P', 'F6', 'Shift+F6', 'Ctrl+Tab', 'Ctrl+,', 'Ctrl+Enter']) assert.equal(cedeParaInterface(c, 'texto'), false, c);
});

test('atalho numa tecla de edição (Ctrl+V, Ctrl+Z, Ctrl+seta…): o campo de texto continua com ela, e fora dele o atalho vale', () => {
  const edicao = ['Ctrl+A', 'Ctrl+C', 'Ctrl+V', 'Ctrl+X', 'Ctrl+Y', 'Ctrl+Z', 'Ctrl+Shift+V', 'Ctrl+Shift+Z', 'Ctrl+ArrowLeft', 'Ctrl+Shift+ArrowRight', 'Ctrl+Home', 'Ctrl+End', 'Ctrl+Backspace', 'Ctrl+Delete', 'Ctrl+Insert'];
  for (const c of edicao) {
    assert.equal(cedeParaInterface(c, 'texto'), true, c);
    for (const l of ['terminal', 'controle', 'livre'] as const) assert.equal(cedeParaInterface(c, l), false, `${c} ${l}`);
  }
  for (const c of ['Ctrl+Alt+V', 'Ctrl+N', 'Ctrl+Shift+A']) assert.equal(cedeParaInterface(c, 'texto'), false, c); // não editam nada
});

test('no editor de arquivo, Ctrl+S, Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z e Ctrl+F são dele, fixas como no VS Code: nenhum atalho as toma', () => {
  for (const c of ['Ctrl+S', 'Ctrl+F', 'Ctrl+Z', 'Ctrl+Y', 'Ctrl+Shift+Z', 'Ctrl+A', 'Ctrl+ArrowDown', 'Tab', 'N']) assert.equal(cedeParaInterface(c, 'editor'), true, c);
  for (const c of ['Ctrl+S', 'Ctrl+F']) assert.equal(cedeParaInterface(c, 'texto'), false, `${c} fora do editor`);
  for (const c of ['Ctrl+Shift+O', 'F6', 'Ctrl+Tab', 'Ctrl+Shift+S', 'Alt+S']) assert.equal(cedeParaInterface(c, 'editor'), false, c);
  assert.deepEqual(TECLAS_DO_EDITOR.map((t) => [t.rotulo, t.teclas.map(textoCombinacao)]), [
    ['Salvar o arquivo', ['Ctrl+S']], ['Desfazer', ['Ctrl+Z']], ['Refazer', ['Ctrl+Y', 'Ctrl+Shift+Z']], ['Procurar no arquivo', ['Ctrl+F']],
  ]);
  // em Configurações › Atalhos a busca as acha pela ação e pela tecla, como as outras
  const achadas = (b: string): string[] => filtrarFixas(b).map((t) => t.rotulo);
  assert.deepEqual(achadas(''), ['Salvar o arquivo', 'Desfazer', 'Refazer', 'Procurar no arquivo']);
  assert.deepEqual(achadas('refaz'), ['Refazer']);
  assert.deepEqual(achadas('ctrl shift z'), ['Refazer']);
  assert.deepEqual(achadas('ctrl z'), ['Desfazer', 'Refazer']);
  assert.deepEqual(achadas('control mais s'), ['Salvar o arquivo']);
  assert.deepEqual(achadas('f6'), []);
});

// ---------- busca ----------

test('busca por ação ou por tecla, sem acento nem maiúscula', () => {
  const ids = (busca: string, mapa: MapaAtalhos = PADRAO): IdAcao[] => filtrarAcoes(mapa, busca).map((a) => a.id);
  assert.equal(ids('').length, ACOES.length);
  assert.equal(ids('   ').length, ACOES.length);
  assert.deepEqual(ids('configuracoes'), ['app.configuracoes']);
  assert.deepEqual(ids('ABRIR'), ['app.abrirPasta', 'app.configuracoes']);
  assert.deepEqual(ids('f6'), ['terminal.sairProximo', 'terminal.sairAnterior']);
  assert.deepEqual(ids('shift+f6'), ['terminal.sairAnterior']);
  assert.deepEqual(ids('ctrl+shift+n'), ['terminal.novo']);
  assert.deepEqual(ids('shift ctrl n'), ['terminal.novo']); // em qualquer ordem
  assert.deepEqual(ids('ctrl + tab'), ['aba.proxima', 'aba.anterior']);
  for (const b of ['virgula', 'ctrl+,', ',', 'control virgula']) assert.deepEqual(ids(b), ['app.configuracoes'], b);
  assert.deepEqual(ids('nada disso'), []);
  // a tecla configurada, não a padrão
  const mapa = com({ 'terminal.renomear': 'F9', 'terminal.novo': null });
  assert.deepEqual(ids('f2', mapa), []);
  assert.deepEqual(ids('f9', mapa), ['terminal.renomear']);
  assert.deepEqual(ids('sem atalho', mapa), ['terminal.novo']);
});
