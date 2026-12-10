// Linhas que o Claude Code 2.1.341 imprimiu de verdade, com as opções do Chat, contra uma API falsa neste computador (sem
// conta). Só caminhos, ids, horas e o endereço foram trocados. Em apoio/claude-real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { LeitorLinhas } from '../src/main/chat/linhas.ts';
import { interpretarLinha } from '../src/main/chat/protocolo.ts';
import { Montador } from '../src/main/chat/montador.ts';
import { ERRO_GENERICO, ERRO_LOGIN, ERRO_MODELO, ERRO_OCUPADO, ERRO_RECUSA, ERRO_SALDO, explicarErro } from '../src/main/chat/erros.ts';

const PASTA = new URL('./apoio/claude-real/', import.meta.url);

/** Uma resposta por pergunta do arquivo, com o texto que a tela monta só com os pedaços. */
function ler(nome: string) {
  const respostas: { m: Montador; tela: string; passos: string[]; voltas: number }[] = [];
  let r = { m: new Montador(), tela: '', passos: [] as string[], voltas: 0 };
  const leitor = new LeitorLinhas((linha) => {
    for (const i of interpretarLinha(linha)) {
      for (const x of r.m.receber(i)) {
        if (x.tipo === 'texto') {
          assert.ok(x.inicio <= r.tela.length, 'sem buraco');
          if (x.inicio < r.tela.length) r.voltas++;
          r.tela = r.tela.slice(0, x.inicio) + x.texto;
          if (r.passos.at(-1) !== 'texto') r.passos.push('texto');
        } else if (x.atividade) r.passos.push(x.atividade.tipo === 'pesquisando' ? `pesquisando ${x.atividade.termo ?? ''}`.trim() : x.atividade.tipo);
      }
      if (r.m.fim) {
        respostas.push(r);
        r = { m: new Montador(), tela: '', passos: [], voltas: 0 };
      }
    }
  });
  const bruto = readFileSync(new URL(`${nome}.jsonl`, PASTA));
  for (let i = 0; i < bruto.length; i += 1021) leitor.receber(bruto.subarray(i, i + 1021));
  leitor.terminar();
  for (const x of respostas) if (x.m.fim!.ok) assert.equal(x.tela, x.m.texto, 'os pedaços dão o texto final');
  return respostas;
}

test('real: raciocínio, acentos e emoji cortados entre pedaços, vários blocos', () => {
  const [r, ...resto] = ler('texto-e-raciocinio');
  assert.equal(resto.length, 0);
  assert.equal(r!.m.texto, 'Ação 👩‍💻 e coração. 🎉é\n\nSegundo bloco. Terceiro colado.');
  assert.deepEqual(r!.passos, ['texto', 'pensando', 'texto']);
  assert.equal(r!.m.fim!.ok, true);
  const longo = ler('raciocinio-longo')[0]!;
  assert.deepEqual([longo.m.texto, longo.m.fim!.ok], ['Pensei muito.', true]);
});

test('real: pesquisa na internet, uma, demorada e duas juntas', () => {
  const r = ler('pesquisa')[0]!;
  assert.equal(r.m.texto, 'Vou pesquisar.\n\nO café custa R$ 10. Fonte: https://exemplo.com/cafe');
  assert.deepEqual(r.passos, ['texto', 'pesquisando', 'pesquisando preço do café "hoje"', 'pensando', 'texto']);
  assert.deepEqual(ler('pesquisa-demorada')[0]!.passos, ['pesquisando', 'pesquisando lenta mesmo', 'pensando', 'texto']);
  const duas = ler('duas-pesquisas')[0]!;
  assert.deepEqual(duas.passos, ['pesquisando', 'pesquisando primeira', 'pesquisando', 'pesquisando segunda', 'pensando', 'texto']);
  assert.equal(duas.m.texto, 'Juntei as duas.');
});

test('real: ferramenta que não é a pesquisa é recusada pelo Claude Code e não aparece', () => {
  const bruto = readFileSync(new URL('ferramentas-recusadas.jsonl', PASTA), 'utf8');
  for (const nome of ['Read', 'Bash', 'Write', 'WebFetch', 'mcp__loja__apagar']) assert.ok(bruto.includes(`Error: No such tool available: ${nome}`), nome);
  const r = ler('ferramentas-recusadas')[0]!;
  assert.deepEqual([r.m.texto, r.passos], ['Não pude usar ferramentas.', ['texto']]);
});

test('real: parar no meio do texto e no meio da pesquisa mantém o que veio, e a pergunta seguinte é outra resposta', () => {
  const escrevendo = ler('parar-escrevendo');
  assert.match(escrevendo[0]!.m.texto, /^p0 p1 [^]* p\d+ $/);
  assert.equal(escrevendo[0]!.tela, escrevendo[0]!.m.texto);
  const pesquisando = ler('parar-pesquisando');
  assert.equal(pesquisando[0]!.m.texto, 'Vou ver.');
  for (const [a, b] of [escrevendo, pesquisando]) assert.deepEqual([a!.m.fim!.ok, b!.m.fim!.ok, b!.m.texto], [false, true, 'Resposta padrão.']);
});

