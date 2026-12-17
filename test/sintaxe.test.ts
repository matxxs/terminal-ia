import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LINGUAGENS, colorir, linguagemDoArquivo, type Pedaco } from '../src/renderer/arquivos/sintaxe.ts';

/** Cada pedaço com classe vira classe(texto): fácil de ler no teste. */
const ver = (linhas: Pedaco[][]): string[] => linhas.map((l) => l.map(([c, t]) => (c ? `${c}(${t})` : t)).join(''));
function cores(arquivo: string, texto: string): string[] {
  const ling = linguagemDoArquivo(arquivo);
  assert.ok(ling, arquivo);
  return ver(colorir(texto.split('\n'), ling));
}

test('linguagem pelo nome ou pela extensão, sem diferenciar maiúsculas; o resto fica sem cor', () => {
  const nomes: [string, string | null][] = [
    ['uPedido.pas', 'Pascal'], ['Vendas.DPR', 'Pascal'], ['pacote.dpk', 'Pascal'], ['defs.inc', 'Pascal'],
    ['uPedido.dfm', 'Formulário Delphi'], ['tela.fmx', 'Formulário Delphi'], ['a.sql', 'SQL'], ['A.java', 'Java'],
    ['a.ts', 'TypeScript'], ['a.mjs', 'JavaScript'], ['a.py', 'Python'], ['a.cs', 'C#'], ['a.go', 'Go'], ['a.json', 'JSON'],
    ['a.xml', 'XML'], ['Vendas.dproj', 'XML'], ['a.html', 'HTML'], ['a.css', 'CSS'], ['LEIA.md', 'Markdown'], ['a.yml', 'YAML'],
    ['a.ps1', 'PowerShell'], ['a.bat', 'Lote do Windows'], ['a.cmd', 'Lote do Windows'],
    ['a.c', 'C'], ['a.H', 'C'], ['a.cpp', 'C++'], ['a.hpp', 'C++'], ['a.kt', 'Kotlin'], ['a.rs', 'Rust'], ['a.php', 'PHP'],
    ['a.rb', 'Ruby'], ['Gemfile', 'Ruby'], ['a.dart', 'Dart'], ['a.swift', 'Swift'], ['a.sh', 'Shell'], ['.bashrc', 'Shell'],
    ['a.ini', 'Configuração'], ['a.cfg', 'Configuração'], ['nginx.conf', 'Configuração'], ['a.properties', 'Configuração'],
    ['Cargo.toml', 'Configuração'], ['.env', 'Configuração'], ['.env.local', 'Configuração'], ['Dockerfile', 'Dockerfile'],
    ['Dockerfile.dev', 'Dockerfile'], ['Makefile', 'Makefile'], ['GNUmakefile', 'Makefile'], ['Vendas.groupproj', 'XML'],
    ['App.vue', 'HTML'], ['a.svelte', 'HTML'], ['Index.razor', 'HTML'], ['_Layout.cshtml', 'HTML'],
    ['notas.txt', null], ['LEIAME', null], ['a.constructor', null], ['.gitignore', null], ['a.toString', null],
  ];
  for (const [n, nome] of nomes) assert.equal(linguagemDoArquivo(n)?.nome ?? null, nome, n);
  assert.deepEqual(ver(colorir(['begin', ''], null)), ['begin', '']);
});

test('Pascal: palavras-chave sem diferenciar maiúsculas, tipos T e I, comentários { }, (* *) e //, aspa dobrada, #13 e $FF', () => {
  assert.deepEqual(cores('u.pas', [
    'unit uPedido;',
    'function TPedido.Total(const AItem: IItem): Currency; // soma',
    '  S := \'It\'\'s\' + #13#10 + IntToStr($FF + 1.5e3);',
    '  { comentário',
    '    de duas linhas } x := 1; (* outro *) Result := nil;',
    'END.',
  ].join('\n')), [
    'k(unit) uPedido;',
    'k(function) t(TPedido).Total(k(const) AItem: t(IItem)): t(Currency); c(// soma)',
    '  S := s(\'It\'\'s\') + s(#13#10) + IntToStr(n($FF) + n(1.5e3));',
    '  c({ comentário)',
    'c(    de duas linhas }) x := n(1); c((* outro *)) Result := k(nil);',
    'k(END).',
  ]);
  // TODO e ID não são tipos (só maiúsculas); "TPedido" dentro do texto não é tipo
  assert.deepEqual(cores('u.pas', "ID := 'TPedido';"), ["ID := s('TPedido');"]);
});

