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

test('tema.ts cobre toda chave de cor de Tema', () => {
  const fonte = readFileSync(new URL('tema.ts', dir), 'utf8');
  for (const k of CHAVES_COR) assert.ok(fonte.includes(`['${k}', '--${kebab(k)}']`), k);
});

interface Regra { seletor: string; corpo: string; ate: number | null }

/** Regras de app.css; `ate`: largura máxima do painel (@container ct) em que valem, ou null se valem sempre. */
function regrasDoPainel(): Regra[] {
  const css = ler('app.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const simples = (texto: string, ate: number | null): Regra[] =>
    [...texto.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ seletor: m[1]!.trim(), corpo: m[2]!, ate }));
  const blocos = [...css.matchAll(/@container ct \(max-width: (\d+)px\) \{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)];
  assert.ok(blocos.length >= 2, 'faixas de largura do painel');
  let resto = css;
  for (const b of blocos) resto = resto.replace(b[0], '');
  return [...simples(resto, null), ...blocos.flatMap((b) => simples(b[2]!, Number(b[1])))];
}

test('cabeçalho do painel: número e status nunca são cortados; só o nome próprio ganha reticências', () => {
  const regras = regrasDoPainel();
  for (const r of regras.filter((x) => /\.ct-(num|estado|estado-texto|qtd|cli|cli-nome)$/.test(x.seletor))) {
    assert.doesNotMatch(r.corpo, /text-overflow|overflow:\s*hidden|display:\s*none|visibility:\s*hidden/, r.seletor);
  }
  const base = (s: string): string => regras.find((r) => r.ate === null && r.seletor === s)?.corpo ?? '';
  for (const x of ['.ct-num', '.ct-cli-nome', '.ct-sep']) assert.match(base(x), /flex:\s*none/, x);
  assert.match(base('.ct-nome'), /text-overflow:\s*ellipsis/);
  // um terminal só: o nome fica no título, e a coluna do status guarda a largura inteira dele
  assert.match(base('.ct-cab'), /--info-min:\s*max-content;.*minmax\(0, max-content\) minmax\(var\(--info-min\), 1fr\)/);
  assert.doesNotMatch(base('.ct-estado'), /nowrap/); // sem espaço, quebra em duas linhas
});

// Se o cabeçalho crescesse com o status, cada troca redimensionaria o PTY (e a CLI repintaria).
test('cabeçalho do painel: altura fixa em cada faixa de largura, igual à soma das linhas', () => {
  const cabs = regrasDoPainel().filter((r) => /--cab:/.test(r.corpo));
  assert.deepEqual(cabs.map((r) => r.seletor), ['.ct-cab', '.ct-cab', '.ct-varios .ct-cab', '.ct-cab']);
  for (const r of cabs) {
    const altura = Number(/--cab:\s*(\d+)px/.exec(r.corpo)?.[1]);
    const linhas = /grid-template(?:-rows)?:\s*([^/;]+)/.exec(r.corpo)?.[1]?.trim().split(/\s+/).map(parseFloat) ?? [];
    assert.equal(linhas.reduce((a, b) => a + b, 0), altura, `${r.seletor} ${r.ate}`);
  }
  // só o cabeçalho define altura, e sempre por --cab
  const alturas = regrasDoPainel().filter((r) => /\.ct-cab$/.test(r.seletor)).flatMap((r) => [...r.corpo.matchAll(/(?:^|[ ;])((?:min-|max-)?height:[^;]+)/g)].map((m) => m[1]));
  assert.deepEqual(alturas, ['height: calc(var(--cab) + 1px)', 'height: var(--cab)']);
});

