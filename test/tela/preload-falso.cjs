// window.api falsa: projetos e terminais em memória. window.falso manda eventos e saída, atrasa respostas e conta o que a
// tela pediu.
const { contextBridge } = require('electron');

// Antes de qualquer script da página: copiar, recortar e colar nunca chegam à área de transferência de verdade, que é a do
// usuário. Nem pelo execCommand (o que o app usa), nem por navigator.clipboard. O que seria copiado fica em window.copiados.
// Os outros comandos do execCommand (os de editar o texto, que o editor de arquivo usa: insertText, delete…) não passam pela
// área de transferência e vão ao do navegador.
contextBridge.executeInMainWorld({
  func: () => {
    window.copiados = [];
    window.copiarFalha = false;
    const doNavegador = Document.prototype.execCommand;
    const comando = function (nome, ...resto) {
      if (!/^(copy|cut|paste)$/i.test(String(nome))) return doNavegador.call(this, nome, ...resto);
      if (window.copiarFalha) return false;
      const e = new ClipboardEvent(nome, { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
      (document.activeElement ?? document.body).dispatchEvent(e);
      window.copiados.push([nome, e.clipboardData.getData('text/plain')]);
      return true;
    };
    Object.defineProperty(Document.prototype, 'execCommand', { configurable: true, writable: true, value: comando });
    const api = { writeText: async (t) => { window.copiados.push(['writeText', String(t)]); }, write: async () => { window.copiados.push(['write', '']); }, readText: async () => '', read: async () => [] };
    Object.defineProperty(Navigator.prototype, 'clipboard', { configurable: true, get: () => api });
  },
});

const { projetos, terminais, instaladas, emDuvida = [], demoras, chat, config, lembrar, arquivos = {}, atualizacao = {}, importadas = 0, git: gits = {}, guardarXterms = false, contas = {} } = JSON.parse(decodeURIComponent(process.argv.find((a) => a.startsWith('--cenario=')).slice(10)));
// guardarXterms: os xterms da página ficam em window.xterms, para o teste usar o que o app não oferece (selecionar tudo, selecionar
// por programa, limpar) e ler o que o xterm guarda. O Terminal dele põe o miolo em this._core ao nascer: é ali que ele se apresenta.
if (guardarXterms) {
  contextBridge.executeInMainWorld({
    func: () => {
      window.xterms = [];
      Object.defineProperty(Object.prototype, '_core', {
        configurable: true,
        set(miolo) {
          Object.defineProperty(this, '_core', { configurable: true, enumerable: true, writable: true, value: miolo });
          if (typeof this.open === 'function') window.xterms.push(this);
        },
      });
    },
  });
}
const NOMES = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini', opencode: 'OpenCode', comum: 'Terminal' };
const pedidos = { redimensionar: [], escrever: [], fechar: [], criar: [], renomear: [], salvar: [], colar: 0, escolher: 0, cpu: [], dispensar: [], chat: [], chatIa: [], remover: [], adm: [], vigiar: [], mostrarNaPasta: [], abrirNoExplorador: [], ler: [], listarEsperando: [], gravar: [], desfazer: [], trazerDeVolta: [], naoSalvos: [], podeSair: 0, esquecer: [], atualizacao: [], git: [], alterados: [], reproduzir: [], estadoTerminal: [], contas: [] };
const esperas = { adm: 0, detectar: 0, escolher: 0, listar: 0, criar: 0, fechar: 0, salvar: 0, subagentes: 0, procurar: 0, ...demoras };
const ok = (dados) => ({ ok: true, dados });
const ouvintes = { dados: new Set(), eventos: new Set(), subagentes: new Set(), cpu: new Set(), chat: new Set(), arquivos: new Set(), pronto: new Set(), retomadaFalhou: new Set(), rede: new Set() };
const subagentes = []; // em andamento, como os guarda src/main/subagentes/central.ts
let motivoSemPaineis = null;
const ouvir = (conjunto) => (cb) => { conjunto.add(cb); return () => { conjunto.delete(cb); }; };
const registro = ({ estado, ...r }) => r;
const demora = (qual) => new Promise((r) => { setTimeout(r, esperas[qual]); });
// O que responde com erro. falso.falhas, na sessionStorage, vale já na abertura: o teste a grava e recarrega a página.
const falhas = new Set(JSON.parse(sessionStorage.getItem('falso.falhas') ?? '[]'));
/** Como o ipc.ts com o banco sem responder: a promessa de listar rejeita. */
const recusarLista = (qual, texto) => { if (falhas.has(qual)) throw new Error(`Error invoking remote method: ${texto}`); };
const erro = { ok: false, erro: 'Falhou.' };
const sumidos = new Set(); // pastas que deixaram de existir
const escolhida = []; // o que o diálogo de "Abrir pasta…" devolve, uma vez cada
const uso = (p) => p.ultimoUso ?? 0;
let relogio = Math.max(0, ...projetos.map(uso));
const usar = (p) => { if (p) p.ultimoUso = ++relogio; return p; };
// lembrar: o que a página grava sobrevive a recarregar a página (e só a ela: cada janela de teste tem a sua sessionStorage).
if (lembrar) Object.assign(config, JSON.parse(sessionStorage.getItem('falso.config') ?? '{}'));

// Chat: conversas em memória. O texto só chega quando o teste manda (window.falso.chat), e cada resposta de chamada pode
// demorar (demorar('chat.enviar', ms)): assim os eventos vêm antes, depois ou no meio dela.
const conversas = new Map((chat.conversas ?? []).map((c) => [c.id, structuredClone(c)]));
const semAcento = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const recusas = {}; // nome da chamada -> texto do erro, ou true para o canal quebrar
// IA do Chat: quem responde e a situação de cada uma (chat.ia, chat.ias), como o main devolve em chat-ia:ler.
const MOTIVO_IA = {
  ausente: (ia) => ia === 'codex' ? 'O Chat usa o Codex, que não foi encontrado neste computador.' : 'O Chat usa o Claude Code, que não foi encontrado neste computador.',
  antiga: (ia) => ia === 'codex' ? 'O Chat precisa do Codex 0.175.0 ou mais novo. Atualize o Codex e tente de novo.' : 'O Chat precisa de uma versão mais nova do Claude Code.',
};
const situacoesIas = { claude: 'pronta', codex: 'pronta', ...chat.ias };
let iaEscolhida = chat.ia ?? 'claude';
const iasDoChat = () => ({ escolhida: iaEscolhida, opcoes: ['claude', 'codex'].map((ia) => ({ ia, situacao: situacoesIas[ia], motivo: situacoesIas[ia] === 'pronta' ? null : MOTIVO_IA[situacoesIas[ia]](ia) })) });
const disponivelPelaIa = () => situacoesIas[iaEscolhida] === 'pronta' ? { disponivel: true, motivo: null } : { disponivel: false, motivo: MOTIVO_IA[situacoesIas[iaEscolhida]](iaEscolhida) };
let situacaoChat = chat.disponivel ?? disponivelPelaIa();
let proximo = 1;
const resumo = ({ mensagens, ...c }) => ({ ...c, respondendo: mensagens.at(-1)?.estado === 'escrevendo' });
const eventoChat = (e) => { for (const cb of ouvintes.chat) cb(structuredClone(e)); };
const mudouConversa = (c) => eventoChat({ tipo: 'conversa', conversa: resumo(c) });
/** Faz na hora, como o main, e responde com uma cópia depois da demora pedida. */
const chamadaChat = (nome, fazer) => async (...args) => {
  pedidos.chat.push([nome, ...args]);
  const recusa = recusas[nome];
  const r = recusa === undefined ? structuredClone(fazer(...args)) : recusa;
  await new Promise((f) => { setTimeout(f, esperas[`chat.${nome}`] ?? 0); });
  if (recusa === true) throw new Error('canal fechado');
  return recusa === undefined ? ok(r) : { ok: false, erro: recusa };
};
const mensagem = (c, papel, texto, estado) => {
  const m = { id: `m${proximo++}`, conversaId: c.id, papel, texto, estado, erro: null, criadaEm: Date.now() };
  c.mensagens.push(m);
  c.atualizadaEm = m.criadaEm;
  return m;
};
const respondendo = (id) => conversas.get(id).mensagens.findLast((m) => m.estado === 'escrevendo');
/** `inicio` menor que o texto: o Claude refez dali em diante. */
const textoChat = (id, texto, inicio = respondendo(id).texto.length) => {
  const m = respondendo(id);
  m.texto = m.texto.slice(0, inicio) + texto;
  eventoChat({ tipo: 'texto', conversaId: id, mensagemId: m.id, inicio, texto });
};
const fimChat = (id, fim = {}, salva = true) => {
  const m = respondendo(id);
  if (!m) return;
  Object.assign(m, { estado: 'completa' }, fim);
  eventoChat({ tipo: 'mensagem', mensagem: m, salva });
  mudouConversa(conversas.get(id));
};
const apiChat = {
  disponivel: chamadaChat('disponivel', () => situacaoChat),
  listar: chamadaChat('listar', (busca = '') => [...conversas.values()]
    .filter((c) => semAcento([c.titulo, ...c.mensagens.map((m) => m.texto)].join('\n')).includes(semAcento(busca)))
    .sort((a, b) => b.atualizadaEm - a.atualizadaEm).map(resumo)),
  abrir: chamadaChat('abrir', (id) => ({ conversa: resumo(conversas.get(id)), mensagens: conversas.get(id).mensagens })),
  enviar: chamadaChat('enviar', (id, texto) => {
    const agora = Date.now();
    const c = conversas.get(id) ?? { id: `n${proximo++}`, titulo: texto.trim().split('\n')[0].slice(0, 60), criadaEm: agora, atualizadaEm: agora, mensagens: [] };
    conversas.set(c.id, c);
    const pergunta = mensagem(c, 'pessoa', texto, 'completa');
    const resposta = mensagem(c, 'claude', '', 'escrevendo');
    if (iaEscolhida !== 'claude') resposta.ia = iaEscolhida; // como no main: a do Claude não leva o campo
    mudouConversa(c);
    return { conversa: resumo(c), pergunta, resposta };
  }),
  tentarDeNovo: chamadaChat('tentarDeNovo', (id) => {
    const c = conversas.get(id);
    const [pergunta, resposta] = c.mensagens.slice(-2);
    Object.assign(resposta, { texto: '', estado: 'escrevendo', erro: null }); // o mesmo id, como no main
    delete resposta.ia;
    if (iaEscolhida !== 'claude') resposta.ia = iaEscolhida;
    mudouConversa(c);
    return { conversa: resumo(c), pergunta, resposta };
  }),
  parar: chamadaChat('parar', (id) => { setTimeout(() => fimChat(id, { estado: 'parada' }), esperas['chat.fimDaParada'] ?? 0); return null; }),
  renomear: chamadaChat('renomear', (id, titulo) => {
    const c = conversas.get(id);
    c.titulo = titulo;
    mudouConversa(c);
    return resumo(c);
  }),
  apagar: chamadaChat('apagar', (id) => { conversas.delete(id); eventoChat({ tipo: 'apagada', conversaId: id }); return null; }),
  abrirLink: chamadaChat('abrirLink', () => null),
  aoEvento: (cb) => { ouvintes.chat.add(cb); return () => { ouvintes.chat.delete(cb); }; },
};
/** Como o main: só se escolhe uma IA pronta; trocar muda o que chat:disponivel diz. */
const apiChatIa = {
  ler: async () => {
    pedidos.chatIa.push(['ler']);
    await new Promise((f) => { setTimeout(f, esperas['chatIa.ler'] ?? 0); });
    return ok(iasDoChat());
  },
  escolher: async (ia) => {
    pedidos.chatIa.push(['escolher', ia]);
    await new Promise((f) => { setTimeout(f, esperas['chatIa.escolher'] ?? 0); });
    if (situacoesIas[ia] !== 'pronta') return { ok: false, erro: MOTIVO_IA[situacoesIas[ia]](ia) };
    iaEscolhida = ia;
    situacaoChat = disponivelPelaIa();
    return ok(iasDoChat());
  },
};

// Arquivos de cada projeto, em memória: { [projetoId]: { git, escondidas: { pasta: [...] }, arquivos: { caminho: dados } } }.
// dados: { texto, codificacao?, marca?, trechos?, cortado?, demais? } ou { binario: bytes }. As pastas saem dos caminhos.
// versao e lida: os mesmos bytes (a mesma versão) que o main passou a ler de outro jeito, e como ele lembra que os leu.
// duvida: bytes que só o commit diz como ler (sem esperar, vêm sem versão; a demora 'arquivos.lerComGit' segura a leitura que espera).
// Mais: gitEstado ('demorou'); gitDevagar (sem esperar, o git ainda está 'lendo'); semVigia (vigiar diz false); enormes
// ({ pasta: total }: uma pasta com `total` arquivos, da qual o main mandaria só os 2.000 primeiros).
const comparar = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true }).compare;
const doProjeto = (id) => arquivos[id] ?? { git: false, escondidas: {}, arquivos: {} };
// Arquivo comprido sem estourar a linha de comando do processo da página: `gerar` repete um modelo ({i} = 1, 2…).
const textoDe = (d) => d.texto + (d.gerar ? Array.from({ length: d.gerar.vezes }, (_v, i) => d.gerar.modelo.replaceAll('{i}', String(i + 1))).join('') + (d.gerar.fim ?? '') : '');
/** O git do projeto: 'lendo' até alguém pedir esperando (gitDevagar); depois, o de sempre. */
const gitDe = (p, esperar) => {
  if (!p.git) return 'nao';
  if (p.gitDevagar && !esperar && !p.gitLido) return 'lendo';
  if (esperar) p.gitLido = true;
  return p.gitEstado ?? 'sim';
};
const quebraDe = (texto) => (/\r\n/.test(texto) ? 'CRLF' : /\n/.test(texto) ? 'LF' : null);
/** A leitura do arquivo agora, como o main responderia. */
function lerAgora(projetoId, caminho, esperar) {
  const p = doProjeto(projetoId);
  const d = p.arquivos[caminho];
  if (!d) return ok({ tipo: 'ausente' });
  if (d.binario) return ok({ tipo: 'binario', bytesTotal: d.binario });
  if (d.head !== undefined && !d.marcasFeitas) refazerMarcas(d);
  const texto = textoDe(d);
  const linhas = texto.split(/\r\n|\n/).length - (/\n$/.test(texto) ? 1 : 0);
  const git = gitDe(p, esperar);
  const marca = git === 'sim' ? d.marca ?? null : null;
  const trechos = d.demais ? null : d.trechos ?? (marca === 'A' ? [{ linha: 0, novas: linhas, antigas: [] }] : null);
  // como o main: a versão (hash) só vai para o arquivo que dá para editar; o bloqueio diz por que não dá
  const bloqueio = d.bloqueio ? BLOQUEIOS[d.bloqueio] : d.cortado ? BLOQUEIOS.grande : null;
  const edicao = { versao: bloqueio ? null : versaoDeD(d), quebra: quebraDe(texto), bloqueio };
  // como o main: sem esperar, o arquivo alterado vem sem a comparação, que precisa do git
  if (p.gitDevagar && !esperar && marca === 'M') return ok({ tipo: 'texto', texto, codificacao: d.codificacao ?? 'UTF-8', cortado: d.cortado ?? null, marca, trechos: null, git: 'lendo', demais: false, ...edicao });
  // como o main com bytes que só o commit diz como ler: sem esperar, o texto vem sem versão (não edita até o git responder)
  if (d.duvida && !esperar) return ok({ tipo: 'texto', texto, codificacao: d.codificacao ?? 'UTF-8', cortado: null, marca, trechos: null, git: 'lendo', demais: false, ...edicao, versao: null });
  return ok({ tipo: 'texto', texto, codificacao: d.codificacao ?? 'UTF-8', cortado: d.cortado ?? null, marca, trechos: marca ? trechos : null, git, demais: !!d.demais, ...edicao });
}
let lerPreso = null; // as respostas de ler esperando soltar (falso.segurarLer)
const reproducoes = {}; // a saída guardada de cada terminal, que reproduzir devolve (falso.reproducao)
let reproduzirPreso = null; // as respostas de reproduzir esperando soltar (falso.segurarReproduzir)
let vigiaAoGravar = true;
let filtroParou = null; // por que a procura por nome não olhou tudo (falso.pararFiltro)
const apiArquivos = {
  listar: async (projetoId, pasta, esperar = false) => {
    if (esperar) pedidos.listarEsperando.push([projetoId, pasta]);
    const p = doProjeto(projetoId);
    const git = gitDe(p, esperar);
    const prefixo = pasta ? `${pasta}/` : '';
    if (p.enormes?.[pasta]) {
      const total = p.enormes[pasta];
      const entradas = Array.from({ length: Math.min(total, 2000) }, (_v, i) => ({ nome: `log${String(i + 1).padStart(5, '0')}.txt`, pasta: false, marca: null }));
      return ok({ entradas, total, escondidas: [], git });
    }
    const nomes = new Map();
    for (const c of [...Object.keys(p.arquivos), ...Object.keys(p.enormes ?? {}).map((e) => `${e}/x`)]) {
      if (!c.startsWith(prefixo)) continue;
      const [nome, ...resto] = c.slice(prefixo.length).split('/');
      nomes.set(nome, (nomes.get(nome) ?? false) || resto.length > 0);
    }
    if (pasta && nomes.size === 0) return { ok: false, erro: 'Essa pasta não existe mais.' };
    const marca = (n) => p.arquivos[prefixo + n]?.marca ?? null;
    // o que há de mudado dentro da pasta, em qualquer profundidade: a marca de maior prioridade (C, M, A) e quantos arquivos
    const mudados = (n) => {
      const dentro = Object.entries(p.arquivos).filter(([c, d]) => c.startsWith(`${prefixo}${n}/`) && d.marca);
      const marcas = dentro.map(([, d]) => d.marca);
      return git === 'sim' && dentro.length > 0 ? { marca: ['C', 'M', 'A'].find((m) => marcas.includes(m)), contagem: dentro.length } : null;
    };
    const entradas = [...nomes].map(([nome, ehPasta]) => ({ nome, pasta: ehPasta, marca: ehPasta || git !== 'sim' ? null : marca(nome), mudados: ehPasta ? mudados(nome) : null }))
      .sort((a, b) => (a.pasta === b.pasta ? comparar(a.nome, b.nome) : a.pasta ? -1 : 1));
    return ok({ entradas, total: entradas.length, escondidas: p.escondidas?.[pasta] ?? [], git });
  },
  filtrar: async (projetoId, texto) => {
    const p = doProjeto(projetoId);
    const t = semAcento(texto.trim());
    const combina = (c) => t && semAcento(c.split('/').at(-1)).includes(t);
    const arquivos = Object.keys(p.arquivos).filter(combina).sort(comparar)
      .map((caminho) => ({ caminho, marca: gitDe(p, false) === 'sim' ? p.arquivos[caminho].marca ?? null : null }));
    // as pastas (as de cima dos arquivos) cujo nome combina vêm antes dos arquivos, com pasta: true
    const pastas = new Set();
    for (const c of Object.keys(p.arquivos)) for (let i = c.indexOf('/'); i > 0; i = c.indexOf('/', i + 1)) pastas.add(c.slice(0, i));
    const achadas = [...pastas].filter(combina).sort(comparar).map((caminho) => ({ caminho, marca: null, pasta: true }));
    return ok({ itens: [...achadas, ...arquivos], incompleto: !!filtroParou, ...(filtroParou === 'limite' ? { soLimite: true } : {}) });
  },
  alterados: async (projetoId, esperar = false) => {
    pedidos.alterados.push([projetoId, esperar]);
    const p = doProjeto(projetoId);
    const git = gitDe(p, esperar);
    if (git !== 'sim') return ok({ itens: [], cortado: false, pastas: {}, git });
    const itens = Object.keys(p.arquivos).filter((c) => p.arquivos[c].marca).sort(comparar).map((caminho) => ({ caminho, marca: p.arquivos[caminho].marca }));
    const pastas = {};
    for (const { caminho, marca } of itens) {
      for (let i = caminho.lastIndexOf('/'); i > 0; i = caminho.lastIndexOf('/', i - 1)) {
        const pasta = caminho.slice(0, i);
        const a = pastas[pasta] ?? (pastas[pasta] = { marca, contagem: 0 });
        a.contagem++;
        if (['C', 'M', 'A'].indexOf(marca) < ['C', 'M', 'A'].indexOf(a.marca)) a.marca = marca;
      }
    }
    return ok({ itens, cortado: false, pastas, git });
  },
  ler: async (projetoId, caminho, esperar = false) => {
    pedidos.ler.push(esperar ? [projetoId, caminho, true] : [projetoId, caminho]);
    if (esperar && esperas['arquivos.lerComGit']) await demora('arquivos.lerComGit');
    const r = lerAgora(projetoId, caminho, esperar); // o disco de agora; com a leitura presa, a resposta só sai ao soltar
    if (lerPreso) await new Promise((f) => { lerPreso.push(f); });
    return r;
  },
  mostrarNaPasta: async (projetoId, caminho) => { pedidos.mostrarNaPasta.push([projetoId, caminho]); return ok(null); },
  abrirNoExplorador: async (projetoId, caminho) => { pedidos.abrirNoExplorador.push([projetoId, caminho]); return falhas.has('abrirNoExplorador') ? erro : ok(null); },
  vigiar: async (projetoId, ligar) => { pedidos.vigiar.push([projetoId, ligar]); return ok(ligar && !doProjeto(projetoId).semVigia); },
  aoMudar: ouvir(ouvintes.arquivos),
  gravar: async (projetoId, caminho, texto, versao, formato) => {
    pedidos.gravar.push([projetoId, caminho, texto, versao, formato]);
    await demora('gravar');
    // como o main: o arquivo só ASCII que ganha um acento vai no formato da extensão ou da escolha; sem os dois, pede a escolha
    const d = doProjeto(projetoId).arquivos[caminho];
    let codificacao = d?.codificacao ?? 'UTF-8';
    if (d && (d.eraAscii || codificacao === 'ASCII')) {
      const ext = caminho.split('.').at(-1).toLowerCase();
      codificacao = !/[^\u0000-\u007f]/.test(texto) ? 'ASCII' : ['pas', 'dfm', 'dpr', 'dpk', 'inc'].includes(ext) ? 'Windows-1252'
        : ['ts', 'js', 'json', 'md', 'html', 'css'].includes(ext) ? 'UTF-8' : formato?.escolha ?? null;
      if (codificacao === null && !d.binario && versaoDe(textoDe(d)) === versao) {
        return { ok: false, erro: `Escolha a codificação para salvar ${caminho.split('/').at(-1)}.`, codigo: 'codificacao' };
      }
    }
    // como o main: ele lembra como leu cada versão (d.lida), e quem leu os mesmos bytes de outro jeito não grava
    if (d?.lida && formato?.lida !== d.lida && versaoDeD(d) === versao) return { ok: false, erro: 'O arquivo mudou no disco depois que foi aberto.', codigo: 'mudou' };
    const r = gravarNoFalso(projetoId, caminho, versao, (_atual, quebra) => texto.replace(/\n/g, quebra));
    if (r.ok) {
      if (d.codificacao === 'ASCII') d.eraAscii = true;
      d.codificacao = codificacao;
      r.dados.codificacao = codificacao;
    }
    return r;
  },
  esquecer: async (projetoId, caminho) => { pedidos.esquecer.push([projetoId, caminho]); return ok(null); },
  desfazer: async (projetoId, caminho, versao, pedacos) => {
    pedidos.desfazer.push([projetoId, caminho, versao, pedacos]);
    await demora('desfazer');
    const d = doProjeto(projetoId).arquivos[caminho];
    const r = gravarNoFalso(projetoId, caminho, versao, (atual, quebra) => {
      const mesmos = pedacos.every((x) => (d.trechos ?? []).some((t) => JSON.stringify(t) === JSON.stringify(x.trecho)));
      if (d.marca !== 'M' || !mesmos) return null;
      return desfazerNasLinhas(linhasDe(atual), pedacos).map((l) => l + quebra).join('');
    }, 'As mudanças do arquivo não são mais as que estavam marcadas.');
    if (r.ok) desfeitos.set(`${projetoId}\0${caminho}`, { antes: antesDoUltimo, depois: r.dados.versao });
    return r;
  },
  trazerDeVolta: async (projetoId, caminho, versao) => {
    pedidos.trazerDeVolta.push([projetoId, caminho, versao]);
    const s = desfeitos.get(`${projetoId}\0${caminho}`);
    if (!s || s.depois !== versao) return { ok: false, erro: 'Não há o que trazer de volta.' };
    desfeitos.delete(`${projetoId}\0${caminho}`);
    return gravarNoFalso(projetoId, caminho, versao, () => s.antes);
  },
  naoSalvos: async (quantos) => { pedidos.naoSalvos.push(quantos); return falhas.has('naoSalvos') ? erro : ok(null); },
  podeSair: async () => { pedidos.podeSair++; return ok(null); },
  aoPedirParaSair: (cb) => { pedidosDeSair.add(cb); return () => { pedidosDeSair.delete(cb); }; },
};