test('Formulário Delphi (.dfm): object, propriedades, textos e números', () => {
  assert.deepEqual(cores('u.dfm', "object FPedido: TFPedido\n  Caption = 'Pedido #1'\n  Width = 640\nend"),
    ['k(object) FPedido: t(TFPedido)', "  Caption = s('Pedido #1')", '  Width = n(640)', 'k(end)']);
});

test('SQL: -- e /* */, texto com aspa dobrada em várias linhas, palavras sem diferenciar maiúsculas e tipos', () => {
  assert.deepEqual(cores('a.sql', [
    'SELECT p.id, \'D\'\'Ávila\' -- nome',
    'from pedidos p /* só os',
    'abertos */ where p.total > 10.5 and p.obs = \'linha 1',
    'linha 2\';',
    'create table x (id number(10), nome varchar2(60));',
  ].join('\n')), [
    'k(SELECT) p.id, s(\'D\'\'Ávila\') c(-- nome)',
    'k(from) pedidos p c(/* só os)',
    'c(abertos */) k(where) p.total > n(10.5) k(and) p.obs = s(\'linha 1)',
    's(linha 2\');',
    'k(create) k(table) x (id t(number)(n(10)), nome t(varchar2)(n(60)));',
  ]);
});

test('Java, C# e Go: textos com aspas escapadas, comentários de bloco, números e tipos', () => {
  assert.deepEqual(cores('A.java', 'public class Pedido { /* x */ String s = "diz \\"oi\\""; int n = 0x1F; } // fim'),
    ['k(public) k(class) t(Pedido) { c(/* x */) t(String) s = s("diz \\"oi\\""); t(int) n = n(0x1F); } c(// fim)']);
  assert.deepEqual(cores('a.cs', 'var p = @"C:\\pasta ""x"""; decimal v = 1.5m; return null;'),
    ['k(var) p = s(@"C:\\pasta ""x"""); t(decimal) v = n(1.5m); k(return) k(null);']);
  assert.deepEqual(cores('a.go', 'func soma(a int) error {\n\treturn fmt.Errorf(`x\ny`)\n}'),
    ['k(func) soma(a t(int)) t(error) {', '\tk(return) fmt.Errorf(s(`x)', 's(y`))', '}']);
});

test('TypeScript e JavaScript: template de várias linhas, palavras e tipos', () => {
  assert.deepEqual(cores('a.ts', "export interface Pedido { total: number }\nconst t = `a ${x}\nb`; // ok\nlet s = 'it\\'s';"),
    ['k(export) k(interface) t(Pedido) { total: t(number) }', 'k(const) t = s(`a ${x})', 's(b`); c(// ok)', "k(let) s = s('it\\'s');"]);
  assert.deepEqual(cores('a.js', 'if (a === 1e3) { await f(); }'), ['k(if) (a === n(1e3)) { k(await) f(); }']);
});

test('Python: # comentário, texto de três aspas em várias linhas, decorador e palavras', () => {
  assert.deepEqual(cores('a.py', '@dataclass\nclass Pedido:\n    """Doc\n    fim"""\n    def total(self) -> int:  # soma\n        return None'),
    ['t(@dataclass)', 'k(class) t(Pedido):', '    s("""Doc)', 's(    fim""")', '    k(def) total(self) -> t(int):  c(# soma)', '        k(return) k(None)']);
});

test('JSON: chaves, textos, números e true/false/null', () => {
  assert.deepEqual(cores('a.json', '{ "nome": "Ação \\"x\\"", "n": -1.5, "ok": true, "v": null }'),
    ['{ t("nome"): s("Ação \\"x\\""), t("n"): n(-1.5), t("ok"): k(true), t("v"): k(null) }']);
});

test('XML e HTML: marcas, atributos, valores, comentários de várias linhas e entidades', () => {
  assert.deepEqual(cores('a.xml', '<?xml version="1.0"?>\n<Projeto Nome=\'Vendas\'>&amp; <!-- nota\nfim --></Projeto>'),
    ['k(<?xml) t(version)=s("1.0")k(?>)', "k(<Projeto) t(Nome)=s('Vendas')k(>)n(&amp;) c(<!-- nota)", 'c(fim -->)k(</Projeto>)']);
  assert.deepEqual(cores('a.html', '<a href="x"\n  class="y">texto</a>'),
    ['k(<a) t(href)=s("x")', '  t(class)=s("y")k(>)textok(</a>)']);
});

