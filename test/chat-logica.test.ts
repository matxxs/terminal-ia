import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  acaoDaTecla, acentoDepoisDaTecla, agruparPorDia, anuncioDoFim, avisoDoEnvio, estaNoFim, juntarRascunho, prepararPergunta,
  seguirDepoisDeRolar, situacaoDoEnvio, textoDaAtividade, tituloDaPergunta, validarTitulo, type TeclaCampo,
} from '../src/renderer/telas/chat-logica.ts';
import { MAX_PERGUNTA, MAX_TITULO_CONVERSA } from '../src/shared/chat.ts';
import { conferirTempo, cronometrar } from './apoio-tempo.ts';

const em = (...d: [number, number, number, number?, number?]): number => new Date(d[0], d[1] - 1, d[2], d[3] ?? 12, d[4] ?? 0).getTime();
const conversa = (id: string, atualizadaEm: number) => ({ id, atualizadaEm });
const grupos = (agora: number, ...c: ReturnType<typeof conversa>[]): [string, string][] =>
  agruparPorDia(c, agora).map((g) => [g.nome, g.conversas.map((x) => x.id).join()]);

test('histórico por dia do calendário, não por 24 horas: 00:01 é hoje, e 23:59 da véspera já é ontem', () => {
  const agora = em(2026, 12, 10, 0, 5);
  assert.deepEqual(grupos(agora, conversa('a', em(2026, 12, 10, 0, 1)), conversa('b', em(2026, 12, 9, 23, 59)), conversa('c', em(2026, 12, 9, 0, 0)),
    conversa('d', em(2026, 12, 8, 23, 59)), conversa('e', em(2026, 12, 3, 0, 0)), conversa('f', em(2026, 12, 2, 23, 59)), conversa('g', em(2020, 1, 1))),
  [['Hoje', 'a'], ['Ontem', 'b,c'], ['Últimos 7 dias', 'd,e'], ['Mais antigas', 'f,g']]);
});

test('histórico: ordena da mais recente para a mais antiga, sem grupo vazio; hora no futuro (relógio acertado) é hoje', () => {
  const agora = em(2026, 3, 1);
  assert.deepEqual(grupos(agora), []);
  assert.deepEqual(grupos(agora, conversa('velha', em(2025, 1, 1)), conversa('ontem', em(2026, 2, 28)), conversa('futuro', em(2026, 3, 4)), conversa('hoje', em(2026, 3, 1, 8))),
    [['Hoje', 'futuro,hoje'], ['Ontem', 'ontem'], ['Mais antigas', 'velha']]);
  const iguais = [conversa('x', agora), conversa('y', agora)];
  assert.deepEqual(grupos(agora, ...iguais), [['Hoje', 'x,y']]);
  assert.deepEqual(iguais.map((c) => c.id), ['x', 'y'], 'não mexe na lista recebida');
});

test('título provisório: primeira linha com texto, até 60 caracteres, sem partir emoji nem deixar caracteres invisíveis', () => {
  assert.equal(tituloDaPergunta('\n  \n  Como desfaço   o último commit?\nsegunda'), 'Como desfaço o último commit?');
  const longo = tituloDaPergunta('palavra '.repeat(20));
  assert.ok(Array.from(longo).length <= MAX_TITULO_CONVERSA && longo.endsWith('…'), longo);
  const emoji = tituloDaPergunta('👩‍💻'.repeat(40));
  assert.ok(/^(?:👩‍💻)+…$/u.test(emoji), emoji);
  assert.equal(tituloDaPergunta('‮gpj​.exe'), 'gpj.exe');
  assert.equal(tituloDaPergunta('​\n ⁠'), 'Nova conversa');
});