// ---------- edição (etapa 2): gravar no lugar, como o main, conferindo a versão (o hash do texto) ----------
const BLOQUEIOS = {
  grande: 'Não dá para editar nem desfazer mudanças: o app abriu só o começo deste arquivo, que é grande.',
  formato: 'Não dá para editar nem desfazer mudanças: o formato deste arquivo não volta igual ao ser gravado.',
  'so-leitura': 'Não dá para editar nem desfazer mudanças: o arquivo está marcado como somente leitura no Windows.',
};
/** 64 dígitos hexadecimais, como o sha256 do main (aqui basta mudar quando o texto muda). */
const versaoDe = (t) => {
  let h = '';
  for (let s = 0; s < 8; s++) {
    let x = (0x811c9dc5 ^ (s * 0x9e3779b9)) >>> 0;
    for (let i = 0; i < t.length; i++) { x ^= t.charCodeAt(i); x = Math.imul(x, 0x01000193); }
    h += (x >>> 0).toString(16).padStart(8, '0');
  }
  return h;
};
/** A versão do arquivo: a do texto, ou `d.versao` (os mesmos bytes lidos de outro jeito: o texto muda, a versão não). */
const versaoDeD = (d) => d.versao ?? versaoDe(textoDe(d));
const linhasDe = (t) => { const l = t.split(/\r\n|\n/); if (l.at(-1) === '') l.pop(); return l; };
/** Trechos de `a` (o commit) para `b` (agora), pela maior subsequência comum: como os do main para textos pequenos. */
function trechosEntre(a, b) {
  const n = a.length, m = b.length;
  const c = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) c[i][j] = a[i] === b[j] ? c[i + 1][j + 1] + 1 : Math.max(c[i + 1][j], c[i][j + 1]);
  const r = [];
  let i = 0, j = 0, t = null;
  const fechar = () => { if (t) { r.push(t); t = null; } };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { fechar(); i++; j++; continue; }
    t ??= { linha: j, novas: 0, antigas: [] };
    if (j < m && (i >= n || c[i][j + 1] >= c[i + 1][j])) { t.novas++; j++; } else { t.antigas.push(a[i]); i++; }
  }
  fechar();
  return r;
}
/**
 * `head`: o texto do último commit (texto, ou { texto, gerar } como o do arquivo); com ele, a marca e os trechos acompanham
 * o que foi gravado.
 */