test('CSS: propriedades, valores com unidade, cores, @regras e comentários', () => {
  assert.deepEqual(cores('a.css', '@media (max-width: 900px) {\n  .tt-barra { color: #a5adff; }\n  margin: 0 4px !important; /* x */\n}'),
    ['k(@media) (max-width: n(900px)) {', '  .tt-barra { color: n(#a5adff); }', '  t(margin): n(0) n(4px) k(!important); c(/* x */)', '}']);
});

test('Markdown: títulos, citações, listas, código em linha e blocos', () => {
  assert.deepEqual(cores('a.md', '# Título\n> citação\n- item com `código`\n```sql\nselect 1\n```\nfim'),
    ['k(# Título)', 'c(> citação)', 'n(-) item com s(`código`)', 's(```sql)', 's(select 1)', 's(```)', 'fim']);
});

test('YAML: chaves, comentários, textos, números e listas', () => {
  assert.deepEqual(cores('a.yml', '---\nnome: "Vendas" # app\nversao: 2\nitens:\n  - ativo: true\n  - url: http://x#y'),
    ['k(---)', 't(nome): s("Vendas") c(# app)', 't(versao): n(2)', 't(itens):', '  - t(ativo): k(true)', '  - t(url): http://x#y']);
});

test('PowerShell e lote do Windows: variáveis, operadores, comentários e rótulos', () => {
  assert.deepEqual(cores('a.ps1', '$total = Get-ChildItem -Path "C:\\x" | Where-Object { $_.Length -gt 10 } # soma\n<# bloco\nfim #>'),
    ['t($total) = Get-ChildItem -Path s("C:\\x") | Where-Object { t($_).Length k(-gt) n(10) } c(# soma)', 'c(<# bloco)', 'c(fim #>)']);
  assert.deepEqual(cores('a.bat', '@echo off\nREM comentário\n:inicio\nset PASTA=%~dp0\nif exist "%PASTA%x" goto inicio\n:: outro'),
    ['@k(echo) k(off)', 'c(REM comentário)', 'k(:inicio)', 'k(set) PASTA=t(%~dp0)', 'k(if) k(exist) s("%PASTA%x") k(goto) inicio', 'c(:: outro)']);
});

test('o que continua na linha seguinte: até o fecho de verdade, com a aspa protegida ou dobrada; e só o que pode continuar', () => {
  assert.deepEqual(cores('a.ts', '/* a\nb\nc */ let x'), ['c(/* a)', 'c(b)', 'c(c */) k(let) x']);
  assert.deepEqual(cores('a.py', 's = """a\nb \\""" c\nd""" + 1'), ['s = s("""a)', 's(b \\""" c)', 's(d""") + n(1)']);
  assert.deepEqual(cores('a.sql', "x = 'a\nIt''s b' + 1"), ["x = s('a)", "s(It''s b') + n(1)"]);
  assert.deepEqual(cores('a.ts', "'abc\nlet x"), ["s('abc)", 'k(let) x'], 'aspa que não fecha vale só até o fim da linha');
  assert.deepEqual(cores('a.ts', '/*/ x */ y'), ['c(/*/ x */) y'], 'a barra do /* não é a do */');
  assert.deepEqual(cores('a.c', '/* a\nb */ #include <x>'), ['c(/* a)', 'c(b */) #include <x>'], 'depois do comentário, não é mais o começo da linha');
});

test('o que é especial na linguagem vale antes das aspas, e o número colado numa palavra não é número', () => {
  assert.deepEqual(cores('a.ini', '"nome" = 1'), ['t("nome") = n(1)']);
  assert.deepEqual(cores('a.ts', '$1 + 1'), ['$1 + n(1)']);
});

