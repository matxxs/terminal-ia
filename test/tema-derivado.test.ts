import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TEMAS, TEMA_PADRAO, achados, misturar, razaoContraste } from '../src/shared/temas.ts';
import type { CorTema, Tema } from '../src/shared/temas.ts';
import { PESO_ACENTO_SUAVE, TOKENS_DERIVADOS, derivar, pesoDoAcento } from '../src/renderer/tema-derivado.ts';

const tema = (id: string): Tema => TEMAS.find((t) => t.id === id)!;
const grafite = tema('grafite');

/** Todo texto que o app põe sobre uma cor derivada. Devolve os pares abaixo de 4,5:1. */
function ilegiveis(t: Tema): string[] {
  const d = derivar(t);
  const r: string[] = [];
  const conferir = (nome: string, cor: string, sobre: string): void => {
    const v = razaoContraste(cor, sobre);
    if (v < 4.5) r.push(`${nome}: ${cor} sobre ${sobre} = ${v.toFixed(2)}`);
  };
  for (const s of ['--lateral', '--lateral-hover', '--lateral-ativo'] as const) {
    for (const c of ['texto', 'suave', 'acentoTexto'] as const) conferir(`${c} em ${s}`, t[c], d[s]);
  }
  conferir('contador', t.texto, d['--contador']);
  for (const c of ['texto', 'suave'] as const) conferir(`${c} no botão`, t[c], d['--btn-fundo']);
  conferir('botão com o mouse', t.texto, d['--btn-hover']);
  for (const s of ['fundo', 'painel', 'principal'] as const) conferir(`tênue em ${s}`, d['--tenue'], t[s]);
  conferir('selo verde', t.verde, d['--verde-suave']);
  conferir('selo amarelo', t.amarelo, d['--amarelo-suave']);
  for (const [token, vezes] of [['--acento-suave', 1], ['--acento-forte', 2]] as const) {
    const pct = Number(/ (\d+)%, transparent\)$/.exec(d[token])?.[1]);
    assert.ok(Number.isInteger(pct) && pct <= PESO_ACENTO_SUAVE * vezes, d[token]);
    for (const s of ['painel', 'principal'] as const) conferir(`texto em ${token} no ${s}`, t.texto, misturar(t[s], t.acento, pct / 100));
  }
  return r;
}

test('Grafite: as cores medidas no desenho', () => {
  const d = derivar(grafite);
  assert.deepEqual(
    [d['--lateral'], d['--lateral-hover'], d['--lateral-ativo'], d['--contador'], d['--btn-fundo'], d['--btn-borda']],
    ['#2c2d31', '#393a3f', '#3f4249', '#505156', '#393a3f', '#616267']);
  const canal = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  canal(d['--tenue']).forEach((v, i) => assert.ok(Math.abs(v - canal('#abaeb5')[i]!) <= 2, d['--tenue'])); // linha do autor
});

test('selos: a cor do selo sobre 20% dela, como no desenho, ou menos, se não desse para ler', () => {
  const canal = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  canal(derivar(grafite)['--verde-suave']).forEach((v, i) => assert.ok(Math.abs(v - canal('#375248')[i]!) <= 3, derivar(grafite)['--verde-suave'])); // o do desenho
  for (const t of TEMAS) {
    const d = derivar(t);
    assert.ok(d['--verde-suave'] !== t.painel && d['--amarelo-suave'] !== t.painel, `${t.id}: o selo não some no cartão`);
  }
});

test('barra lateral: painel nos temas escuros, fundo nos claros; item ativo sempre diferente dela', () => {
  for (const t of TEMAS) {
    const d = derivar(t);
    assert.equal(d['--lateral'], t.escuro ? t.painel : t.fundo, t.id);
    if (!t.escuro) assert.deepEqual([d['--lateral-hover'], d['--lateral-ativo']], [t.painel, t.painel], t.id);
    assert.notEqual(d['--lateral-ativo'], d['--lateral'], t.id);
    assert.notEqual(d['--contador'], d['--lateral-ativo'], t.id);
  }
});

test('os 13 temas: todo texto sobre cor derivada passa em AA', () => {
  for (const t of TEMAS) assert.deepEqual(ilegiveis(t), [], t.id);
});

test('texto no limite: hover e ativo caem para a superfície principal; a mancha de acento perde peso', () => {
  // texto a 4,5:1 do painel e do principal: 8% dele sobre a barra já deixaria o texto ilegível
  const limite: Tema = { ...grafite, id: 'limite', fundo: '#000000', painel: '#101010', principal: '#141414', texto: '#7f7f7f', suave: '#7f7f7f', acentoTexto: '#7f7f7f', verde: '#7f7f7f', amarelo: '#7f7f7f', vermelho: '#7f7f7f', bordaCampo: '#7f7f7f' };
  assert.deepEqual(achados(limite), []);
  const d = derivar(limite);
  assert.deepEqual([d['--lateral-hover'], d['--lateral-ativo']], [limite.principal, limite.principal]);
  assert.deepEqual(ilegiveis(limite), []);
  const acentoClaro: Tema = { ...limite, acento: '#ffffff', sobreAcento: '#000000' };
  assert.ok(pesoDoAcento(acentoClaro, PESO_ACENTO_SUAVE) < PESO_ACENTO_SUAVE);
  assert.deepEqual(ilegiveis(acentoClaro), []);
  assert.equal(pesoDoAcento(grafite, PESO_ACENTO_SUAVE), PESO_ACENTO_SUAVE); // quem tem folga não muda
});

