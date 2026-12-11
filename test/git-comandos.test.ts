// Nenhum comando que o app monta para o git força, pula as checagens do projeto, desfaz à força, limpa, apaga ramo ou reescreve
// o histórico. Confere cada lista que GIT monta (com valores de amostra) e o código do git do app, que só pode montar listas por GIT.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ARGS_GLOBAIS, GIT, PROIBIDOS, permitido } from '../src/main/git/comandos.ts';
import type { NomeComando } from '../src/main/git/comandos.ts';

const NAO_PODEM = ['--force', '-f', '--force-with-lease', '--force-if-includes', '--no-verify', '-n', '--hard', 'clean', 'reset', 'rebase', '--rebase',
  '-D', '--delete', '-d', '--amend', 'filter-branch', 'checkout', 'restore', 'stash', 'branch', 'update-ref'];

/** Valores de amostra de cada comando: um comando novo sem amostra não passa no typecheck. */
const VALORES: Record<NomeComando, unknown[]> = {
  raiz: [], temCommit: [], juntando: [], mensagemDaJuncao: [], status: [], statusRepo: [], remotos: [], ramos: [], recentes: [],
  validarRamo: ['feature/desconto'], diferenca: [['src/a.ts', '[x].ts']], buscar: [], puxar: [], puxarJuntando: [],
  enviar: ['origin', 'refs/heads/main'], publicar: ['origin', 'feature/desconto'], adicionar: ['C:/tmp/lista'], commit: ['C:/tmp/msg', 'C:/tmp/lista'],
  trocar: ['main'], trocarParaRemoto: ['origin/x'], criar: ['feature/x'], juntar: ['feature/desconto'], desfazerJuncao: [], concluirJuncao: [],
};

/** Cada comando de GIT, chamado com os valores que ele pede. */
function todas(): [string, string[]][] {
  return (Object.keys(GIT) as NomeComando[]).map((nome) => [nome, (GIT[nome] as (...a: unknown[]) => string[])(...VALORES[nome])]);
}

test('nenhuma lista que o app monta tem opção ou comando proibido, e todas passam na guarda', () => {
  const listas = todas();
  assert.ok(listas.length >= 20, `só ${listas.length} comandos?`);
  for (const [nome, args] of listas) {
    const comCaminhos = [...ARGS_GLOBAIS, ...args];
    const ate = comCaminhos.includes('--') ? comCaminhos.indexOf('--') : comCaminhos.length;
    for (const a of comCaminhos.slice(0, ate)) {
      assert.ok(!NAO_PODEM.includes(a), `${nome}: ${a}`);
      assert.doesNotMatch(a, /^--(force|no-verify|hard|delete|mirror|amend)|^--rebase(=|$)/, `${nome}: ${a}`);
    }
    assert.ok(permitido(args), `${nome}: ${args.join(' ')}`);
  }
  // A lista do teste e a do app dizem o mesmo.
  for (const p of NAO_PODEM) assert.ok(PROIBIDOS.includes(p), p);
});

test('a guarda recusa o proibido, mesmo que alguém o monte à mão', () => {
  const recusadas = [
    ['push', '--force', '--', 'origin', 'HEAD:refs/heads/main'], ['push', '-f'], ['push', '--force-with-lease'], ['push', '--force-with-lease=main'],
    ['push', '--', 'origin', '+HEAD:refs/heads/main'], ['push', '--', 'origin', ':refs/heads/main'], ['push', '--delete', 'origin', 'x'],
    ['commit', '--no-verify', '-m', 'x'], ['commit', '-n'], ['commit', '--amend'], ['merge', '--no-verify', 'x'], ['pull', '--rebase'], ['pull', '--rebase=merges'],
    ['reset', '--hard'], ['clean', '-fdx'], ['branch', '-D', 'x'], ['rebase', 'main'], ['checkout', '--', '.'], ['restore', '.'], ['stash'],
    ['filter-branch'], ['switch', '--discard-changes', 'x'], ['switch', '-f', 'x'], ['gc'], [], ['-c', 'x=y'], ['--', 'status'],
  ];
  for (const r of recusadas) assert.equal(permitido(r), false, r.join(' '));
  assert.equal(permitido(['-c', 'core.hooksPath=x', 'status']), true, 'opções antes do comando não enganam a guarda');
  assert.equal(permitido(['-c', 'reset', 'status']), true);
  // Depois de "--" vêm caminhos: um arquivo chamado "--force" ou "reset" pode ir para o commit.
  assert.equal(permitido(['add', '--all', '--', '--force', 'reset']), true);
});

test('o código do git do app só monta comandos por GIT e não escreve opção proibida', () => {
  const raiz = fileURLToPath(new URL('../src/main/git/', import.meta.url));
  const arquivos = readdirSync(raiz).filter((f) => f.endsWith('.ts') && f !== 'comandos.ts');
  assert.ok(arquivos.includes('servico.ts'));
  for (const f of arquivos) {
    const texto = readFileSync(raiz + f, 'utf8');
    for (const m of texto.matchAll(/(['"`])(--[a-z-]+|-[a-zA-Z])\1/g)) assert.ok(!NAO_PODEM.includes(m[2]!), `${f}: ${m[2]}`);
    // Toda chamada ao git passa uma lista de GIT.
    for (const m of texto.matchAll(/\bgit\(\s*([^,)]+)/g)) assert.match(m[1]!.trim(), /^(GIT\.|args\b)/, `${f}: git(${m[1]})`);
  }
});