test('XML: CDATA, também em várias linhas; Markdown: cerca menor não fecha a maior, crase sem par e lista com recuo', () => {
  assert.deepEqual(cores('a.xml', '<a><![CDATA[ x < y ]]>z</a>'), ['k(<a>)s(<![CDATA[ x < y ]]>)zk(</a>)']);
  assert.deepEqual(cores('a.xml', '<![CDATA[ x -->\n]] > " ]]>z'), ['s(<![CDATA[ x -->)', 's(]] > " ]]>)z']);
  assert.deepEqual(cores('a.md', '````\n```\nx\n````\nfim'), ['s(````)', 's(```)', 's(x)', 's(````)', 'fim']);
  assert.deepEqual(cores('a.md', 'a ` b\n  - c'), ['a ` b', '  n(-) c']);
});

test('nenhum texto se perde: os pedaços somam a linha, em todas as linguagens, mesmo com o que não fecha', () => {
  const amostra = ['{ (* "\'', "'It''s", '/* `"""', '<!-- <a b="', '#13 $x %y% @z', '-- \\" \\', "'a ''' [s] k=v", '    ', ''];
  const arquivos = ['a.pas', 'a.dfm', 'a.sql', 'a.java', 'a.ts', 'a.js', 'a.py', 'a.cs', 'a.go', 'a.c', 'a.cpp', 'a.kt', 'a.rs', 'a.php',
    'a.rb', 'a.dart', 'a.swift', 'a.json', 'a.xml', 'a.html', 'a.css', 'a.md', 'a.yml', 'a.ps1', 'a.bat', 'a.sh', 'a.ini', 'Dockerfile', 'Makefile'];
  assert.deepEqual([...new Set(arquivos.map((n) => linguagemDoArquivo(n)!.nome))].sort(), [...LINGUAGENS].sort(), 'toda linguagem da tabela');
  for (const n of arquivos) {
    const p = colorir(amostra, linguagemDoArquivo(n));
    assert.deepEqual(p.map((l) => l.map(([, t]) => t).join('')), amostra, n);
    assert.ok(p.every((l) => l.every(([, t]) => t.length > 0)), n);
  }
});

test('desempenho: 20 mil linhas de Pascal em menos de 400 ms', () => {
  const linhas = Array.from({ length: 20_000 }, (_v, i) => `  Result := Result + TItem(FItens[${i}]).Valor; // soma 'x' { y }`);
  // a melhor de 3: com os outros testes rodando juntos, uma volta pode pegar a máquina ocupada
  let melhor = Infinity;
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    colorir(linhas, linguagemDoArquivo('a.pas'));
    melhor = Math.min(melhor, performance.now() - t0);
  }
  assert.ok(melhor < 400, `${melhor} ms`);
});

test('sem extensão conhecida: a primeira linha "#!" diz a linguagem', () => {
  const casos: [string, string, string | null][] = [
    ['deploy', '#!/bin/bash', 'Shell'], ['rodar', '#!/usr/bin/env python3', 'Python'], ['x', '#!/usr/bin/env -S node --flag', 'JavaScript'],
    ['tarefa', '#! /usr/bin/ruby', 'Ruby'], ['a.txt', '#!/bin/sh', 'Shell'], ['sem', '#!/usr/bin/perl', null], ['nada', 'texto', null],
    ['a.py', '#!/bin/bash', 'Python'],
  ];
  for (const [n, primeira, nome] of casos) assert.equal(linguagemDoArquivo(n, primeira)?.nome ?? null, nome, `${n} ${primeira}`);
});

test('C e C++: diretivas, comentários, textos, números e tipos', () => {
  assert.deepEqual(cores('a.c', '#include <stdio.h>\nint main(void) { /* x */ printf("oi\\n"); return 0x1F; } // fim'),
    ['k(#include) <stdio.h>', 't(int) main(t(void)) { c(/* x */) printf(s("oi\\n")); k(return) n(0x1F); } c(// fim)']);
  assert.deepEqual(cores('a.cpp', 'namespace app { class Pedido : public Base { bool ok = nullptr; }; }'),
    ['k(namespace) app { k(class) t(Pedido) : k(public) t(Base) { t(bool) ok = k(nullptr); }; }']);
});

