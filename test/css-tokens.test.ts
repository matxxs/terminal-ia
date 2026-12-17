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

import { TEMAS, TEMA_PADRAO, razaoContraste } from '../src/shared/temas.ts';
import type { Tema } from '../src/shared/temas.ts';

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

test('cores de tokens.css iguais ao tema padrão (Clássico)', () => {
  const t = ler('tokens.css');
  assert.equal(CHAVES_COR.length, 13);
  for (const k of CHAVES_COR) {
    const m = new RegExp(`--${kebab(k)}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(t);
    assert.ok(m, k);
    assert.equal(m[1]!.toLowerCase(), (TEMA_PADRAO as unknown as Record<string, string>)[k], k);
  }
});

/** Cor do texto de uma regra, como chave de Tema. */
function corDoTexto(seletor: string): keyof Tema {
  const corpo = new RegExp(`\\n${seletor.replace(/[.():[\]]/g, '\\$&')} \\{([^}]*)\\}`).exec(ler('app.css'))?.[1] ?? '';
  const token = /(?:^|[; ])color:\s*var\(--([a-z-]+)\)/.exec(corpo)?.[1];
  assert.ok(token, `cor de ${seletor}`);
  return token.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase()) as keyof Tema;
}

// tema-derivado.test.ts prova que --texto é legível sobre a mancha de acento em qualquer tema aceito.
test('sobre a mancha de acento (área de soltar, filtro marcado, "Em uso", linha aberta dos atalhos, achado da busca, faixa da parte com o foco) só vai --texto', () => {
  for (const s of ['.bv-zona p', '.pilula:has(:checked)', '.ap-selo-uso', '.at-aberta :is(.ap-selo, .at-nota, .at-mais, .at-sem)', '.ed-achado',
    '.ed-achado-atual', '.ed-achado > span', '.ct-faixa[data-foco]']) assert.equal(corDoTexto(s), 'texto', s);
  const manchas = [...ler('app.css').matchAll(/([^{}\n]+) \{[^}]*background: var\(--acento-(?:suave|forte)\)/g)].map((m) => m[1]!.trim());
  assert.deepEqual(manchas.sort(), ['.ap-selo-uso', '.at-aberta', '.bv-zona', '.bv-zona-sobre', '.ct-faixa[data-foco]', '.ed-achado', '.ed-achado-atual', '.pilula:has(:checked)']);
});

test('avatar e selo bloqueado: texto sobre a superfície principal, nunca sobre a cor de borda (que não tem mínimo)', () => {
  const css = ler('app.css');
  for (const s of ['.avatar', '.bv-bloqueado .bv-selo']) {
    const corpo = new RegExp(`\\n${s.replace(/\./g, '\\.')} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
    assert.match(corpo, /background: var\(--principal\)/, s);
    assert.equal(corDoTexto(s), 'texto', s);
  }
  const sobreBorda = [...css.matchAll(/([^{}\n]+) \{[^}]*background(?:-color)?: var\(--borda(?:-campo)?\)/g)].map((m) => m[1]!.trim());
  assert.deepEqual(sobreBorda, ['nav::-webkit-scrollbar-thumb', '.ab-x:hover .icone', '.aq-texto::-webkit-scrollbar-thumb, .ed-texto::-webkit-scrollbar-thumb']); // nenhum deles tem texto
});

test('X da aba com o mouse: é um ícone, sem texto, e tem 3:1 sobre o quadrado na cor de borda em todos os temas', () => {
  assert.equal(corDoTexto('.ab-x:hover'), 'texto');
  for (const t of TEMAS) assert.ok(razaoContraste(t.texto, t.borda) >= 3, t.id);
});

test('avisos no canto não bloqueiam o clique no que está atrás', () => {
  const css = ler('app.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(/#avisos \{([^}]*)\}/.exec(css)?.[1] ?? '', /pointer-events: none/);
  const regras = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /#avisos|\.aviso\b/.test(m[1]!));
  assert.ok(regras.length >= 3);
  for (const m of regras) assert.doesNotMatch(m[2]!, /pointer-events:(?! none)/, m[1]);
});

test('Inter nos pesos que o app usa: cada um tem a fonte em tokens.css e o arquivo copiado na montagem', () => {
  const usados = new Set([...ler('app.css').matchAll(/font-weight: (\d+)/g)].map((m) => Number(m[1])).concat(400));
  const montagem = readFileSync(new URL('../scripts/build.mjs', import.meta.url), 'utf8');
  const copiados = /for \(const peso of \[([\d, ]+)\]\)/.exec(montagem)?.[1]?.split(', ').map(Number);
  assert.deepEqual([...usados].sort(), copiados);
  for (const p of usados) assert.ok(ler('tokens.css').includes(`font-weight: ${p}; font-style: normal; font-display: swap; src: url('fontes/inter-latin-${p}-normal.woff2')`), String(p));
});

test('tema.ts cobre toda chave de cor de Tema', () => {
  const fonte = readFileSync(new URL('tema.ts', dir), 'utf8');
  for (const k of CHAVES_COR) assert.ok(fonte.includes(`['${k}', '--${kebab(k)}']`), k);
});

/** Corpo da regra com exatamente esse seletor, fora de @container e @media. */
function regra(seletor: string): string {
  const css = ler('app.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@(?:container|media)[^{]*\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, '');
  const achada = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) => m[1]!.trim() === seletor);
  assert.ok(achada, seletor);
  return achada[2]!;
}

