// Nenhum comando que o app monta para o git força, pula as checagens do projeto, desfaz à força, limpa, apaga ramo ou reescreve
// o histórico. Confere cada lista que GIT monta (com valores de amostra) e o código do git do app, que só pode montar listas por GIT.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ARGS_GLOBAIS, GIT, PROIBIDOS, permitido } from '../src/main/git/comandos.ts';
import type { NomeComando } from '../src/main/git/comandos.ts';
import { ambienteGit } from '../src/main/git/executor.ts';

const NAO_PODEM = ['--force', '-f', '--force-with-lease', '--force-if-includes', '--no-verify', '-n', '--hard', 'clean', 'reset', 'rebase', '--rebase',
  '-D', '--delete', '-d', '--amend', 'filter-branch', 'checkout', 'restore', 'stash', 'branch', 'update-ref'];

/** Valores de amostra de cada comando: um comando novo sem amostra não passa no typecheck. */
const VALORES: Record<NomeComando, unknown[]> = {
  raiz: [], temCommit: [], juntando: [], mensagemDaJuncao: [], status: [], statusRepo: [], remotos: [], ramos: [], recentes: [],
  validarRamo: ['feature/desconto'], diferenca: [['src/a.ts', '[x].ts']], buscar: [], puxar: [], puxarJuntando: [],
  baixar: [], avancar: ['0123456789abcdef0123456789abcdef01234567'], juntarBaixado: ['C:/tmp/msg', '0123456789abcdef0123456789abcdef01234567'],
  mensagemDoPuxar: ['C:/tmp/chegou'], ondeEsta: [], ondeBaixou: [], opcoesDoPuxar: [], conflitosNoIndice: [], soDeUm: ['HEAD', 'origin/main'],
  enviar: ['origin', 'main', 'refs/heads/main'], publicar: ['origin', 'feature/desconto'], adicionar: ['C:/tmp/lista'], commit: ['C:/tmp/msg', 'C:/tmp/lista'],
  trocar: ['main'], trocarParaRemoto: ['origin/x'], criar: ['feature/x'], juntar: ['refs/heads/feature/desconto', "Merge branch 'feature/desconto'"],
  desfazerJuncao: [], concluirJuncao: [], conferirIndice: [], ficarCom: ['theirs', 'img.bin'], marcarResolvido: ['src/a.ts'], apagar: ['src/a.ts'],
  arvore: ['0123456789abcdef0123456789abcdef01234567'],
};
/** As duas exceções da guarda, cada uma num formato só (ver o teste delas). */
const FORMATO_EXATO: readonly string[] = ['ficarCom', 'apagar'];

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
    for (const a of comCaminhos.slice(FORMATO_EXATO.includes(nome) ? ARGS_GLOBAIS.length + 1 : 0, ate)) {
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

test('checkout e rm só para escolher o lado de um conflito: um arquivo, depois de "--", e nada mais', () => {
  const aceitas = [
    ['checkout', '--ours', '--', 'img.bin'], ['checkout', '--theirs', '--', 'pasta/a b.bin'], ['checkout', '--theirs', '--', '--force'],
    ['rm', '--quiet', '--', 'src/a.ts'], [...ARGS_GLOBAIS, 'checkout', '--ours', '--', 'x'], [...ARGS_GLOBAIS, 'rm', '--quiet', '--', 'x'],
  ];
  for (const a of aceitas) assert.equal(permitido(a), true, a.join(' '));
  const recusadas = [
    ['checkout', '--', '.'], ['checkout', 'main'], ['checkout', '-b', 'x'], ['checkout', '--ours', 'img.bin'], ['checkout', '--ours', '--'],
    ['checkout', '--ours', '--', 'a', 'b'], ['checkout', '--theirs', '--', '.'], ['checkout', '--theirs', '--', ''], ['checkout', '-f', '--ours', '--', 'x'],
    ['checkout', '--ours', '--theirs', '--', 'x'], ['checkout', '--ours', '-f', '--', 'x'], ['checkout', '--merge', '--', 'x'], ['checkout', '.'],
    ['rm', '--', 'x'], ['rm', '-r', '--quiet', '--', 'x'], ['rm', '--cached', '--', 'x'], ['rm', '-rf', '--', 'x'], ['rm', '--quiet', 'x'],
    ['rm', '--quiet', '--', 'x', 'y'], ['rm', '--quiet', '--', '.'], ['rm', '--quiet', '-r', '--', 'x'], ['rm', '--quiet', '--', 'a/..'],
    ['-c', 'x=y', 'checkout', '--', 'x'],
  ];
  for (const r of recusadas) assert.equal(permitido(r), false, r.join(' '));
  assert.deepEqual(GIT.ficarCom('ours', 'a.bin'), ['checkout', '--ours', '--', 'a.bin']);
  assert.deepEqual(GIT.ficarCom('theirs', 'a.bin'), ['checkout', '--theirs', '--', 'a.bin']);
  assert.deepEqual(GIT.apagar('a.ts'), ['rm', '--quiet', '--', 'a.ts']);
  assert.deepEqual(GIT.marcarResolvido('a.ts'), ['add', '--', 'a.ts']);
});

test('nomes de ramo depois de --end-of-options; juntar pelo nome completo; enviar o ramo daqui pelo nome', () => {
  assert.deepEqual(GIT.trocar('main'), ['switch', '--no-guess', '--end-of-options', 'main']);
  assert.deepEqual(GIT.trocarParaRemoto('origin/x'), ['switch', '--track', '--end-of-options', 'origin/x']);
  assert.deepEqual(GIT.criar('feature/x'), ['switch', '--create=feature/x']);
  assert.deepEqual(GIT.juntar('refs/heads/feat', "Merge branch 'feat'"), ['merge', '--no-edit', '-m', "Merge branch 'feat'", '--end-of-options', 'refs/heads/feat']);
  assert.deepEqual(GIT.enviar('origin', 'feat', 'refs/heads/feat'), ['push', '--', 'origin', 'refs/heads/feat:refs/heads/feat']);
  // --no-relative: com diff.relative=true na configuração da pessoa, o git conferiria só a pasta do projeto.
  assert.deepEqual(GIT.conferirIndice(), ['diff', '--cached', '--check', '--no-relative', '--no-color', '--no-ext-diff']);
});

test('ls-tree só num formato: todos os nomes de um commit, pelo hash, do repositório inteiro (-r é proibido em qualquer outro comando)', () => {
  const h = '0123456789abcdef0123456789abcdef01234567';
  const h256 = `${h}${'a'.repeat(24)}`;
  assert.deepEqual(GIT.arvore(h), ['ls-tree', '-r', '-z', '--name-only', '--full-tree', h]);
  for (const a of [GIT.arvore(h), GIT.arvore(h256), [...ARGS_GLOBAIS, ...GIT.arvore(h)]]) assert.equal(permitido(a), true, a.join(' '));
  const base = ['ls-tree', '-r', '-z', '--name-only', '--full-tree'];
  const recusadas = [
    [...base, 'HEAD'], [...base, 'main'], [...base, h, 'x'], [...base, '--', h], [...base, h.slice(1)], [...base, `${h}0`], [...base, h.toUpperCase()],
    ['ls-tree', '-r', h], ['ls-tree', '-z', '--name-only', '--full-tree', h], ['ls-tree', '-r', '-z', '--name-only', '--full-tree', '-d', h], ['pull', '-r'],
  ];
  for (const r of recusadas) assert.equal(permitido(r), false, r.join(' '));
});

test('config só num formato, que lê os nomes das opções do puxar: nunca grava nem lê outra', () => {
  const certo = GIT.opcoesDoPuxar();
  for (const a of [certo, [...ARGS_GLOBAIS, ...certo]]) assert.equal(permitido(a), true, a.join(' '));
  const recusadas = [['config'], ['config', 'user.name', 'x'], ['config', '--unset', 'pull.rebase'], ['config', '--list'], certo.slice(0, 3), [...certo, '--global'],
    ['config', '--global', ...certo.slice(1)], [...certo.slice(0, 3), '.*'], ['config', '--edit']];
  for (const r of recusadas) assert.equal(permitido(r), false, r.join(' '));
});

test('o ambiente do git: sem as variáveis que apontam para outro repositório, sem editor nem pergunta, mensagens em inglês', () => {
  const de = {
    PATH: 'C:/bin', GIT_DIR: 'C:/outro/.git', git_work_tree: 'C:/outro', GIT_INDEX_FILE: 'x', GIT_COMMON_DIR: 'y', GIT_OBJECT_DIRECTORY: 'z',
    GIT_ALTERNATE_OBJECT_DIRECTORIES: 'w', GIT_NAMESPACE: 'n', GIT_PREFIX: 'p', LC_ALL: 'pt_BR.UTF-8', GIT_EDITOR: 'code --wait', GIT_TERMINAL_PROMPT: '1',
    GIT_CONFIG_GLOBAL: 'C:/cfg', GIT_CEILING_DIRECTORIES: 'C:/tmp',
  };
  assert.deepEqual(ambienteGit(de), {
    PATH: 'C:/bin', GIT_CONFIG_GLOBAL: 'C:/cfg', GIT_CEILING_DIRECTORIES: 'C:/tmp',
    GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C', LANGUAGE: 'C', GIT_EDITOR: 'true',
  });
});

test('o código do git do app só monta comandos por GIT e não escreve opção proibida', () => {
  const raiz = fileURLToPath(new URL('../src/main/git/', import.meta.url));
  const arquivos = readdirSync(raiz).filter((f) => f.endsWith('.ts') && f !== 'comandos.ts');
  assert.ok(arquivos.includes('servico.ts'));
  for (const f of arquivos) {
    const texto = readFileSync(raiz + f, 'utf8');
    for (const m of texto.matchAll(/(['"`])(--[a-z-]+|-[a-zA-Z])\1/g)) assert.ok(!NAO_PODEM.includes(m[2]!), `${f}: ${m[2]}`);
    // Toda chamada ao git passa uma lista de GIT.
    for (const m of texto.matchAll(/\bgit\(\s*([^,)]+)/g)) assert.match(m[1]!.trim(), /^(GIT\.|args\b|comando\b)/, `${f}: git(${m[1]})`);
    // e quem a recebe de outra função, também
    for (const m of texto.matchAll(/\b(?:pelaRede\(c, '\w+', |juntarOQueChegou\()([^,)]+)/g)) assert.match(m[1]!, /^GIT\./, `${f}: ${m[0]}`);
  }
});