test('renomear: limpa o nome, recusa vazio e acima do limite', () => {
  assert.deepEqual(validarTitulo('  Regex \n de e-mail '), { ok: true, titulo: 'Regex de e-mail' });
  for (const v of ['', '   ', '​‍']) assert.deepEqual(validarTitulo(v), { ok: false, erro: 'Digite um nome para a conversa.' });
  assert.equal(validarTitulo('é'.repeat(MAX_TITULO_CONVERSA)).ok, true);
  assert.deepEqual(validarTitulo('é'.repeat(MAX_TITULO_CONVERSA + 1)), { ok: false, erro: `O nome pode ter no máximo ${MAX_TITULO_CONVERSA} caracteres.` });
});

test('pergunta: tira linhas vazias do começo e espaços do fim, mas mantém o recuo da primeira linha (código colado)', () => {
  assert.equal(prepararPergunta('\n \r\n    if (x) {\n    }\n\n  '), '    if (x) {\n    }');
  assert.equal(prepararPergunta(' \n\t '), '');
  for (const vazio of [' ', '\n ']) conferirTempo(JSON.stringify(vazio), 100, (parte) => cronometrar(() => { prepararPergunta(vazio.repeat(200_000 / parte) + 'x'); }));
});

test('o que pode ser enviado: precisa de texto, até o limite, sem resposta em andamento e com o Claude no computador', () => {
  const base = { texto: 'oi', ocupada: false, disponivel: true, pronta: true };
  assert.equal(situacaoDoEnvio(base), 'pode');
  assert.equal(situacaoDoEnvio({ ...base, texto: ' \n​ ' }), 'vazia');
  assert.equal(situacaoDoEnvio({ ...base, texto: 'x'.repeat(MAX_PERGUNTA) + '\n  ' }), 'pode', 'conta o que vai ser enviado');
  assert.equal(situacaoDoEnvio({ ...base, texto: 'x'.repeat(MAX_PERGUNTA + 1) }), 'longa');
  assert.equal(situacaoDoEnvio({ ...base, ocupada: true }), 'respondendo');
  assert.equal(situacaoDoEnvio({ ...base, ocupada: true, texto: '' }), 'vazia');
  assert.equal(situacaoDoEnvio({ ...base, pronta: false }), 'carregando');
  assert.equal(situacaoDoEnvio({ ...base, disponivel: false, texto: '' }), 'indisponivel');
});

test('aviso ao lado do campo: sempre para texto longo; o de resposta em andamento, só para quem tentou enviar', () => {
  assert.match(avisoDoEnvio('longa', 'x'.repeat(52_310), false) ?? '', /52\.310 caracteres.*50\.000/);
  assert.equal(avisoDoEnvio('respondendo', 'oi', false), null);
  assert.match(avisoDoEnvio('respondendo', 'oi', true) ?? '', /Espere a resposta terminar/);
  for (const s of ['pode', 'vazia', 'carregando', 'indisponivel'] as const) assert.equal(avisoDoEnvio(s, 'oi', true), null, s);
});

test('pergunta que não foi enviada volta para o campo, antes do que a pessoa já escreveu depois dela', () => {
  assert.equal(juntarRascunho('pergunta', ''), 'pergunta');
  assert.equal(juntarRascunho('pergunta', ' \n'), 'pergunta');
  assert.equal(juntarRascunho('pergunta', 'outra'), 'pergunta\n\noutra');
  assert.equal(juntarRascunho('', 'outra'), 'outra');
});

const tecla = (t: Partial<TeclaCampo>): TeclaCampo =>
  ({ key: 'Enter', keyCode: 13, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, isComposing: false, repeat: false, ...t });

test('Enter envia; com Shift pula linha; segurado não envia de novo nem pula linha', () => {
  assert.equal(acaoDaTecla(tecla({}), false), 'enviar');
  assert.equal(acaoDaTecla(tecla({ shiftKey: true }), false), 'navegador');
  assert.equal(acaoDaTecla(tecla({ shiftKey: true, repeat: true }), false), 'navegador');
  assert.equal(acaoDaTecla(tecla({ repeat: true }), false), 'engolir');
  for (const m of ['ctrlKey', 'altKey', 'metaKey'] as const) assert.equal(acaoDaTecla(tecla({ [m]: true }), false), 'navegador', m);
  assert.equal(acaoDaTecla(tecla({ key: 'a', keyCode: 65 }), false), 'navegador');
});

