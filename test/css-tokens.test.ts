import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../src/renderer/', import.meta.url);
const ler = (n: string): string => readFileSync(new URL(n, dir), 'utf8');
const arquivos = readdirSync(dir).filter((f) => f.endsWith('.css'));

test('app.css não usa cores literais', () => {
  const css = ler('app.css');
  assert.equal(/#[0-9a-f]{3,8}\b/i.test(css), false);
  assert.equal(/rgba?\(/i.test(css), false);
});

test('todo var(--x) de app.css está definido', () => {
  const app = ler('app.css');
  const definidos = new Set([...(ler('tokens.css') + app).matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
  const usados = [...app.matchAll(/var\((--[a-z0-9-]+)/gi)].map((m) => m[1]!);
  const faltando = usados.filter((u) => !definidos.has(u));
  assert.deepEqual(faltando, []);
});

test('nenhum font-size literal abaixo de 12px', () => {
  for (const f of arquivos) {
    for (const m of ler(f).matchAll(/font-size:\s*(\d+(\.\d+)?)px/g)) {
      assert.ok(Number(m[1]) >= 12, `${f}: ${m[0]}`);
    }
  }
});

test('tokens.css define as 13 cores de tema', () => {
  const t = ler('tokens.css');
  for (const c of ['fundo', 'painel', 'principal', 'borda', 'borda-campo', 'texto', 'suave', 'acento', 'acento-texto', 'sobre-acento', 'verde', 'amarelo', 'vermelho']) {
    assert.match(t, new RegExp(`--${c}\\s*:`), c);
  }
});

import { TEMAS, razaoContraste } from '../src/shared/temas.ts';

test('escala --fs-* em px, todas >= 12px, --fs-xs = 12px', () => {
  const t = ler('tokens.css');
  assert.match(t, /--fs-xs:\s*12px/);
  const valores = [...t.matchAll(/--fs-[a-z]+:\s*([^;]+);/g)].map((m) => m[1]!.trim());
  assert.ok(valores.length >= 6);
  for (const v of valores) {
    const m = /^(\d+(\.\d+)?)px$/.exec(v);
    assert.ok(m && Number(m[1]) >= 12, v);
  }
});

const kebab = (s: string): string => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
const CHAVES_COR = Object.keys(TEMAS[0]!).filter((k) => !['id', 'nome', 'escuro', 'autor'].includes(k));

test('cores de tokens.css iguais ao tema grafite', () => {
  const t = ler('tokens.css');
  assert.equal(CHAVES_COR.length, 13);
  for (const k of CHAVES_COR) {
    const m = new RegExp(`--${kebab(k)}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(t);
    assert.ok(m, k);
    assert.equal(m[1]!.toLowerCase(), (TEMAS[0] as unknown as Record<string, string>)[k], k);
  }
});

// --acento-suave = color-mix(in srgb, acento P%, transparent) pintado sobre o painel do cartão.
function misturar(a: string, b: string, p: number): string {
  return '#' + [1, 3, 5].map((i) => {
    const v = parseInt(a.slice(i, i + 2), 16) * p + parseInt(b.slice(i, i + 2), 16) * (1 - p);
    return Math.round(v).toString(16).padStart(2, '0');
  }).join('');
}

test('texto da zona de soltar (.bv-zona p) tem contraste >= 4,5 sobre a mancha de acento em todos os temas', () => {
  const pct = /--acento-suave:\s*color-mix\(in srgb, var\(--acento\) (\d+)%, transparent\)/.exec(ler('tokens.css'));
  assert.ok(pct, '--acento-suave');
  const regra = /\.bv-zona p\s*\{([^}]*)\}/.exec(ler('app.css'));
  assert.ok(regra, '.bv-zona p');
  const token = /(?:^|;)\s*color:\s*var\(--([a-z-]+)\)/.exec(regra[1]!);
  assert.ok(token, 'cor da .bv-zona p');
  const chave = token[1]!.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());
  for (const t of TEMAS) {
    const v = t as unknown as Record<string, string>;
    const fundoZona = misturar(t.acento, t.painel, Number(pct[1]) / 100);
    const r = razaoContraste(v[chave]!, fundoZona);
    assert.ok(r >= 4.5, `${t.id}: ${chave} sobre a zona ${r.toFixed(2)}`);
  }
});

test('filtro marcado e selo "Em uso": texto com contraste >= 4,5 sobre a mancha de acento em todos os temas', () => {
  const pct = Number(/--acento-suave:\s*color-mix\(in srgb, var\(--acento\) (\d+)%/.exec(ler('tokens.css'))?.[1]) / 100;
  const css = ler('app.css');
  assert.match(/\.pilula:has\(:checked\) \{([^}]*)\}/.exec(css)?.[1] ?? '', /background: var\(--acento-suave\); color: var\(--texto\)/);
  assert.doesNotMatch(/\.ap-selo-uso \{([^}]*)\}/.exec(css)?.[1] ?? 'color:', /(?:^|[; ])color:/); // herda --texto
  for (const t of TEMAS) {
    for (const atras of [t.principal, t.painel]) { // filtros na tela e no editor; selo no cartão
      const r = razaoContraste(t.texto, misturar(t.acento, atras, pct));
      assert.ok(r >= 4.5, `${t.id}: ${r.toFixed(2)}`);
    }
  }
});

test('tema.ts cobre toda chave de cor de Tema', () => {
  const fonte = readFileSync(new URL('tema.ts', dir), 'utf8');
  for (const k of CHAVES_COR) assert.ok(fonte.includes(`['${k}', '--${kebab(k)}']`), k);
});

test('cabeçalho do cartão: o nome nunca sai da vista e o status nunca ganha reticências', () => {
  const css = ler('app.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const regras = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ seletor: m[1]!.trim(), corpo: m[2]! }));
  const titulo = regras.filter((r) => /\.ct-titulo\b/.test(r.seletor));
  assert.ok(titulo.length >= 2, 'regra base e de cartão estreito');
  for (const r of titulo) assert.doesNotMatch(r.corpo, /display:\s*none|clip:|visibility:\s*hidden/, r.seletor);
  assert.match(titulo[0]!.corpo, /text-overflow:\s*ellipsis/);
  for (const r of regras.filter((x) => /\.ct-estado/.test(x.seletor))) {
    assert.doesNotMatch(r.corpo, /text-overflow|overflow:\s*hidden|nowrap/, r.seletor);
  }
  const info = regras.find((r) => r.seletor === '.ct-info');
  assert.match(info?.corpo ?? '', /flex-wrap:\s*wrap/); // não cabe ao lado: desce de linha
});

// Se a segunda linha aumentasse o cabeçalho, cada troca de status redimensionaria o PTY (e a CLI repintaria).
test('cabeçalho do cartão: nome e status em duas linhas cabem na altura de uma', () => {
  const css = ler('app.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const tokens = ler('tokens.css');
  const regra = (s: string): string => new RegExp(`(?:^|\\n)${s.replace('.', '\\.')} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
  const linha = (s: string): number => {
    const fonte = /font-size:\s*var\((--fs-[a-z]+)\)/.exec(regra(s))?.[1];
    const px = new RegExp(`${fonte}:\\s*(\\d+)px`).exec(tokens)?.[1];
    return Number(px) * Number(/line-height:\s*([\d.]+)/.exec(regra(s))?.[1]);
  };
  const util = Number(/min-height:\s*(\d+)px/.exec(regra('.ct-cab'))?.[1]) - 1; // menos a borda de baixo
  assert.equal(util, 32);
  assert.ok(linha('.ct-titulo') + linha('.ct-estado') <= util, `${linha('.ct-titulo')} + ${linha('.ct-estado')} > ${util}`);
  assert.doesNotMatch(regra('.ct-info'), /padding|row-gap/);
  assert.match(regra('.ct-info'), /gap:\s*0 /);
});
