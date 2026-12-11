import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TEMAS, TEMA_PADRAO, achados, misturar, razaoContraste } from '../src/shared/temas.ts';
import type { CorTema, Tema } from '../src/shared/temas.ts';
import { derivar } from '../src/renderer/tema-derivado.ts';
import { TOKENS_CODIGO, derivarCodigo } from '../src/renderer/tema-codigo.ts';
import { tokensDoTema } from '../src/renderer/tema.ts';

const codigo = (t: Tema) => derivarCodigo(t, derivar(t));

/** Todo texto da aba de leitura sobre o fundo em que ele aparece; devolve os pares abaixo de 4,5:1. */
function ilegiveis(t: Tema): string[] {
  const c = codigo(t);
  const r: string[] = [];
  const conferir = (nome: string, cor: string, sobre: string): void => {
    const v = razaoContraste(cor, sobre);
    if (v < 4.5) r.push(`${nome}: ${cor} sobre ${sobre} = ${v.toFixed(2)}`);
  };
  const fundos = { fundo: t.fundo, novo: c['--dif-novo'], alterado: c['--dif-alterado'], apagado: c['--dif-apagado'] };
  for (const [nome, sobre] of Object.entries(fundos)) {
    for (const k of ['--sx-chave', '--sx-texto', '--sx-comentario', '--sx-numero', '--sx-tipo'] as const) conferir(`${k} em ${nome}`, c[k], sobre);
    conferir(`texto em ${nome}`, t.texto, sobre);
    conferir(`suave em ${nome}`, t.suave, sobre); // a versão anterior da linha e o número nas linhas mudadas
  }
  conferir('número da linha', c['--linha-num'], t.fundo);
  conferir('marca +', c['--dif-marca-novo'], c['--dif-novo']);
  conferir('marca ~', c['--dif-marca-alterado'], c['--dif-alterado']);
  conferir('marca −', c['--dif-marca-apagado'], c['--dif-apagado']);
  // a régua à direita do texto (no fundo do arquivo): as marcas e a borda do polegar, peças de interface, com 3:1
  for (const [nome, cor] of [['régua +', c['--dif-marca-novo']], ['régua ~', c['--dif-marca-alterado']], ['régua −', c['--dif-marca-apagado']], ['polegar', t.suave]] as const) {
    const v = razaoContraste(cor, t.fundo);
    if (v < 3) r.push(`${nome}: ${cor} sobre ${t.fundo} = ${v.toFixed(2)}`);
  }
  return r;
}

test('nos 13 temas do app, todo texto da aba de leitura tem 4,5:1, e os três fundos de mudança se distinguem do fundo', () => {
  assert.equal(TEMAS.length, 13);
  for (const t of TEMAS) {
    assert.deepEqual(ilegiveis(t), [], t.id);
    const c = codigo(t);
    const fundos = [t.fundo, c['--dif-novo'], c['--dif-alterado'], c['--dif-apagado']];
    assert.equal(new Set(fundos).size, 4, `${t.id}: ${fundos.join()}`);
  }
});