test('real: conexão que cai no meio: o trecho sem fim é refeito, o bloco pronto fica', () => {
  const refeita = ler('queda-refeita')[0]!;
  assert.deepEqual([refeita.m.texto, refeita.voltas], ['CONTINUACAO', 1]);
  assert.deepEqual(refeita.passos, ['texto', 'pensando', 'texto'], 'enquanto tenta de novo, volta a "Pensando"');
  const continuada = ler('queda-continuada')[0]!;
  assert.deepEqual([continuada.m.texto, continuada.voltas], ['Bloco inteiro.\n\nCONTINUACAO', 1]);
  const semStream = ler('sobrecarga-sem-stream')[0]!;
  assert.deepEqual([semStream.m.texto, semStream.voltas], ['CONTINUACAO', 1]);
  const sempre = ler('queda-sempre')[0]!;
  assert.deepEqual([sempre.m.texto, explicarErro(sempre.m.fim!)], ['Use git reset', ERRO_GENERICO]);
});

test('real: resposta cortada pelo tamanho máximo continua sem quebrar a palavra', () => {
  assert.equal(ler('tamanho-maximo')[0]!.m.texto, 'Cortada pelo tamanho máximo.');
});

test('real: cada erro vira uma explicação em português', () => {
  for (const [nome, erro] of [['erro-401', ERRO_LOGIN], ['erro-saldo', ERRO_SALDO], ['erro-modelo', ERRO_MODELO], ['erro-429', ERRO_OCUPADO], ['erro-529', ERRO_OCUPADO],
    ['erro-500', ERRO_GENERICO], ['recusa', ERRO_RECUSA], ['servidor-calado', ERRO_GENERICO]] as const) {
    const r = ler(nome);
    assert.equal(r.length, 1, nome);
    assert.deepEqual([r[0]!.m.fim!.ok, explicarErro(r[0]!.m.fim!)], [false, erro], nome);
  }
});

test('real: sinal de vida é só o que vem da API', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  /** Em que linhas o sinal mudou, como "tipo da linha". */
  const sinais = (nome: string): string[] => {
    const m = new Montador();
    return readFileSync(new URL(`${nome}.jsonl`, PASTA), 'utf8').trim().split('\n').flatMap((l) => {
      t.mock.timers.setTime(Date.now() + 1);
      for (const i of interpretarLinha(l)) m.receber(i);
      const j = JSON.parse(l) as { type: string; subtype?: string; event?: { type?: string } };
      return m.ultimoSinal === Date.now() ? [j.event?.type ?? j.subtype ?? j.type] : [];
    });
  };
  assert.equal(sinais('raciocinio-longo').filter((x) => x === 'ping').length, 7, 'pensando calado, com a conexão viva');
  assert.deepEqual(sinais('servidor-calado').slice(0, 3), ['message_start', 'content_block_start', 'content_block_delta']);
  assert.ok(!sinais('servidor-calado').includes('ping'), 'o ping do pedido sem stream é inventado pelo Claude Code');
  assert.ok(!sinais('pesquisa-demorada').includes('tool_progress'), 'este também vem com o servidor mudo');
  assert.deepEqual(sinais('erro-500'), []);
});

test('real: sobrecarga no meio, e a resposta inteira 45 s depois; servidor que já estava calado não ganha esse prazo', (t) => {
  const r = ler('sobrecarga-demorada')[0]!;
  assert.deepEqual([r.m.texto, r.m.fim!.ok], ['Resposta inteira depois de 45 s.', true]);
  assert.deepEqual(r.passos, ['texto', 'pensando', 'texto']);
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  /** Se, no ping de fora da resposta, o Montador diz que é o pedido sem stream. `calado`: ms de silêncio antes da interrupção. */
  const semStream = (nome: string, calado: number): boolean[] => {
    const m = new Montador();
    const vistos: boolean[] = [];
    for (const l of readFileSync(new URL(`${nome}.jsonl`, PASTA), 'utf8').trim().split('\n')) {
      const tipo = (JSON.parse(l) as { event?: { type?: string } }).event?.type;
      if (tipo === 'message_stop') t.mock.timers.setTime(Date.now() + calado);
      if (tipo === 'ping') t.mock.timers.setTime(Date.now() + 30_000);
      for (const i of interpretarLinha(l)) m.receber(i);
      if (tipo === 'ping') vistos.push(m.semStream);
    }
    assert.equal(m.semStream, false, 'acaba com a resposta');
    return vistos;
  };
  assert.deepEqual(semStream('sobrecarga-demorada', 50), [true]);
  assert.deepEqual(semStream('sobrecarga-demorada', 30_000), [false]);
  assert.ok(semStream('raciocinio-longo', 50).every((x) => !x), 'ping dentro da resposta é outra coisa');
});

test('as linhas reais guardadas não têm caminho, conta, chave nem endereço deste computador', () => {
  const arquivos = readdirSync(PASTA);
  assert.equal(arquivos.length, 25);
  for (const f of arquivos) assert.doesNotMatch(readFileSync(new URL(f, PASTA), 'utf8'), /[a-z]:\\|users|appdata|sk-ant|127\.0\.0\.1|[0-9a-f]{8}-[0-9a-f]{4}-/i, f);
});

test('real: bloco de texto vazio e tentativa nova com o mesmo id não duplicam a resposta', () => {
  for (const [nome, texto] of [['bloco-vazio-antes', 'Oi tudo'], ['bloco-vazio-meio', 'Oi tudo bem?'], ['mesmo-id', 'Segunda']] as const) {
    assert.deepEqual(ler(nome).map((r) => [r.m.texto, r.m.fim!.ok]), [[texto, true]], nome);
  }
});
