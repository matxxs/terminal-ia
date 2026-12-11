// O nome que o usuário vê nunca leva "v2": a pasta de dados (terminal-ia-v2) é a única menção permitida.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NOME_VISIVEL } from '../src/shared/marca.ts';

const ler = (p: string): string => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const PASTA_DE_DADOS = /terminal-ia-v2/g;
const NOME_COM_V2 = /Terminal\s*IA\s*v\s*2|\bv2\b/i;

function semPastaDeDados(texto: string): string {
  return texto.replace(PASTA_DE_DADOS, '');
}

test('o nome visível do app não leva v2', () => {
  assert.equal(NOME_VISIVEL, 'Terminal IA');
});

test('index.html, textos do renderer e do instalador não mostram v2 ao usuário', () => {
  const html = ler('src/renderer/index.html');
  assert.doesNotMatch(semPastaDeDados(html), NOME_COM_V2);
  // textos de tela montados no renderer (título da falha ao iniciar etc.)
  for (const arq of ['src/renderer/app.ts', 'src/shared/marca.ts']) {
    const textoLiteral = [...ler(arq).matchAll(/'([^'\n]*)'|"([^"\n]*)"/g)].map((m) => m[1] ?? m[2] ?? '');
    for (const t of textoLiteral) assert.doesNotMatch(semPastaDeDados(t), /Terminal\s*IA\s*v\s*2/i, `${arq}: ${t}`);
  }
  // instalador: só os textos entre aspas; a pasta de dados é a exceção
  const nsh = ler('build/installer.nsh');
  for (const m of nsh.matchAll(/"([^"\n]*)"/g)) assert.doesNotMatch(semPastaDeDados(m[1]!), NOME_COM_V2, m[1]);
  assert.doesNotMatch(semPastaDeDados(ler('README.md')), /Terminal IA v2/i);
});