test('cabeçalho do painel: nome e status em duas linhas, ou o status em duas, cabem na altura de uma', () => {
  const regras = regrasDoPainel();
  const tokens = ler('tokens.css');
  const regra = (s: string): string => regras.find((r) => r.ate === null && r.seletor === s)?.corpo ?? '';
  const linha = (s: string): number => {
    const fonte = /font-size:\s*var\((--fs-[a-z]+)\)/.exec(regra(s))?.[1];
    const px = new RegExp(`${fonte}:\\s*(\\d+)px`).exec(tokens)?.[1];
    return Number(px) * Number(/line-height:\s*([\d.]+)/.exec(regra(s))?.[1]);
  };
  assert.ok(linha('.ct-titulo') + linha('.ct-estado') <= 32, `${linha('.ct-titulo')} + ${linha('.ct-estado')}`);
  assert.ok(2 * linha('.ct-estado') <= 32, String(2 * linha('.ct-estado')));
  assert.doesNotMatch(regra('.ct-info'), /padding|row-gap/);
  assert.match(regra('.ct-info'), /gap:\s*0 /);
});

test('faixa de recolhidos: colunas em que o cabeçalho cabe numa linha, sem depender do conteúdo', () => {
  const regras = regrasDoPainel();
  const corte = Math.max(...regras.filter((r) => /--cab:/.test(r.corpo)).map((r) => r.ate ?? 0));
  const faixa = regras.find((r) => r.seletor === '.tt-recolhidos')!.corpo;
  assert.equal(Number(/minmax\(min\((\d+)px, 100%\), 1fr\)/.exec(faixa)?.[1]), corte + 1);
});

test('terminal fora da vista: invisível, nunca display: none (o PTY mantém o tamanho)', () => {
  const corpo = regrasDoPainel().filter((r) => /\.ct-corpo\b/.test(r.seletor));
  assert.match(corpo.find((r) => r.seletor === '.ct-corpo[inert]')?.corpo ?? '', /visibility:\s*hidden/);
  for (const r of corpo) assert.doesNotMatch(r.corpo, /display:\s*none/, r.seletor);
});

test('fila de terminais: itens com pelo menos o alvo mínimo, na largura e na altura', () => {
  const abas = regrasDoPainel().filter((r) => r.seletor === '.ct-aba');
  assert.match(abas[0]!.corpo, /(?:^|[ ;])height:\s*var\(--alvo-min\)/);
  assert.match(abas[0]!.corpo, /min-width:\s*calc-size\(max-content, max\(var\(--alvo-min\),/);
  for (const r of abas.slice(1)) assert.doesNotMatch(r.corpo, /width|height/, String(r.ate));
});

test('ponto do status: uma forma por status, não só uma cor, no mesmo espaço', () => {
  const regras = regrasDoPainel();
  const regra = (s: string): string => regras.find((r) => r.ate === null && r.seletor === s)?.corpo ?? '';
  const formas = ['ocupado', 'ocioso', 'pergunta', 'encerrado', 'indisponivel', 'nenhum']
    .map((e) => /--forma:\s*([^;]+);/.exec(regra(`.ct-estado-${e}`))?.[1]);
  assert.ok(formas.every(Boolean), JSON.stringify(formas));
  assert.equal(new Set(formas).size, formas.length);
  assert.match(regra('.ct-ponto'), /clip-path:\s*var\(--forma\)/);
  assert.match(regra('.ct-ponto'), /width:\s*8px;\s*height:\s*8px/);
  // na fila, o "!" toma o lugar do ponto: as margens negativas deixam os mesmos 8px
  const [, largura, direita, esquerda] = /width:\s*(\d+)px;\s*margin:\s*0 -(\d+)px 0 -(\d+)px/.exec(regra('.ct-aba > .ct-marca')) ?? [];
  assert.equal(Number(largura) - Number(direita) - Number(esquerda), 8);
});

test('fila aberta: a largura do status é fixa, para os itens não andarem quando ele muda', () => {
  const regras = regrasDoPainel().filter((r) => /\.ct-fila-aberta \.ct-estado$/.test(r.seletor));
  assert.deepEqual(regras.map((r) => [r.ate, /(?:^|[ ;])width:\s*([^;]+)/.exec(r.corpo)?.[1]?.trim()]), [[null, '142px'], [639, '86px'], [307, 'auto']]);
});