test('Kotlin, Rust, Dart e Swift: palavras, tipos, textos de várias linhas e comentários', () => {
  assert.deepEqual(cores('a.kt', 'fun total(p: Pedido): Int { val s = """a\nb"""; return 1 } // x'),
    ['k(fun) total(p: t(Pedido)): t(Int) { k(val) s = s("""a)', 's(b"""); k(return) n(1) } c(// x)']);
  assert.deepEqual(cores('a.rs', "fn soma<'a>(x: &'a str) -> u32 { let c = 'x'; 42 } /* fim */"),
    ["k(fn) soma<t('a)>(x: &t('a) t(str)) -> t(u32) { k(let) c = s('x'); n(42) } c(/* fim */)"]);
  assert.deepEqual(cores('a.dart', "final nome = '''um\ndois'''; int n = 3; // x"),
    ["k(final) nome = s('''um)", "s(dois'''); t(int) n = n(3); c(// x)"]);
  assert.deepEqual(cores('a.swift', 'let p: String = "a" // x\nguard ok else { return nil }'),
    ['k(let) p: t(String) = s("a") c(// x)', 'k(guard) ok k(else) { k(return) k(nil) }']);
});

test('PHP e Ruby: variáveis, símbolos e comentários', () => {
  assert.deepEqual(cores('a.php', '<?php\n$total = 0; // soma\nfunction Soma($a) { return NULL; } # fim\n?>'),
    ['k(<?php)', 't($total) = n(0); c(// soma)', 'k(function) t(Soma)(t($a)) { k(return) k(NULL); } c(# fim)', 'k(?>)']);
  assert.deepEqual(cores('a.rb', "class Pedido\n  def total # soma\n    @itens.sum(:valor) || nil\n  end\nend"),
    ['k(class) t(Pedido)', '  k(def) total c(# soma)', '    t(@itens).sum(n(:valor)) || k(nil)', '  k(end)', 'k(end)']);
});

test('Shell: variáveis, textos, palavras e # só no começo de uma palavra', () => {
  assert.deepEqual(cores('a.sh', '#!/bin/bash\nif [ -n "$NOME" ]; then echo ${PASTA}/a#b; fi # fim'),
    ['c(#!/bin/bash)', 'k(if) [ -n s("$NOME") ]; k(then) k(echo) t(${PASTA})/a#b; k(fi) c(# fim)']);
});

test('INI, .properties, TOML e .env: seção, chave, valor e comentário', () => {
  assert.deepEqual(cores('a.ini', '[Banco]\n; conexão\nServidor=localhost\nPorta = 1521\nAtivo=true'),
    ['k([Banco])', 'c(; conexão)', 't(Servidor)=localhost', 't(Porta) = n(1521)', 't(Ativo)=k(true)']);
  assert.deepEqual(cores('Cargo.toml', '[package]\nname = "app" # nome\nversion = "0.1.0"'),
    ['k([package])', 't(name) = s("app") c(# nome)', 't(version) = s("0.1.0")']);
  assert.deepEqual(cores('.env', '# segredo não\nURL=http://x/#a\nexport PORTA=8080'),
    ['c(# segredo não)', 't(URL)=http://x/#a', 't(export PORTA)=n(8080)']);
  assert.deepEqual(cores('app.properties', '! nota\nservidor.porta: 8080'), ['c(! nota)', 't(servidor.porta): n(8080)']);
});

test('Dockerfile e Makefile: instruções, alvos, variáveis e comentários', () => {
  assert.deepEqual(cores('Dockerfile', '# base\nFROM node:22 AS build\nENV PASTA=/app\nRUN echo "$PASTA" && npm ci'),
    ['c(# base)', 'k(FROM) node:n(22) k(AS) build', 'k(ENV) PASTA=/app', 'k(RUN) echo s("$PASTA") && npm ci']);
  assert.deepEqual(cores('Makefile', 'CC = gcc # compilador\nbuild: main.o\n\t$(CC) -o app $^\nifeq ($(X),1)\nendif'),
    ['CC = gcc c(# compilador)', 'k(build): main.o', '\tt($(CC)) -o app t($^)', 'k(ifeq) (t($(X)),n(1))', 'k(endif)']);
});

test('Vue, Svelte, Razor e .cshtml como HTML; .dproj e .groupproj como XML', () => {
  assert.deepEqual(cores('App.vue', '<template><p class="x">{{ nome }}</p></template>'),
    ['k(<template><p) t(class)=s("x")k(>){{ nome }}k(</p></template>)']);
  assert.deepEqual(cores('Vendas.groupproj', '<Projects Include="Vendas.dproj"/>'), ['k(<Projects) t(Include)=s("Vendas.dproj")k(/>)']);
});