test('régua: as marcas por cima do polegar têm 3:1 parado, com o mouse em cima e arrastando, nos 13 temas; arrastando, o contorno muda', () => {
  const css = readFileSync(new URL('../src/renderer/app.css', import.meta.url), 'utf8');
  const corpo = (seletor: string): string => {
    const m = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((r) => r[1]!.trim() === seletor);
    assert.ok(m, seletor);
    return m[2]!;
  };
  const estados = { parado: '.aq-polegar', 'mouse em cima': '.aq-regua:hover .aq-polegar', arrastando: '.aq-polegar.arrastando' };
  const pesos = Object.entries(estados).map(([nome, s]) => {
    const p = /background: color-mix\(in srgb, var\(--suave\) (\d+)%, transparent\)/.exec(corpo(s))?.[1];
    assert.ok(p, `enchimento ${nome}`);
    assert.ok(Number(p) <= 30, `${nome}: ${p}%`); // mais que isso e alguma marca some sobre ele em algum tema
    return [nome, Number(p) / 100] as const;
  });
  const contorno = (s: string): string => /box-shadow: inset 0 0 0 (\d+px var\(--[a-z-]+\))/.exec(corpo(s))?.[1] ?? '';
  assert.equal(contorno('.aq-polegar'), '1px var(--suave)');
  assert.equal(contorno('.aq-polegar.arrastando'), '2px var(--texto)', 'arrastando: o contorno diz, não só o enchimento');
  const baixos: string[] = [];
  for (const t of TEMAS) {
    const c = codigo(t);
    for (const [estado, peso] of pesos) {
      const polegar = misturar(t.fundo, t.suave, peso);
      for (const [nome, cor] of [['+', c['--dif-marca-novo']], ['~', c['--dif-marca-alterado']], ['−', c['--dif-marca-apagado']]] as const) {
        const v = razaoContraste(cor, polegar);
        if (v < 3) baixos.push(`${t.id} ${estado} ${nome}: ${cor} sobre ${polegar} = ${v.toFixed(2)}`);
      }
    }
    for (const cor of [t.suave, t.texto]) if (razaoContraste(cor, t.fundo) < 3) baixos.push(`${t.id} contorno ${cor} sobre ${t.fundo}`);
  }
  assert.equal(TEMAS.length, 13);
  assert.deepEqual(baixos, []);
});

test('o Grafite usa as cores do desenho', () => {
  const g = TEMAS.find((t) => t.id === 'grafite')!;
  const c = codigo(g);
  assert.deepEqual([c['--sx-chave'], c['--sx-texto'], c['--sx-comentario'], c['--sx-numero'], c['--sx-tipo'], c['--linha-num']],
    ['#a5adff', '#9fd49a', '#a0a2ab', '#f0b37e', '#7fd4e0', '#8b8d96']);
  assert.deepEqual([c['--dif-novo'], c['--dif-alterado'], c['--dif-apagado']], ['#1d3527', '#3a3420', '#3d2226']);
  for (const k of TOKENS_CODIGO) assert.equal(tokensDoTema(g)[k], c[k], `${k} aplicado com o tema`);
});

test('tokens.css traz as cores da aba de leitura do tema padrão (Clássico)', () => {
  const c = codigo(TEMA_PADRAO);
  const css = readFileSync(new URL('../src/renderer/tokens.css', import.meta.url), 'utf8');
  for (const k of TOKENS_CODIGO) assert.equal(new RegExp(`${k}: ([^;]+);`).exec(css)?.[1], c[k], k);
  assert.deepEqual(Object.keys(c).sort(), [...TOKENS_CODIGO].sort());
  for (const k of TOKENS_CODIGO) assert.equal(tokensDoTema(TEMA_PADRAO)[k], c[k], `${k} aplicado com o tema`);
});

function sorteio(semente: number): () => number {
  let s = semente;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('qualquer tema que o editor aceita: 2000 temas sorteados, todo texto da aba de leitura legível', () => {
  const r = sorteio(20261211);
  const hex = (): string => '#' + Array.from({ length: 3 }, () => Math.floor(r() * 256).toString(16).padStart(2, '0')).join('');
  let aceitos = 0;
  for (let n = 0; aceitos < 2000; n++) {
    assert.ok(n < 40000, `só ${aceitos} aceitos`);
    const claro = r() < 0.5;
    const longe = claro ? '#000000' : '#ffffff';
    const perto = claro ? '#ffffff' : '#000000';
    const sup = (): string => misturar(hex(), perto, 0.35 + r() * 0.65);
    const [fundo, painel, principal] = [sup(), sup(), sup()];
    const cor = (sobre: string[], minimo: number): string => {
      const base = hex();
      for (let k = 0; k <= 100; k++) {
        const c = misturar(base, longe, k / 100);
        if (sobre.every((s) => razaoContraste(c, s) >= minimo)) return c;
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
    const t: Tema = { ...cores, id: `s-${n}`, nome: 'S', autor: 'S', escuro: !claro };
    if (achados(t).length > 0) continue;
    aceitos++;
    assert.deepEqual(ilegiveis(t), [], JSON.stringify(t));
  }
});