// Gerador com semente fixa: a mesma lista de temas em toda execução.
function sorteio(semente: number): () => number {
  let s = semente;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('qualquer tema que o editor aceita continua legível: 4000 temas sorteados, muitos no limite do mínimo', () => {
  const r = sorteio(20261210);
  const hex = (): string => '#' + Array.from({ length: 3 }, () => Math.floor(r() * 256).toString(16).padStart(2, '0')).join('');
  let aceitos = 0;
  let noLimite = 0;
  for (let n = 0; aceitos < 4000; n++) {
    assert.ok(n < 60000, `só ${aceitos} aceitos`);
    const claro = r() < 0.5;
    const longe = claro ? '#000000' : '#ffffff';
    const perto = claro ? '#ffffff' : '#000000';
    // superfícies até bem perto do meio-tom, onde quase não sobra folga de contraste
    const sup = (): string => misturar(hex(), perto, 0.35 + r() * 0.65);
    const [fundo, painel, principal] = [sup(), r() < 0.2 ? perto : sup(), sup()];
    /** Uma cor qualquer, afastada das superfícies só o bastante para chegar ao mínimo (ou com folga). */
    const cor = (sobre: string[], minimo: number): string => {
      const base = hex();
      const folga = r() < 0.6 ? 0 : r() * 0.5;
      for (let k = 0; k <= 100; k++) {
        const c = misturar(base, longe, k / 100);
        if (sobre.every((s) => razaoContraste(c, s) >= minimo)) return misturar(c, longe, folga);
      }
      return longe;
    };
    const tres = [fundo, painel, principal];
    const acento = hex();
    const cores: Record<CorTema, string> = {
      fundo, painel, principal, borda: hex(), bordaCampo: cor([painel, principal], 3), texto: cor(tres, 4.5), suave: cor(tres, 4.5),
      acento, acentoTexto: cor(tres, 4.5), sobreAcento: razaoContraste(acento, '#ffffff') >= 4.5 ? '#ffffff' : '#000000',
      verde: cor(tres, 4.5), amarelo: cor(tres, 4.5), vermelho: cor(tres, 4.5),
    };
    // o tipo marcado nem sempre combina com as cores: o editor avisa, mas deixa salvar
    const t: Tema = { ...cores, id: `s-${n}`, nome: 'S', autor: 'S', escuro: r() < 0.15 ? claro : !claro };
    if (achados(t).length > 0) continue;
    aceitos++;
    if (Math.min(...tres.map((s) => razaoContraste(t.texto, s))) < 4.8) noLimite++;
    assert.deepEqual(ilegiveis(t), [], JSON.stringify(t));
  }
  assert.ok(noLimite > 800, `no limite: ${noLimite}`);
});

test('tokens.css traz os valores do tema padrão (Clássico) para cada cor derivada', () => {
  const css = readFileSync(new URL('../src/renderer/tokens.css', import.meta.url), 'utf8');
  assert.equal(TEMA_PADRAO.id, 'classico');
  const d = derivar(TEMA_PADRAO);
  assert.deepEqual(Object.keys(d).sort(), [...TOKENS_DERIVADOS].sort());
  for (const k of TOKENS_DERIVADOS) {
    const valor = new RegExp(`${k}: ([^;]+);`).exec(css)?.[1];
    assert.equal(valor?.replace('var(--acento)', TEMA_PADRAO.acento), d[k], k);
  }
});

test('azul e magenta: os do desenho nos temas do app; nos outros, das cores do próprio tema', () => {
  assert.deepEqual([derivar(grafite)['--azul'], derivar(grafite)['--magenta']], ['#5eb7f3', '#e39bdd']);
  assert.deepEqual([derivar(tema('classico'))['--azul'], derivar(tema('classico'))['--magenta']], ['#6ea8fe', '#c084fc']);
  assert.deepEqual([derivar(tema('dracula'))['--azul'], derivar(tema('dracula'))['--magenta']], ['#8be9fd', '#fc99d0']);
  const meu = { ...grafite, id: 'meu' };
  assert.deepEqual([derivar(meu)['--azul'], derivar(meu)['--magenta']], [grafite.acentoTexto, misturar(grafite.vermelho, grafite.acentoTexto, 0.5)]);
});

test('id com nome de propriedade do JavaScript ("Constructor" vira constructor) usa as cores do próprio tema', () => {
  const esperado = derivar({ ...grafite, id: 'meu-tema' });
  for (const id of ['constructor', 'toString', '__proto__']) assert.deepEqual(derivar({ ...grafite, id }), esperado, id);
});