function refazerMarcas(d) {
  if (d.head === undefined) return;
  d.marcasFeitas = true;
  const head = typeof d.head === 'string' ? d.head : textoDe(d.head);
  const agora = textoDe(d);
  if (agora === head) { delete d.marca; delete d.trechos; return; }
  d.marca = 'M';
  d.trechos = trechosEntre(linhasDe(head), linhasDe(agora));
}
function desfazerNasLinhas(linhas, pedacos) {
  const r = [...linhas];
  for (const { trecho: t, unidades } of [...pedacos].sort((a, b) => b.trecho.linha - a.trecho.linha)) {
    const n = Math.max(t.novas, t.antigas.length);
    const marcadas = new Set(unidades ?? Array.from({ length: n }, (_v, i) => i));
    const pares = Math.min(t.novas, t.antigas.length);
    const bloco = [];
    for (let u = 0; u < n; u++) {
      if (u < pares) bloco.push(marcadas.has(u) ? t.antigas[u] : r[t.linha + u]);
      else if (t.novas > t.antigas.length) { if (!marcadas.has(u)) bloco.push(r[t.linha + u]); }
      else if (marcadas.has(u)) bloco.push(t.antigas[u]);
    }
    r.splice(t.linha, t.novas, ...bloco);
  }
  return r;
}
const desfeitos = new Map();
const pedidosDeSair = new Set();
let antesDoUltimo = '';
let erroAoGravar = null;
/** Confere a versão e grava o que `fazer` devolver (null: recusa com `recusa`); a vigia avisa logo depois, como no main. */
function gravarNoFalso(projetoId, caminho, versao, fazer, recusa) {
  if (falhas.has('gravar')) return { ok: false, erro: erroAoGravar ?? erro.erro };
  const d = doProjeto(projetoId).arquivos[caminho];
  if (!d || d.binario) return { ok: false, erro: 'Esse arquivo não existe mais.' };
  if (d.bloqueio || d.cortado) return { ok: false, erro: d.bloqueio === 'so-leitura' ? 'O arquivo está marcado como somente leitura no Windows.' : 'Este arquivo não pode ser editado no app.' };
  const atual = textoDe(d);
  if (versaoDeD(d) !== versao) return { ok: false, erro: 'O arquivo mudou no disco depois que foi aberto.', codigo: 'mudou' };
  const novo = fazer(atual, /\r\n/.test(atual) || !/\n/.test(atual) ? '\r\n' : '\n'); // sem quebra nenhuma: CRLF, como o main
  if (novo === null) return { ok: false, erro: recusa, codigo: 'mudou' };
  antesDoUltimo = atual;
  d.texto = novo;
  delete d.gerar;
  delete d.versao; // bytes novos: a versão é a do texto, e o app sabe como gravou
  delete d.lida;
  refazerMarcas(d);
  if (vigiaAoGravar) setTimeout(() => { for (const cb of ouvintes.arquivos) cb({ projetoId, caminhos: [caminho], git: false }); }, 30);
  return ok({ versao: versaoDe(novo), codificacao: d.codificacao ?? 'UTF-8', quebra: quebraDe(novo) });
}
// Git de cada projeto, em memória: { [projetoId]: estado como o main manda, mais `diverge` (puxar pergunta se junta),
// `conflitos` (juntar para com eles), `ramos` (a lista de ramos), `falha` (o que ler o estado responde, ou 'quebra') }. Nenhum git de verdade: ele está em
// test/git-servico.test.ts. window.falso.git muda o estado e faz a próxima resposta de uma ação ser outra (um erro).
const respostasGit = {};
const doGit = (id) => gits[id] ?? null;
const estadoGit = (id) => {
  const g = doGit(id);
  if (!g) return { repositorio: false };
  const { diverge, conflitos, ramos, paraTras, falha, id: _id, ...e } = g;
  return structuredClone(e);
};
let pararSugestao = null;
const avisarGit = (projetoId) => { for (const cb of ouvintes.arquivos) cb({ projetoId, caminhos: null, git: true }); };
/**
 * A etapa de rede de puxar e de enviar, como no main: avisa que dá para cancelar, dura esperas['git.<nome>'] e avisa que acabou.
 * true: a pessoa cancelou no meio. Depois dela, esperas['git.<nome>.gravar'] é a gravação dos arquivos, que não se cancela.
 */