// Se a altura mudasse com um status, cada troca redimensionaria o PTY (e a CLI repintaria).
test('barra de abas e rodapé: altura fixa, e a rolagem das abas não ocupa espaço', () => {
  assert.match(regra('.tt-barra'), /flex:\s*none;.*[ ;]height:\s*40px/);
  assert.match(regra('.tt-rodape'), /flex:\s*none;.*[ ;]height:\s*28px;\s*overflow:\s*hidden/);
  assert.match(regra('.ab-trilho'), /overflow:\s*auto hidden;.*scrollbar-width:\s*none/);
});

test('abas: a largura não depende do texto; faltando espaço, só o nome é cortado', () => {
  assert.match(regra('.ab-item'), /[ ;]width:\s*360px;\s*min-width:\s*128px/);
  assert.match(regra('.ab-inicio, .ab-numero'), /flex:\s*none/);
  assert.match(regra('.ab-nome'), /text-overflow:\s*ellipsis/);
});

test('status da aba: uma forma por status, não só uma cor, sempre na mesma caixa', () => {
  assert.match(regra('.ab-status'), /flex:\s*none;.*[ ;]width:\s*14px;\s*height:\s*14px/);
  assert.match(regra('.ab-status::before'), /clip-path:\s*var\(--forma\)/);
  const formas = ['ocupado', 'ocioso', 'encerrado', 'indisponivel', 'nenhum']
    .map((e) => /--forma:\s*([^;]+);/.exec(regra(`.ab-status[data-estado="${e}"]`))?.[1]);
  assert.ok(formas.every(Boolean), JSON.stringify(formas));
  assert.equal(new Set(formas).size, formas.length);
  assert.match(regra('.ab-status[data-estado="pergunta"]::before'), /content:\s*"!"/);
});

test('alvos da barra e dos menus com pelo menos 32px', () => {
  for (const s of ['.ab-x', '.btn-icone']) assert.match(regra(s), /[ ;]width:\s*var\(--alvo-min\);\s*height:\s*var\(--alvo-min\)/, s);
  assert.ok(Number(/min-height:\s*(\d+)px/.exec(regra('.menu-item, .op'))?.[1]) >= 32);
  assert.match(ler('tokens.css'), /--alvo-min:\s*32px/);
});

test('Organizar pastas: a linha arrastada tem a barra ao lado, e os botões sem efeito, a borda tracejada (não só a cor)', () => {
  assert.match(regra('.og-arrastando'), /box-shadow:\s*inset 3px 0 var\(--acento-texto\)/);
  for (const s of ['.og-linha > .btn-icone[aria-disabled="true"]', '.og-por-nome[aria-disabled="true"]']) {
    assert.match(regra(s), /border-style:\s*dashed/, s);
    assert.doesNotMatch(regra(s), /opacity/, s);
  }
});

test('terminal fora da vista: invisível, nunca display: none (o PTY mantém o tamanho)', () => {
  assert.match(regra('.ct-corpo[inert]'), /visibility:\s*hidden/);
  // Recortado a um triângulo com área e fora da caixa, para o xterm parar de desenhar (test/tela/guardadas.cjs, "terminais
  // escondidos"): com uma forma sem área, ou que encosta na caixa, ele continua desenhando. Só o xterm com a classe que
  // prepararPausa põe (xterm-pausa.ts): sem o resto da pausa, o recorte deixaria o terminal pior do que sem ela.
  const doRecorte = '.ct-corpo[inert] .ct-pausa, .tt[inert] .ct-pausa';
  const recorte = /clip-path:\s*polygon\(([^)]*)\)/.exec(regra(doRecorte))?.[1] ?? '';
  const pontos = recorte.split(',').map((p) => p.trim().split(/\s+/).map((v) => (/^-?\d+px$/.test(v) ? parseInt(v, 10) : NaN)));
  assert.equal(pontos.length, 3, recorte);
  assert.ok(pontos.every((p) => p.length === 2 && p.every((v) => v < 0)), `fora da caixa, acima e à esquerda: ${recorte}`);
  const [[ax, ay], [bx, by], [cx, cy]] = pontos as [[number, number], [number, number], [number, number]];
  assert.notEqual((bx - ax) * (cy - ay) - (cx - ax) * (by - ay), 0, `com área: ${recorte}`);
  for (const m of ler('app.css').matchAll(/([^{}]*\.ct-corpo[^{}]*)\{([^{}]*)\}/g)) {
    assert.doesNotMatch(m[2]!, /display:\s*none/, m[1]);
    if (!m[1]!.includes(doRecorte)) assert.doesNotMatch(m[2]!, /clip-path/, m[1]);
  }
});

/**
 * Rolagem sem posição: um texto só para o leitor de tela (.so-leitor, position: absolute) dentro dela fica preso a um
 * ancestral de fora, na altura em que estaria, e quem ganha a rolagem é a página (ou #principal, que não dá para rolar de
 * volta). Foi assim com o painel Arquivos, a lista de pastas e o Chat. Exceção só com o motivo ao lado.
 */
const ROLAGEM_SEM_POSICAO: Record<string, string> = {};

test('toda regra que rola (overflow auto ou scroll, em qualquer eixo) também diz position', () => {
  const faltando: string[] = [];
  for (const f of arquivos) {
    const css = ler(f).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, seletor, corpo] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const rola = [...corpo!.matchAll(/(?:^|[;\s])overflow(?:-[a-z]+)?\s*:\s*([^;]+)/g)].some((m) => /\b(auto|scroll)\b/.test(m[1]!));
      if (!rola || /(?:^|[;\s])position\s*:\s*(relative|absolute|fixed|sticky)\b/.test(corpo!)) continue;
      const s = seletor!.trim();
      if (!(s in ROLAGEM_SEM_POSICAO)) faltando.push(`${f}: ${s}`);
    }
  }
  assert.deepEqual(faltando, []);
  for (const [s, motivo] of Object.entries(ROLAGEM_SEM_POSICAO)) assert.ok(motivo.length > 10, s);
});