test('Enter que confirma uma composição (IME) ou um acento não envia', () => {
  assert.equal(acaoDaTecla(tecla({ isComposing: true }), false), 'navegador');
  assert.equal(acaoDaTecla(tecla({ keyCode: 229 }), false), 'navegador');
  assert.equal(acaoDaTecla(tecla({}), true), 'acento');
});

test('acento esperando a letra: começa na tecla morta, resiste ao Shift e acaba na tecla seguinte', () => {
  const depoisDe = (...teclas: string[]): boolean => teclas.reduce((a, k) => acentoDepoisDaTecla(a, k), false);
  assert.equal(depoisDe('Dead'), true);
  assert.equal(depoisDe('Dead', 'Shift'), true);
  assert.equal(depoisDe('Dead', 'a'), false);
  assert.equal(depoisDe('Dead', 'Dead'), false, '´´ escreve os dois acentos');
  assert.equal(depoisDe('a', 'Enter'), false);
});

test('rolagem: no fim com uma folga pequena', () => {
  assert.equal(estaNoFim({ rolagem: 500, altura: 400, total: 900 }), true);
  assert.equal(estaNoFim({ rolagem: 460, altura: 400, total: 900 }), true);
  assert.equal(estaNoFim({ rolagem: 400, altura: 400, total: 900 }), false);
  assert.equal(estaNoFim({ rolagem: 0, altura: 400, total: 300 }), true, 'cabe tudo');
});

test('rolagem: subir um pouco já para de acompanhar; texto que cresce não; voltar ao fim volta a acompanhar', () => {
  const m = (rolagem: number, total = 900) => ({ rolagem, altura: 400, total });
  assert.equal(seguirDepoisDeRolar(true, 500, m(480)), false, 'subiu 20px: está lendo');
  assert.equal(seguirDepoisDeRolar(true, 500, m(500, 1200)), true, 'o texto cresceu antes do evento de rolagem');
  assert.equal(seguirDepoisDeRolar(false, 100, m(300)), false);
  assert.equal(seguirDepoisDeRolar(false, 100, m(470)), true);
  assert.equal(seguirDepoisDeRolar(false, 200, m(200, 600)), false, 'o conteúdo encolheu até o fim chegar a quem lia mais acima');
  assert.equal(seguirDepoisDeRolar(true, 500, m(200, 600)), true, 'o conteúdo encolheu e o navegador ajustou: continua no fim');
});

test('atividade: pensando, ou o termo pesquisado em uma linha, sem caracteres invisíveis e sem tomar a tela', () => {
  assert.equal(textoDaAtividade({ tipo: 'pensando' }), 'Pensando…');
  assert.equal(textoDaAtividade({ tipo: 'pesquisando', termo: 'git reset\n--soft' }), 'Pesquisando: git reset --soft');
  assert.equal(textoDaAtividade({ tipo: 'pesquisando', termo: null }), 'Pesquisando na internet…');
  assert.equal(textoDaAtividade({ tipo: 'pesquisando', termo: '‮ ' }), 'Pesquisando na internet…');
  assert.ok(textoDaAtividade({ tipo: 'pesquisando', termo: 'x'.repeat(5000) }).length < 160);
});

test('leitor de tela ouve o fim uma vez: a resposta, a interrupção ou o erro', () => {
  assert.equal(anuncioDoFim({ estado: 'completa', erro: null }, 'Use git reset.'), 'Claude respondeu: Use git reset.');
  assert.equal(anuncioDoFim({ estado: 'parada', erro: null }, 'Use'), 'Resposta interrompida.');
  assert.equal(anuncioDoFim({ estado: 'erro', erro: 'Entre na sua conta.' }, ''), 'Entre na sua conta.');
  assert.equal(anuncioDoFim({ estado: 'erro', erro: null }, ''), 'Não foi possível responder.');
});