const OPERACAO_DE_REDE = { puxar: 'puxar', enviar: 'enviar', publicar: 'enviar' };
let pararRede = null;
const naRede = async (projetoId, nome) => {
  const avisar = (operacao) => { for (const cb of ouvintes.rede) cb({ projetoId, operacao }); };
  avisar(OPERACAO_DE_REDE[nome]);
  const parou = await new Promise((f) => {
    const t = setTimeout(() => { f(false); }, esperas[`git.${nome}`] ?? 0);
    pararRede = () => { clearTimeout(t); f(true); };
  });
  pararRede = null;
  avisar(null);
  if (!parou) await new Promise((f) => { setTimeout(f, esperas[`git.${nome}.gravar`] ?? 0); });
  return parou;
};
/** Cada ação: o pedido é contado; uma resposta combinada (window.falso.git.responder) vale uma vez; senão, `fazer`. */
const acaoGit = (nome, fazer) => async (id, ...args) => {
  pedidos.git.push([nome, id, ...args]);
  if (OPERACAO_DE_REDE[nome]) {
    if (await naRede(id, nome)) return { ok: false, erro: nome === 'puxar' ? 'Puxar cancelado.' : 'Envio cancelado.', codigo: 'cancelado' };
  } else await new Promise((f) => { setTimeout(f, esperas[`git.${nome}`] ?? 0); });
  if (respostasGit[nome]) { const r = respostasGit[nome]; delete respostasGit[nome]; return r; }
  const g = doGit(id);
  if (!g) return { ok: false, erro: 'Esta pasta não é um repositório do git.' };
  const aviso = fazer(g, ...args);
  if (aviso && typeof aviso === 'object') return aviso; // resposta pronta (ex.: puxar que divergiu)
  avisarGit(id);
  return ok({ estado: estadoGit(id), aviso: aviso ?? null });
};
const apiGit = {
  estado: async (id) => {
    pedidos.git.push(['estado', id]);
    const falha = doGit(id)?.falha;
    if (falha === 'quebra') throw new Error('canal');
    return falha ?? ok(estadoGit(id));
  },
  buscar: async (id) => {
    pedidos.git.push(['buscar', id]);
    if (respostasGit.buscar) { const r = respostasGit.buscar; delete respostasGit.buscar; return r; }
    return ok(estadoGit(id));
  },
  puxar: acaoGit('puxar', (g, juntar) => {
    if (g.diverge && !juntar) return ok({ estado: estadoGit(g.id), aviso: null, divergiu: true });
    if (g.diverge) { g.diverge = false; g.enviar += 1; }
    g.puxar = 0;
    return juntar ? 'Junção feita com o servidor.' : 'Ramo em dia com o servidor.';
  }),
  enviar: acaoGit('enviar', (g) => { const n = g.enviar; g.enviar = 0; return `Enviado: ${n} commit${n === 1 ? '' : 's'}.`; }),
  cancelar: async (id) => { pedidos.git.push(['cancelar', id]); pararRede?.(); return ok(null); },
  aoMudarRede: ouvir(ouvintes.rede),
  publicar: acaoGit('publicar', (g, remoto) => { g.servidor = `${remoto}/${g.ramo}`; return `Ramo ${g.ramo} publicado em ${remoto}.`; }),
  commit: acaoGit('commit', (g, _mensagem, caminhos) => {
    g.mudancas = g.mudancas.filter((m) => !caminhos.includes(m.caminho));
    g.enviar += 1;
    return `Commit feito: ${caminhos.length} arquivo${caminhos.length === 1 ? '' : 's'}.`;
  }),
  sugerir: async (id, caminhos) => {
    pedidos.git.push(['sugerir', id, caminhos]);
    // Parar a sugestão (cancelarSugestao) responde já, como o main: cancelada.
    const parou = await new Promise((f) => {
      const t = setTimeout(() => { f(false); }, esperas['git.sugerir'] ?? 0);
      pararSugestao = () => { clearTimeout(t); f(true); };
    });
    pararSugestao = null;
    if (parou) return { ok: false, erro: 'Sugestão cancelada.', codigo: 'cancelado' };
    if (respostasGit.sugerir) { const r = respostasGit.sugerir; delete respostasGit.sugerir; return r; }
    return ok({ ia: 'claude', mensagem: `feat: ${caminhos.length} arquivo(s) com desconto à vista` });
  },
  cancelarSugestao: async (id) => { pedidos.git.push(['cancelarSugestao', id]); pararSugestao?.(); return ok(null); },
  escolher: acaoGit('escolher', (g, caminho, escolha) => {
    const c = g.juncao?.conflitos.find((x) => x.caminho === caminho);
    if (!c || c.pronto) return { ok: false, erro: 'Esse arquivo não está em conflito.' };
    c.pronto = true;
    return escolha === 'apagar' ? `${caminho} foi apagado.` : `${caminho}: escolhido (${escolha}).`;
  }),
  ramos: async (id) => {
    pedidos.git.push(['ramos', id]);
    const g = doGit(id);
    return ok(g?.ramos ?? { atual: g?.ramo ?? null, locais: [g?.ramo].filter(Boolean), remotos: [], soNoServidor: [] });
  },
  trocar: acaoGit('trocar', (g, ramo) => {
    g.ramo = ramo.replace(/^origin\//, '');
    g.servidor = `origin/${g.ramo}`;
    if (g.ramos) g.ramos.atual = g.ramo;
    // `paraTras`: saiu de fora de um ramo deixando um commit (o hash) que nenhum ramo guarda.
    if (g.paraTras) {
      const hash = g.paraTras;
      delete g.paraTras;
      avisarGit(g.id);
      return ok({ estado: estadoGit(g.id), atencao: true,
        aviso: `Agora no ramo ${g.ramo}. Atenção: 1 commit feito fora de um ramo ficou para trás (${hash}). Para não perdê-lo, crie um ramo nele pelo terminal: git branch nome-do-ramo ${hash}.` });
    }
    return null;
  }),
  criarRamo: acaoGit('criarRamo', (g, ramo) => {
    g.ramo = ramo;
    g.servidor = null;
    if (g.ramos) { g.ramos.atual = ramo; g.ramos.locais.push(ramo); }
    return null;
  }),
  juntar: acaoGit('juntar', (g, ramo) => {
    if (!g.conflitos) return `Junção de ${ramo} feita.`;
    g.juncao = { chega: ramo, conflitos: g.conflitos };
    return null;
  }),
  desfazerJuncao: acaoGit('desfazerJuncao', (g) => { g.juncao = null; return 'Junção desfeita.'; }),
  concluirJuncao: acaoGit('concluirJuncao', (g) => {
    if (g.juncao?.conflitos.some((c) => !c.pronto)) return { ok: false, erro: 'Ainda há arquivos com conflito.' };
    g.juncao = null;
    g.enviar += 1;
    return 'Junção concluída.';
  }),
  resolverComIa: async (id) => {
    pedidos.git.push(['resolverComIa', id]);
    await new Promise((f) => { setTimeout(f, esperas['git.resolverComIa'] ?? 0); });
    if (respostasGit.resolverComIa) { const r = respostasGit.resolverComIa; delete respostasGit.resolverComIa; return r; }
    const n = 1 + Math.max(0, ...terminais.filter((t) => t.projetoId === id).map((t) => parseInt(t.titulo, 10)));
    const t = { id: `p${id}n${n}`, projetoId: id, tipo: 'claude', titulo: `${n} · ${NOMES.claude}`, nome: null, criadoEm: Date.now(), estado: 'ocioso' };
    terminais.push(t);
    return ok(registro(t));
  },
};
for (const [id, g] of Object.entries(gits)) g.id = Number(id);

// Atualização automática, como o main: atualizacao = { modo, versao, situacao } (npm start parado, se nada vier). Os eventos só
// chegam quando o teste manda (window.falso.atualizacao.evento), e a próxima procura responde o que ele disser (responder).
const situacaoAtualizacao = { versao: '0.2.0', modo: 'desenvolvimento', situacao: { fase: 'parada' }, ...atualizacao };
const MOTIVO_DESLIGADA = { desenvolvimento: 'A atualização automática só funciona no app instalado.', portatil: 'No portátil, baixe a versão nova nas releases do GitHub.' };
const ouvintesAtualizacao = new Set(); // fora de `ouvintes`: a página assina uma vez ao abrir e não solta
let respostaProcura = null;
let pastasImportadas = importadas;
const apiAtualizacao = {
  estado: async () => ok(structuredClone(situacaoAtualizacao)),
  procurar: async () => {
    pedidos.atualizacao.push(['procurar']);
    await demora('procurar');
    if (situacaoAtualizacao.modo !== 'instalado') return { ok: false, erro: MOTIVO_DESLIGADA[situacaoAtualizacao.modo] };
    const r = respostaProcura ?? ok(situacaoAtualizacao.situacao);
    respostaProcura = null;
    if (r.ok) situacaoAtualizacao.situacao = r.dados;
    return structuredClone(r);
  },
  // Como o main: terminal que não encerrou está rodando, e sem a confirmação ele só diz quantos são.
  // Com arquivo não salvo, ele pergunta antes, e o instalador só abre depois que a página libera.
  instalar: async (confirmado, naoSalvos) => {
    pedidos.atualizacao.push(['instalar', confirmado, naoSalvos]);
    if (situacaoAtualizacao.situacao.fase !== 'pronta') return { ok: false, erro: 'Nenhuma atualização pronta para instalar.' };
    const vivos = terminais.filter((t) => t.estado !== 'encerrado').length;
    if (!confirmado && vivos > 0) return ok({ terminaisVivos: vivos });
    if (naoSalvos > 0) { setTimeout(() => { for (const cb of pedidosDeSair) cb(); }); return ok({ segurado: true }); }
    return ok({ instalando: true });
  },
  aoEvento: (cb) => { ouvintesAtualizacao.add(cb); return () => { ouvintesAtualizacao.delete(cb); }; },
};

// Contas das IAs (tela "CLIs e modelos"), como o main as devolve. `contas.extras`: as adicionadas, depois da Principal de cada IA;
// `contas.situacoes`: por id (sem nada: falta entrar); `contas.modelos`: os do Codex (nome, ou { nome, esforcos }); `contas.escolhidos`: o
// modelo de cada Principal; `contas.caminhos`: onde cada IA instalada foi achada (sem nada: C:\<ia>.cmd).
// demorar('situacao:<id>', ms) e demorar('versao:<ia>', ms) valem para as próximas leituras; falhar('contas.<canal>'): responde com erro.
// `contas.pastas`: [{ projetoId, ia, conta }], as pastas que não usam a Principal. `contas.chat`: { claude?, codex? }, a conta do Chat.
// `contas.claude`: a .claude da pessoa, { origem, ligadas: [ids], conflitos: { id: ['agents'] }, outroLugar: { id: ['skills'] } }: as
// pastas que a conta já tem e os atalhos dela para outro lugar, que desmarcar não tira. Nada toca no disco: os atalhos são só a
// resposta. falhar('claude.ligar'): o atalho não pôde ser criado (o texto do main).
const { extras = [], situacoes = {}, versoes = {}, modelos: modelosDoCodex = ['gpt-5.1-codex', 'gpt-5.1'], escolhidos = {}, caminhos = {}, pastas: dasPastas = [], chat: doChat = {},
  claude: daPessoa = {} } = contas;
const { origem: claudeDaPessoa = 'C:\\Users\\Teste\\.claude', ligadas: claudeLigadas = [], conflitos: claudeConflitos = {}, outroLugar: claudeOutroLugar = {} } = daPessoa;
const comClaude = new Set(claudeLigadas);
const extraDoClaude = (id) => acharConta(id)?.ia === 'claude' && id !== 'claude';
const SO_EXTRA = { ok: false, erro: 'Esta opção é só das contas extras do Claude.' };
const contaDaPasta = (projetoId, ia) => dasPastas.find((p) => p.projetoId === projetoId && p.ia === ia)?.conta ?? ia;
const ESFORCOS = ['low', 'medium', 'high', 'xhigh', 'max'];
const listaDoCodex = () => modelosDoCodex.map((m) => (typeof m === 'string' ? { nome: m, esforcos: ['low', 'medium', 'high'] } : m));
const aceitos = (c, modelo) => (c.ia === 'claude' ? ESFORCOS : c.ia === 'codex' ? listaDoCodex().find((m) => m.nome === modelo)?.esforcos ?? ['low', 'medium', 'high'] : []);
const listaDeContas = ['claude', 'codex', 'gemini', 'opencode'].flatMap((ia) =>
  [{ id: ia, ia, nome: 'Principal', modelo: escolhidos[ia] ?? null, esforco: null }, ...extras.filter((c) => c.ia === ia).map((c) => ({ modelo: null, esforco: null, ...c }))]);
const acharConta = (id) => listaDeContas.find((c) => c.id === id);
const canalDeContas = (nome, fazer) => async (...args) => {
  pedidos.contas.push([nome, ...args]);
  const resposta = fazer(...args); // a da hora do pedido
  for (const qual of [nome, `${nome}:${args[0]}`]) if (esperas[qual]) await demora(qual);
  return falhas.has(`contas.${nome}`) ? erro : resposta;
};
const nomeRepetido = (ia, nome, id) => listaDeContas.some((c) => c.ia === ia && c.id !== id && c.nome.toLocaleLowerCase() === nome.trim().toLocaleLowerCase());
const REPETIDO = { ok: false, erro: 'Já existe uma conta com esse nome.' };
const apiContas = {
  listar: canalDeContas('listar', () => ok(structuredClone(['claude', 'codex', 'gemini', 'opencode'].flatMap((ia) => listaDeContas.filter((c) => c.ia === ia))))),
  versao: canalDeContas('versao', (ia) => ok(instaladas.includes(ia) ? versoes[ia] ?? '1.2.3' : null)),
  situacao: canalDeContas('situacao', (id) => ok({ contaId: id, conexao: 'falta-entrar', email: null, plano: null, mesmaQue: null, ...situacoes[id] })),
  criar: canalDeContas('criar', ({ ia, nome }) => {
    if (nomeRepetido(ia, nome)) return REPETIDO;
    const c = { id: `00000000-0000-4000-8000-${String(listaDeContas.length).padStart(12, '0')}`, ia, nome: nome.trim(), modelo: null, esforco: null };
    listaDeContas.push(c);
    return ok({ ...c });
  }),
  renomear: canalDeContas('renomear', (id, nome) => {
    const c = acharConta(id);
    if (nomeRepetido(c.ia, nome, id)) return REPETIDO;
    c.nome = nome.trim();
    return ok({ ...c });
  }),
  // Como o main: o esforço que o modelo novo não aceita volta ao padrão; o que o modelo da conta não aceita é recusado.
  modelo: canalDeContas('modelo', (id, modelo) => {
    if (falhas.has('contas.modelo')) return erro;
    const c = acharConta(id);
    c.modelo = modelo;
    if (c.esforco !== null && !aceitos(c, modelo).includes(c.esforco)) c.esforco = null;
    return ok({ ...c });
  }),
  esforco: canalDeContas('esforco', (id, esforco) => {
    const c = acharConta(id);
    if (falhas.has('contas.esforco') || (esforco !== null && !aceitos(c, c.modelo).includes(esforco))) return erro;
    c.esforco = esforco;
    return ok({ ...c });
  }),
  modelos: canalDeContas('modelos', (ia) => ok(ia === 'claude' ? ['opus', 'sonnet', 'haiku', 'fable'].map((nome) => ({ nome, esforcos: ESFORCOS }))
    : ia === 'codex' ? listaDoCodex() : [])),
  sair: canalDeContas('sair', (id) => { if (!falhas.has('contas.sair')) situacoes[id] = { conexao: 'falta-entrar' }; return ok(null); }),
  dasPastas: canalDeContas('dasPastas', () => ok(structuredClone(dasPastas))),
  // Como o main: a Principal apaga a escolha; conta de outra IA ou que não existe, recusada.
  definirDaPasta: canalDeContas('definirDaPasta', (projetoId, ia, id) => {
    if (acharConta(id)?.ia !== ia) return { ok: false, erro: 'Esta conta ou esta pasta não existe mais.' };
    if (falhas.has('contas.definirDaPasta')) return erro;
    const i = dasPastas.findIndex((p) => p.projetoId === projetoId && p.ia === ia);
    if (i >= 0) dasPastas.splice(i, 1);
    if (id !== ia) dasPastas.push({ projetoId, ia, conta: id });
    return ok(null);
  }),
  doChat: canalDeContas('doChat', () => ok({ claude: doChat.claude ?? 'claude', codex: doChat.codex ?? 'codex' })),
  definirDoChat: canalDeContas('definirDoChat', (ia, id) => {
    if (acharConta(id)?.ia !== ia) return { ok: false, erro: 'Esta conta não existe mais.' };
    if (falhas.has('contas.definirDoChat')) return erro;
    if (id === ia) delete doChat[ia]; else doChat[ia] = id;
    return ok(null);
  }),
  // Como o main: só a conta extra do Claude; o que a conta já tem é conflito; o atalho para outro lugar não sai; a falha não grava.
  claudeDoUsuario: canalDeContas('claudeDoUsuario', (id) => (extraDoClaude(id) ? ok({ usar: comClaude.has(id), origem: claudeDaPessoa }) : SO_EXTRA)),
  usarClaudeDoUsuario: canalDeContas('usarClaudeDoUsuario', (id, usar) => {
    if (!extraDoClaude(id)) return SO_EXTRA;
    if (usar && falhas.has('claude.ligar')) return { ok: false, erro: 'Não deu para ligar skills: o Windows não deixou criar o atalho.' };
    if (usar) comClaude.add(id); else comClaude.delete(id);
    const proprias = claudeConflitos[id] ?? [];
    const deOutroLugar = claudeOutroLugar[id] ?? [];
    const resultado = (item) => (usar ? (proprias.includes(item) ? 'conflito' : 'ligado')
      : proprias.includes(item) ? 'intocado' : deOutroLugar.includes(item) ? 'outro-lugar' : 'desligado');
    return ok(['agents', 'skills', 'commands'].map((item) => ({ item, resultado: resultado(item) })));
  }),
};

contextBridge.exposeInMainWorld('api', {
  atualizacao: apiAtualizacao,
  contas: apiContas,
  importacao: { pendente: async () => { const n = pastasImportadas; pastasImportadas = 0; return ok(n); } },
  arquivos: apiArquivos,
  git: apiGit,
  config: {
    obter: async (chave, padrao) => config[chave] ?? padrao,
    salvar: async (chave, valor) => {
      pedidos.salvar.push([chave, valor]);
      await demora('salvar');
      if (falhas.has('salvar')) return erro;
      if (falhas.has('salvarRejeita')) throw new Error('sem resposta');
      config[chave] = valor;
      if (lembrar) sessionStorage.setItem('falso.config', JSON.stringify(config));
      return ok(null);
    },
  },
  // Como o banco: abrir (pelo diálogo, pelo menu ou pelos recentes) marca o uso, e a lista vem da usada por último para trás.
  // No empate, fica a ordem do cenário (o banco desempata pelo id, do maior para o menor).
  projetos: {
    escolher: async () => {
      pedidos.escolher++;
      await demora('escolher');
      const p = escolhida.shift();
      if (p && !projetos.some((x) => x.id === p.id)) projetos.push(p);
      return ok(p ? usar(projetos.find((x) => x.id === p.id)) : null);
    },
    listar: async () => { recusarLista('listarProjetos', 'Não foi possível ler os projetos.'); return [...projetos].sort((a, b) => uso(b) - uso(a)); },
    adicionar: async (caminho) => {
      if (esperas.adicionar) await demora('adicionar'); // a unidade que demora a responder
      return sumidos.has(caminho) ? { ok: false, erro: 'A pasta não existe.', codigo: 'inexistente' } : ok(usar(projetos.find((p) => p.caminho === caminho)));
    },
    // Como o main: fecha os terminais da pasta (sem o evento de encerrado, que não vem quando é a pessoa que fecha) e apaga as abas.
    remover: async (id) => {
      pedidos.remover.push(id);
      if (esperas.remover) await demora('remover');
      if (falhas.has('remover')) return erro;
      const i = projetos.findIndex((p) => p.id === id);
      if (i >= 0) projetos.splice(i, 1);
      for (let k = terminais.length - 1; k >= 0; k--) if (terminais[k].projetoId === id) terminais.splice(k, 1);
      return ok(null);
    },
    ramo: async () => ok('main'),
  },
  clis: {
    detectar: async () => {
      await demora('detectar');
      return Object.keys(NOMES).filter((t) => t !== 'comum').map((t) => ({ tipo: t, nome: NOMES[t], caminho: instaladas.includes(t) ? caminhos[t] ?? `C:\\${t}.cmd` : null, emDuvida: emDuvida.includes(t) }));
    },
  },
  caminhoDoArquivo: () => '',
  chat: apiChat,
  chatIa: apiChatIa,
  terminais: {
    // Terminal de administrador: nada é aberto aqui. falhar('admCancelado'): o Windows foi recusado; 'admSemPasta': o cmd sem cd; 'adm': erro.
    abrirAdm: async (projetoId, shell) => {
      pedidos.adm.push([projetoId, shell]);
      await demora('adm');
      if (falhas.has('admCancelado')) return { ok: false, erro: 'Cancelado no Windows', codigo: 'cancelado' };
      if (falhas.has('adm')) return erro;
      return ok({ pastaAplicada: !falhas.has('admSemPasta'), unidadeDeRede: falhas.has('admRede') });
    },
    // Como o main: { retomar } abre a CLI da aba pausada, na hora (falhar('retomar'): o main recusa); { substituir } troca a aba
    // pela de uma conversa nova, no mesmo lugar, com outro id (o de antes + "r"; falhar('substituir'): a pasta está fora do ar).
    // falhar('criar'): idem para o terminal novo.
    criar: async (projetoId, tipo, opcao) => {
      pedidos.criar.push(opcao === undefined ? [projetoId, tipo] : [projetoId, tipo, opcao]);
      if (opcao?.retomar !== undefined) {
        const t = terminais.find((x) => x.id === opcao.retomar);
        const recusa = falhas.has('retomar') || !t;
        if (!recusa) { t.pausada = false; t.estado = 'ocioso'; }
        await demora('criar');
        return recusa ? { ok: false, erro: 'Esta aba não tem conversa para retomar.' } : ok(registro(t));
      }
      if (opcao?.substituir !== undefined) {
        await demora('criar');
        if (falhas.has('substituir')) return { ok: false, erro: 'A pasta escolhida não existe ou não é uma pasta.', codigo: 'inexistente' };
        const i = terminais.findIndex((x) => x.id === opcao.substituir);
        if (i < 0) return { ok: false, erro: 'Terminal não encontrado.' };
        const t = { ...terminais[i], id: `${opcao.substituir}r`, nome: null, pausada: false, temConversa: false, estado: 'ocioso' };
        terminais.splice(i, 1, t);
        return ok(registro(t));
      }
      await demora('criar');
      if (falhas.has('criar')) return { ok: false, erro: 'Pasta não encontrada.', codigo: 'inexistente' };
      const n = 1 + Math.max(0, ...terminais.filter((t) => t.projetoId === projetoId).map((t) => parseInt(t.titulo, 10)));
      // { entrar }: a aba do login de uma conta, com o nome dela.
      const deLogin = opcao?.entrar === undefined ? {} : { nome: `Entrar · ${acharConta(opcao.entrar).nome}`, conta: opcao.entrar === tipo ? null : opcao.entrar };
      // Como o main: sem conta pedida, a da pasta.
      const pedida = opcao?.conta ?? (tipo === 'claude' || tipo === 'codex' ? contaDaPasta(projetoId, tipo) : null);
      const conta = pedida === tipo ? null : pedida;
      const t = { id: `p${projetoId}n${n}`, projetoId, tipo, titulo: `${n} · ${NOMES[tipo]}`, nome: null, conta, criadoEm: Date.now(), estado: 'ocioso', ...deLogin };
      terminais.push(t);
      return ok(registro(t));
    },
    listar: async (projetoId) => {
      await demora('listar');
      recusarLista('listarTerminais', 'Não foi possível listar os terminais.');
      for (const ate = Date.now() + (esperas.travarAoListar ?? 0); Date.now() < ate;); // a página ocupada: nada é atendido
      return terminais.filter((t) => t.projetoId === projetoId).map((t) => ({ ...registro(t), temConversa: t.temConversa === true }));
    },
    escrever: (id, dados) => { pedidos.escrever.push([id, dados]); },
    redimensionar: (id, cols, rows) => { pedidos.redimensionar.push([id, cols, rows]); },
    renomear: async (id, nome) => {
      pedidos.renomear.push([id, nome]);
      const t = terminais.find((x) => x.id === id);
      t.nome = nome || null;
      return ok(registro(t));
    },
    fechar: async (id) => {
      pedidos.fechar.push(id);
      await demora('fechar');
      terminais.splice(terminais.findIndex((t) => t.id === id), 1);
      for (const s of subagentes.filter((x) => x.terminalId === id)) encerrarSub(id, s.agentId, 'terminal');
      return ok(null);
    },
    // A saída guardada de cada terminal (falso.reproducao); com segurarReproduzir, a resposta espera soltarReproduzir.
    reproduzir: async (id) => {
      pedidos.reproduzir.push(id);
      if (reproduzirPreso) await new Promise((f) => { reproduzirPreso.push(f); });
      return { dados: reproducoes[id] ?? '', estado: terminais.find((t) => t.id === id)?.estado ?? 'encerrado' };
    },
    // Como o main: o estado do terminal, sem a saída guardada.
    estado: async (id) => { pedidos.estadoTerminal.push(id); return terminais.find((t) => t.id === id)?.estado ?? 'encerrado'; },
    colar: async () => { pedidos.colar++; return falhas.has('colar') ? erro : ok(null); },
    aoPronto: ouvir(ouvintes.pronto),
    aoRetomadaFalhou: ouvir(ouvintes.retomadaFalhou),
  },
  cpu: {
    // Guarda também se já havia quem ouvisse as medidas: a tela assina antes de ligar.
    ligar: async (ligar) => { pedidos.cpu.push([ligar, ouvintes.cpu.size]); return falhas.has('cpu') ? erro : ok(null); },
    aoMedir: ouvir(ouvintes.cpu),
  },
  subagentes: {
    estado: async () => {
      const retrato = structuredClone({ disponivel: motivoSemPaineis === null, motivo: motivoSemPaineis, ativos: subagentes }); // o da hora do pedido
      await demora('subagentes');
      return ok(retrato);
    },
    dispensar: async (terminalId, agentId) => { pedidos.dispensar.push([terminalId, agentId]); return ok(null); },
  },
  aoDados: ouvir(ouvintes.dados),
  aoEvento: ouvir(ouvintes.eventos),
  aoDadosSubagente: ouvir(ouvintes.subagentes),
});
const evento = (e) => { for (const cb of ouvintes.eventos) cb({ ...e, ts: Date.now() }); };
const acharSub = (terminalId, agentId) => subagentes.findIndex((s) => s.terminalId === terminalId && s.agentId === agentId);
function encerrarSub(terminalId, agentId, motivo = 'fim') {
  subagentes.splice(acharSub(terminalId, agentId), 1);
  evento({ tipo: 'subagente.encerrado', terminalId, agentId, motivo });
}
contextBridge.exposeInMainWorld('falso', {
  pedidos: () => structuredClone(pedidos),
  /** A situação de uma conta daqui em diante, e a IA instalada ou retirada com o app aberto. */
  conta: (id, situacao) => { situacoes[id] = situacao; },
  instalar: (ia, sim) => { const i = instaladas.indexOf(ia); if (sim && i < 0) instaladas.push(ia); else if (!sim && i >= 0) instaladas.splice(i, 1); },
  assinaturas: () => Object.values(ouvintes).reduce((n, o) => n + o.size, 0),
  demorar: (qual, ms) => { esperas[qual] = ms; },
  chat: {
    ouvintes: () => ouvintes.chat.size,
    /** Põe (ou troca) uma conversa guardada, pela página: uma conversa grande não cabe na linha de comando da janela. */
    conversa: (c) => { conversas.set(c.id, structuredClone(c)); },
    texto: textoChat,
    atividade: (id, atividade) => eventoChat({ tipo: 'atividade', conversaId: id, mensagemId: respondendo(id).id, atividade }),
    fim: fimChat,
    evento: eventoChat,
    recusar: (nome, erro) => { if (erro === null) delete recusas[nome]; else recusas[nome] = erro; },
    disponivel: (disponivel, motivo = null) => { situacaoChat = { disponivel, motivo }; },
    /** Instala, desinstala ou deixa velha uma IA, como se o main conferisse de novo. */
    ia: (ia, situacao) => { situacoesIas[ia] = situacao; situacaoChat = disponivelPelaIa(); },
  },
  falhar: (qual, sim) => { if (sim) falhas.add(qual); else falhas.delete(qual); },
  /** O erro de falhar('gravar'), como o main o escreve; null: "Falhou.". */
  erroAoGravar: (texto) => { erroAoGravar = texto; },
  /** `extra`: o resto da medida (RAM, pasta de cada terminal, computador), como o main manda; sem ele, só a CPU. */
  medir: (porTerminal, extra) => { for (const cb of ouvintes.cpu) cb(porTerminal ? { disponivel: true, porTerminal, ...extra } : { disponivel: false }); },
  dados: (id, texto) => { for (const cb of ouvintes.dados) cb(id, texto); },
  /** O main mandou terminal:pronto: a CLI retomada terminou de redesenhar a conversa. */
  pronto: (id) => { for (const cb of ouvintes.pronto) cb(id); },
  /** O main mandou terminal:retomada-falhou, com a última linha que a CLI escreveu (ou null). */
  retomadaFalhou: (id, linha = null) => { for (const cb of ouvintes.retomadaFalhou) cb(id, linha); },
  estado: (terminalId, estado) => {
    const t = terminais.find((x) => x.id === terminalId);
    if (t) t.estado = estado;
    evento({ tipo: 'terminal.estado', terminalId, estado });
  },
  nome: (terminalId, nome) => {
    const t = terminais.find((x) => x.id === terminalId);
    if (t) t.nome = nome;
    evento({ tipo: 'terminal.nome', terminalId, nome });
  },
  iniciarSub: (terminalId, agentId, agentType = 'Explore') => {
    subagentes.push({ terminalId, sessionId: 's', agentId, agentType, texto: '', entregues: 0, iniciadoEm: Date.now() });
    evento({ tipo: 'subagente.iniciado', terminalId, sessionId: 's', agentId, agentType, transcriptPath: 'x' });
  },
  textoSub: (terminalId, agentId, texto) => {
    const s = subagentes[acharSub(terminalId, agentId)];
    const inicio = s.entregues;
    s.texto += texto;
    s.entregues += texto.length;
    for (const cb of ouvintes.subagentes) cb({ terminalId, agentId, texto, inicio });
  },
  encerrarSub: (terminalId, agentId) => { encerrarSub(terminalId, agentId); },
  /** Por que os próximos Claudes abrem sem painéis; null: abrem com eles. */
  semPaineis: (motivo) => { motivoSemPaineis = motivo; },
  /** A pasta do projeto deixou de existir: abrir pela barra lateral falha, e ele sai dos recentes. */
  sumir: (caminho) => { sumidos.add(caminho); },
  /** O próximo "Abrir pasta…" devolve esta pasta (nova ou já no app), como se a pessoa a escolhesse no diálogo. */
  escolherDepois: (projeto) => { escolhida.push(projeto); },
  /** Um arquivo do projeto mudou no disco (null: foi apagado), e a vigia do main avisa. */
  mudarArquivo: (projetoId, caminho, dados) => {
    arquivos[projetoId] ??= { git: false, escondidas: {}, arquivos: {} };
    if (dados === null) delete arquivos[projetoId].arquivos[caminho]; else arquivos[projetoId].arquivos[caminho] = dados;
    for (const cb of ouvintes.arquivos) cb({ projetoId, caminhos: [caminho], git: false });
  },
  /** Uma pasta do projeto foi apagada (ou renomeada): os arquivos dela somem, e a vigia avisa só a pasta. */
  apagarPasta: (projetoId, pasta) => {
    for (const c of Object.keys(arquivos[projetoId]?.arquivos ?? {})) if (c.startsWith(`${pasta}/`)) delete arquivos[projetoId].arquivos[c];
    for (const cb of ouvintes.arquivos) cb({ projetoId, caminhos: [pasta], git: false });
  },
  /** O texto de um arquivo agora (como está no "disco" falso). */
  textoArquivo: (projetoId, caminho) => { const d = doProjeto(projetoId).arquivos[caminho]; return d ? textoDe(d) : null; },
  /** O main segurou o fechar da janela (ou o sair) porque há arquivo não salvo: a página pergunta. */
  pedirParaSair: () => { for (const cb of pedidosDeSair) cb(); },
  /** Muitos arquivos de uma vez, sem aviso da vigia (antes de abrir o painel): { caminho: dados }. Não passam pela linha de comando. */
  criarArquivos: (projetoId, mapa) => {
    arquivos[projetoId] ??= { git: false, escondidas: {}, arquivos: {} };
    Object.assign(arquivos[projetoId].arquivos, mapa);
  },
  /** Um aviso qualquer da vigia (ex.: { caminhos: null, git: false, vigia: true }). */
  avisoArquivos: (projetoId, m) => { for (const cb of ouvintes.arquivos) cb({ projetoId, ...m }); },
  /** As próximas leituras de arquivo leem o disco na hora, mas só respondem em soltarLer() (uma leitura lenta). */
  segurarLer: () => { lerPreso ??= []; },
  soltarLer: () => { const presas = lerPreso ?? []; lerPreso = null; for (const f of presas) f(); },
  lerPresos: () => lerPreso?.length ?? 0,
  /** A saída guardada do terminal, que reproduzir devolve: grande demais para a linha de comando da janela, vem pela página. */
  reproducao: (id, texto) => { reproducoes[id] = texto; },
  /** As próximas respostas de reproduzir só saem em soltarReproduzir(). */
  segurarReproduzir: () => { reproduzirPreso ??= []; },
  soltarReproduzir: () => { const presas = reproduzirPreso ?? []; reproduzirPreso = null; for (const f of presas) f(); },
  /** As próximas procuras por nome não olham tudo. 'limite': só por acharem demais; 'pasta': uma não se deixou ler, ou o tempo acabou. */
  pararFiltro: (motivo) => { filtroParou = motivo; },
  /** false: gravar não traz o aviso da vigia logo depois (a leitura presa é a única a caminho). */
  vigiaAoGravar: (sim) => { vigiaAoGravar = sim; },

  git: {
    /** Muda o estado do git do projeto (por fora do app, como num terminal) e avisa como a vigia do main. */
    mudar: (projetoId, parcial) => { Object.assign(gits[projetoId], parcial); avisarGit(projetoId); },
    /** A próxima chamada de `acao` responde isto (ex.: { ok: false, erro, detalhe }). */
    responder: (acao, resposta) => { respostasGit[acao] = resposta; },
    estado: (projetoId) => estadoGit(projetoId),
  },
  atualizacao: {
    /** O main mandou este evento; `situacao`: como fica a dele depois (o que instalar e procurar passam a ver). */
    evento: (e, situacao) => { if (situacao) situacaoAtualizacao.situacao = situacao; for (const cb of ouvintesAtualizacao) cb(structuredClone(e)); },
    /** O que a próxima procura devolve ({ ok, dados | erro }). */
    responder: (r) => { respostaProcura = r; },
  },
});
