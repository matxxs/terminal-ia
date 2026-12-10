// Estado do Chat durante a vida da janela (puro, sem DOM): conversas abertas, rascunhos, histórico e respostas em
// andamento. Sair da tela ou trocar de conversa não perde nada, porque os eventos do main continuam chegando aqui.
//
// Os eventos vêm em ordem entre si, mas não em relação às respostas das chamadas: um pedaço, ou até o fim da resposta, pode
// chegar antes de enviar() responder, e o que abrir() traz do banco pode ser mais velho ou mais novo que os pedaços. Por
// isso o que veio por eventos (`vivos`) fica separado do que veio das chamadas (`base`), e combinar() junta os dois.
//
// Um pedaço que começa dentro do texto pode ser um trecho refeito pelo Claude, ou um que abrir() já trazia. Não é preciso
// saber qual: cada pedaço corta no seu `inicio` e continua dali, e os eventos, que vêm todos e em ordem, refazem o mesmo
// texto que o main tem. Do que veio da chamada só se usa o que está antes do menor `inicio`, que nenhum deles mudou.
import type { Resp } from '../../shared/api.ts';
import { iaDaMensagem } from '../../shared/chat.ts';
import type { ApiChat, ApiIasChat, AtividadeChat, ConversaChat, EnvioChat, EventoChat, IaChat, IasChat, MensagemChat } from '../../shared/chat.ts';
import { TITULO_VAZIO, juntarRascunho, prepararPergunta, situacaoDoEnvio, tituloDaPergunta, type SituacaoEnvio } from './chat-logica.ts';

export interface MensagemTela extends Pick<MensagemChat, 'papel' | 'texto' | 'estado' | 'erro'> {
  /** Identidade na tela: a mesma do envio ao fim, embora o id do banco só chegue com a resposta do main. */
  readonly chave: string;
  id: string | null;
  atividade: AtividadeChat | null;
  /** false: a resposta terminou, mas o banco não a gravou. */
  salva: boolean;
  /** Quem respondeu (ou vai responder). Nas perguntas não quer dizer nada. */
  ia: IaChat;
}

/** A resposta de uma IA que não é o Claude leva o nome dela; a do Claude, nada (como no banco). */
function comIa(m: MensagemChat, ia: IaChat): MensagemChat {
  const { ia: antes, ...resto } = m;
  void antes;
  return ia === 'claude' ? resto : { ...resto, ia };
}

export interface ConversaTela {
  /** null: nova, ainda sem a primeira pergunta gravada. */
  readonly id: string | null;
  /** null: ainda não lidas do banco. */
  readonly mensagens: readonly MensagemTela[] | null;
  readonly rascunho: string;
  /** O último pedido (enviar, tentar de novo, parar) foi recusado: aparece junto do campo. */
  readonly erro: string | null;
  readonly erroAoAbrir: string | null;
  readonly parando: boolean;
  /** Onde a pessoa estava lendo; null: no fim. */
  readonly rolagem: number | null;
}

export interface Historico {
  conversas: ConversaChat[];
  /** O termo do resultado que está na tela, e não o que ainda é procurado. Vazio: a lista inteira. */
  busca: string;
  situacao: 'carregando' | 'pronto' | 'falhou';
  /** Muda quando há o que redesenhar. */
  versao: number;
}

export interface OuvinteChat {
  /** 'texto': chegou um pedaço de resposta, o que pode acontecer dezenas de vezes por segundo. */
  aoMudar(oQue: 'tudo' | 'texto'): void;
  /** Uma resposta terminou. `aberta`: na conversa que está na tela. */
  aoTerminar(m: MensagemChat, aberta: boolean): void;
}

interface Interna extends MensagemTela { base: MensagemChat }
interface Conversa {
  id: string | null; mensagens: Interna[] | null; rascunho: string; erro: string | null; erroAoAbrir: string | null; parando: boolean; rolagem: number | null;
  /** Pedido ao main ainda sem resposta. */
  pedido: 'enviar' | 'refazer' | null;
  lendo: boolean;
  /** Enviadas por esta janela enquanto a conversa era lida do banco: entram se a leitura não as trouxer. */
  aguardando: Interna[];
}
/** O que os eventos disseram de uma resposta: o texto do menor `inicio` em diante, a atividade e o fim. */
interface Vivo { conversaId: string; trecho: { inicio: number; texto: string } | null; atividade: AtividadeChat | null; final: { mensagem: MensagemChat; salva: boolean } | null; anunciado: boolean }

const ESPERA_BUSCA_MS = 300;

function combinar(base: MensagemChat, vivo: Vivo | undefined): Pick<MensagemTela, 'texto' | 'estado' | 'erro' | 'atividade' | 'salva' | 'ia'> {
  if (vivo?.final) {
    const { texto, estado, erro } = vivo.final.mensagem;
    return { texto, estado, erro, atividade: null, salva: vivo.final.salva, ia: iaDaMensagem(vivo.final.mensagem) };
  }
  const { texto, estado, erro } = base;
  const ia = iaDaMensagem(base);
  // Já terminou no banco: os pedaços que ainda chegam são de antes.
  if (!vivo || estado !== 'escrevendo') return { texto, estado, erro, atividade: null, salva: true, ia };
  const t = vivo.trecho;
  const emenda = t !== null && t.inicio <= texto.length;
  return { texto: emenda ? texto.slice(0, t.inicio) + t.texto : texto, estado, erro, atividade: vivo.atividade, salva: true, ia };
}

async function pedir<T>(fn: () => Promise<Resp<T>>, falha: string): Promise<Resp<T>> {
  try { return await fn(); } catch { return { ok: false, erro: falha }; }
}

const FALHA_ESCOLHA = 'Não foi possível trocar a IA do Chat.';

/**
 * `aoFalhar`: um pedido foi recusado e a pessoa não está vendo a conversa dele. `apiIas`: quem responde (sem ela, o Claude);
 * a escolha é feita em Configurações, ou aqui, quando a escolhida sumiu e a outra está pronta.
 */
export function criarEstadoChat(api: ApiChat, aoFalhar: (texto: string) => void, apiIas?: ApiIasChat) {
  const ouvintes = new Set<OuvinteChat>();
  const porId = new Map<string, Conversa>();
  const internas = new Map<string, { m: Interna; c: Conversa }>();
  const vivos = new Map<string, Vivo>();
  const lista = new Map<string, ConversaChat>();
  const apagadas = new Set<string>();
  const mudadas = new Map<string, number>(); // quando um evento falou de cada conversa
  let relogio = 0;
  let chaves = 0;
  let versao = 0;
  let situacaoLista: Historico['situacao'] = 'carregando';
  let pedidoLista = 0;
  let busca = '';
  let pedidoBusca = 0;
  let resultado: { busca: string; ids: string[] } | null = null;
  let buscaFalhou = false;
  let timerBusca: ReturnType<typeof setTimeout> | undefined;
  let motivo: string | null = null;
  let ias: IasChat | null = null;
  const escolhida = (): IaChat => ias?.escolhida ?? 'claude';

  const criarConversa = (id: string | null): Conversa =>
    ({ id, mensagens: id === null ? [] : null, rascunho: '', erro: null, erroAoAbrir: null, parando: false, rolagem: null, pedido: null, lendo: false, aguardando: [] });
  let vazia = criarConversa(null); // a "Nova conversa", com o rascunho dela
  let aberta = vazia;

  const mudou = (oQue: 'tudo' | 'texto' = 'tudo'): void => { for (const o of ouvintes) o.aoMudar(oQue); };
  const mudouLista = (): void => { versao++; };

  const criarInterna = (base: MensagemChat, id: string | null): Interna =>
    ({ chave: `m${++chaves}`, id, papel: base.papel, base, ...combinar(base, id === null ? undefined : vivos.get(id)) });
  const local = (papel: MensagemChat['papel'], texto: string, estado: MensagemChat['estado'], ia: IaChat = 'claude'): Interna =>
    criarInterna(comIa({ id: '', conversaId: '', papel, texto, estado, erro: null, criadaEm: Date.now() }, ia), null);
  const recalcular = (m: Interna): void => { Object.assign(m, combinar(m.base, m.id === null ? undefined : vivos.get(m.id))); };

  const ocupada = (c: Conversa): boolean => c.pedido !== null || c.mensagens?.at(-1)?.estado === 'escrevendo';
  const situacao = (c: Conversa): SituacaoEnvio =>
    situacaoDoEnvio({ texto: c.rascunho, ocupada: ocupada(c), disponivel: motivo === null, pronta: c.mensagens !== null && !c.lendo });

  /** O item da tela passa a ser esta mensagem do banco. */
  function ligar(c: Conversa, m: Interna, base: MensagemChat): void {
    if (m.id !== null && m.id !== base.id) { internas.delete(m.id); vivos.delete(m.id); }
    m.id = base.id;
    m.base = base;
    internas.set(base.id, { m, c });
    recalcular(m);
    const v = vivos.get(base.id);
    if (v?.final) terminou(v);
  }

  /** `desde`: a hora do pedido. O que um evento disse depois dela é mais novo do que esta resposta. */
  function receberConversa(nova: ConversaChat, desde: number): void {
    if (apagadas.has(nova.id) || (mudadas.get(nova.id) ?? 0) > desde) return;
    lista.set(nova.id, nova);
    mudouLista();
  }
  function marcar(id: string, p: Partial<ConversaChat>): void {
    const atual = lista.get(id);
    if (!atual) return;
    lista.set(id, { ...atual, ...p });
    mudadas.set(id, ++relogio);
    mudouLista();
  }

  function recusar(c: Conversa, erro: string, aviso: string): void {
    c.erro = erro;
    if (c !== aberta || ouvintes.size === 0) aoFalhar(`${aviso} ${erro}`);
  }

  function enviar(): void {
    const c = aberta;
    if (situacao(c) !== 'pode' || c.mensagens === null) return;
    const texto = prepararPergunta(c.rascunho);
    const pergunta = local('pessoa', texto, 'completa');
    const resposta = local('claude', '', 'escrevendo', escolhida());
    c.mensagens.push(pergunta, resposta);
    Object.assign(c, { rascunho: '', erro: null, rolagem: null, pedido: 'enviar' });
    if (c === vazia) vazia = criarConversa(null);
    const desde = relogio;
    mudou();
    void pedir(() => api.enviar(c.id, texto), 'Não foi possível enviar a pergunta.').then((r) => {
      c.pedido = null;
      if (c.id !== null && apagadas.has(c.id)) return;
      if (r.ok) receberEnvio(c, pergunta, resposta, r.dados, desde);
      else {
        c.mensagens = c.mensagens!.filter((m) => m !== pergunta && m !== resposta);
        c.parando = false;
        // Conversa nova que não chegou a existir: volta a ser a "Nova conversa", ou entrega a pergunta à que está no lugar.
        let dona = c;
        if (c.id === null) {
          if (c === aberta) { c.rascunho = juntarRascunho(texto, juntarRascunho(c.rascunho, vazia.rascunho)); vazia = c; }
          else { dona = vazia; dona.rascunho = juntarRascunho(juntarRascunho(texto, c.rascunho), dona.rascunho); }
        } else c.rascunho = juntarRascunho(texto, c.rascunho);
        recusar(dona, r.erro, `A pergunta “${tituloDaPergunta(texto)}” não foi enviada.`);
      }
      mudou();
    });
  }

  function receberEnvio(c: Conversa, pergunta: Interna, resposta: Interna, d: EnvioChat, desde: number): void {
    const { id } = d.conversa;
    if (apagadas.has(id)) { if (aberta === c) aberta = vazia; return; }
    let dona = c;
    const outra = porId.get(id);
    if (outra && outra !== c) { // a pessoa a abriu pelo histórico antes desta resposta
      dona = outra;
      outra.rascunho = juntarRascunho(c.rascunho, outra.rascunho);
      outra.parando ||= c.parando;
      if (aberta === c) aberta = outra;
      if (outra.mensagens === null) outra.aguardando = [pergunta, resposta];
      else if (!outra.mensagens.some((m) => m.id === d.resposta.id)) outra.mensagens.push(pergunta, resposta);
    } else { c.id = id; porId.set(id, c); }
    receberConversa(d.conversa, desde);
    ligar(dona, pergunta, d.pergunta);
    ligar(dona, resposta, d.resposta);
    if (resposta.estado !== 'escrevendo') { dona.parando = false; marcar(id, { respondendo: false }); }
    if (dona.parando) pedirParada(dona);
  }

  function tentarDeNovo(): void {
    const c = aberta;
    const ultima = c.mensagens?.at(-1);
    if (c.id === null || c.lendo || c.pedido !== null || motivo !== null || ultima?.papel !== 'claude') return;
    if (ultima.estado !== 'erro' && ultima.estado !== 'parada') return;
    const antes = { base: ultima.base, vivo: ultima.id === null ? undefined : vivos.get(ultima.id) };
    const id = c.id;
    if (ultima.id !== null) vivos.delete(ultima.id); // a resposta nova pode ter o mesmo id
    ultima.base = comIa({ ...ultima.base, texto: '', estado: 'escrevendo', erro: null }, escolhida());
    recalcular(ultima);
    Object.assign(c, { erro: null, rolagem: null, pedido: 'refazer' });
    const desde = relogio;
    mudou();
    void pedir(() => api.tentarDeNovo(id), 'Não foi possível tentar de novo.').then((r) => {
      c.pedido = null;
      if (apagadas.has(id)) return;
      if (r.ok) {
        receberConversa(r.dados.conversa, desde);
        ligar(c, ultima, r.dados.resposta);
        if (ultima.estado !== 'escrevendo') { c.parando = false; marcar(id, { respondendo: false }); }
        if (c.parando) pedirParada(c);
      } else {
        ultima.base = antes.base;
        if (ultima.id !== null && antes.vivo) vivos.set(ultima.id, antes.vivo);
        recalcular(ultima);
        c.parando = false;
        recusar(c, r.erro, 'Não foi possível refazer a resposta.');
      }
      mudou();
    });
  }

  function pedirParada(c: Conversa): void {
    const id = c.id!;
    void pedir(() => api.parar(id), 'Não foi possível parar a resposta.').then((r) => {
      if (r.ok || !c.parando) return; // com ok, quem encerra é o evento final
      c.parando = false;
      recusar(c, r.erro, 'A resposta não foi interrompida.');
      mudou();
    });
  }
  function parar(): void {
    const c = aberta;
    if (!ocupada(c) || c.parando) return;
    c.parando = true;
    c.erro = null;
    if (c.pedido === null) pedirParada(c); // senão, assim que o main disser qual é a conversa
    mudou();
  }

  /** Parou de responder e o fim não chegou: o banco sabe como ficou. */
  const precisaReler = (c: Conversa): boolean =>
    c.pedido === null && c.mensagens?.at(-1)?.estado === 'escrevendo' && lista.get(c.id!)?.respondendo === false;

  function abrir(id: string): void {
    if (apagadas.has(id)) return;
    let c = porId.get(id);
    if (!c) { c = criarConversa(id); porId.set(id, c); }
    aberta = c;
    if (!c.lendo && (c.mensagens === null || precisaReler(c))) ler(c, id);
    mudou();
  }
  function ler(c: Conversa, id: string): void {
    c.lendo = true;
    c.erroAoAbrir = null;
    const desde = relogio;
    void pedir(() => api.abrir(id), 'Não foi possível abrir a conversa.').then((r) => {
      c.lendo = false;
      if (apagadas.has(id)) return;
      if (r.ok) {
        receberConversa(r.dados.conversa, desde);
        const antigas = new Map([...(c.mensagens ?? []), ...c.aguardando].map((m) => [m.id, m]));
        const lidas = r.dados.mensagens.map((base) => {
          const m = antigas.get(base.id) ?? criarInterna(base, base.id);
          antigas.delete(base.id);
          ligar(c, m, base);
          return m;
        });
        c.mensagens = [...lidas, ...c.aguardando.filter((m) => antigas.has(m.id))];
        c.aguardando = [];
      } else if (c.mensagens === null) c.erroAoAbrir = r.erro;
      mudou();
    });
  }

  function esquecer(id: string): void {
    if (apagadas.has(id)) return;
    apagadas.add(id);
    lista.delete(id);
    const c = porId.get(id);
    porId.delete(id);
    for (const [m, v] of vivos) if (v.conversaId === id) vivos.delete(m);
    for (const [m, x] of internas) if (x.c === c) internas.delete(m);
    if (c && aberta === c) aberta = vazia;
    mudouLista();
    mudou();
  }

  function carregar(): void {
    const este = ++pedidoLista;
    const desde = relogio;
    void pedir(() => api.listar(), '').then((r) => {
      if (este !== pedidoLista) return;
      if (r.ok) {
        const vieram = new Set(r.dados.map((c) => c.id));
        for (const id of lista.keys()) if (!vieram.has(id) && (mudadas.get(id) ?? 0) <= desde) lista.delete(id);
        for (const c of r.dados) receberConversa(c, desde);
        situacaoLista = 'pronto';
      } else if (situacaoLista !== 'pronto') situacaoLista = 'falhou';
      mudouLista();
      mudou();
    });
    if (situacaoLista === 'falhou') { situacaoLista = 'carregando'; mudouLista(); mudou(); }
  }

  function buscar(texto: string): void {
    busca = texto.trim();
    const este = ++pedidoBusca;
    clearTimeout(timerBusca);
    timerBusca = undefined;
    if (busca === '') {
      resultado = null;
      buscaFalhou = false;
      mudouLista();
      mudou();
      return;
    }
    const [procurada, desde] = [busca, relogio];
    void pedir(() => api.listar(procurada), '').then((r) => {
      if (este !== pedidoBusca) return;
      if (r.ok) {
        for (const c of r.dados) receberConversa(c, desde);
        resultado = { busca: procurada, ids: r.dados.map((c) => c.id) };
        buscaFalhou = false;
      } else buscaFalhou = resultado?.busca !== procurada; // ao refazer a mesma busca, o resultado de antes ainda serve
      mudouLista();
      mudou();
    });
  }
  /** O que foi escrito ou renomeado pode ter entrado ou saído da busca aberta. */
  function refazerBusca(): void {
    if (busca === '' || timerBusca !== undefined) return;
    timerBusca = setTimeout(() => buscar(busca), ESPERA_BUSCA_MS);
  }

  function vivoDe(id: string, conversaId: string): Vivo {
    let v = vivos.get(id);
    // Os eventos vêm em ordem: depois do fim, o que chega é de outra tentativa com o mesmo id.
    if (!v || v.final) { v = { conversaId, trecho: null, atividade: null, final: null, anunciado: false }; vivos.set(id, v); }
    return v;
  }
  function terminou(v: Vivo): void {
    const { mensagem } = v.final!;
    const dona = internas.get(mensagem.id)?.c;
    // Ainda sem dona com um envio pendente: pode ser a resposta dele. ligar() avisa quando souber.
    if (v.anunciado || (!dona && [aberta, ...porId.values()].some((c) => c.pedido !== null))) return;
    v.anunciado = true;
    if (dona) dona.parando = false;
    for (const o of ouvintes) o.aoTerminar(mensagem, dona !== undefined && dona === aberta);
  }

  function receber(e: EventoChat): void {
    const conversaId = e.tipo === 'mensagem' ? e.mensagem.conversaId : e.tipo === 'conversa' ? e.conversa.id : e.conversaId;
    if (apagadas.has(conversaId)) return;
    switch (e.tipo) {
      case 'texto': {
        const v = vivoDe(e.mensagemId, conversaId);
        const m = internas.get(e.mensagemId)?.m;
        const t = v.trecho;
        if (t === null || e.inicio < t.inicio) v.trecho = { inicio: e.inicio, texto: e.texto };
        else if (e.inicio <= t.inicio + t.texto.length) t.texto = t.texto.slice(0, e.inicio - t.inicio) + e.texto;
        // Senão, um pedaço se perdeu: fica o que já está na tela, e o fim traz o texto inteiro.
        v.atividade = null;
        if (m) { recalcular(m); mudou('texto'); }
        return;
      }
      case 'atividade': {
        if (e.atividade === null && vivos.get(e.mensagemId)?.final) return;
        vivoDe(e.mensagemId, conversaId).atividade = e.atividade;
        const m = internas.get(e.mensagemId)?.m;
        if (m) { recalcular(m); mudou('texto'); }
        return;
      }
      case 'mensagem': {
        const v = vivoDe(e.mensagem.id, conversaId);
        v.final = { mensagem: e.mensagem, salva: e.salva };
        v.trecho = null;
        const m = internas.get(e.mensagem.id)?.m;
        if (m) recalcular(m);
        marcar(conversaId, { respondendo: false });
        refazerBusca();
        mudou();
        terminou(v);
        return;
      }
      case 'conversa':
        lista.set(conversaId, e.conversa);
        mudadas.set(conversaId, ++relogio);
        mudouLista();
        refazerBusca();
        mudou();
        return;
      case 'apagada':
        esquecer(conversaId);
    }
  }
  api.aoEvento(receber);

  return {
    ouvir(o: OuvinteChat): () => void { ouvintes.add(o); return () => { ouvintes.delete(o); }; },
    aberta: (): ConversaTela => aberta,
    titulo(): string {
      const primeira = aberta.mensagens?.[0];
      return (aberta.id !== null ? lista.get(aberta.id)?.titulo : undefined) ?? (primeira ? tituloDaPergunta(primeira.texto) : TITULO_VAZIO);
    },
    /** Há uma resposta em andamento na conversa aberta. */
    ocupada: (): boolean => ocupada(aberta),
    situacao: (): SituacaoEnvio => situacao(aberta),
    /** Por que o Chat não pode ser usado; null: pode. */
    indisponivel: (): string | null => motivo,
    historico(): Historico {
      if (busca !== '' && buscaFalhou) return { conversas: [], busca, situacao: 'falhou', versao };
      if (busca === '' || resultado === null) return { conversas: [...lista.values()], busca: '', situacao: situacaoLista, versao };
      return { conversas: resultado.ids.flatMap((id) => lista.get(id) ?? []), busca: resultado.busca, situacao: 'pronto', versao };
    },
    rascunhar(texto: string): void { aberta.rascunho = texto; aberta.erro = null; mudou(); },
    guardarRolagem(c: ConversaTela, rolagem: number | null): void { (c as Conversa).rolagem = rolagem; },
    nova(): void { aberta = vazia; mudou(); },
    abrir, enviar, tentarDeNovo, parar, carregar, buscar,
    /** Devolve o motivo se não deu certo. */
    async renomear(id: string, titulo: string): Promise<string | null> {
      const r = await pedir(() => api.renomear(id, titulo), 'Não foi possível renomear a conversa.');
      if (!r.ok) return r.erro;
      marcar(id, { titulo: r.dados.titulo }); // só o nome: o resto pode ter mudado enquanto isso
      mudou();
      return null;
    },
    async apagar(id: string): Promise<string | null> {
      const r = await pedir(() => api.apagar(id), 'Não foi possível apagar a conversa.');
      if (!r.ok) return r.erro;
      esquecer(id);
      return null;
    },
    conferir,
    /** Quem responde a próxima pergunta. */
    responde: escolhida,
    /** A outra IA, pronta, quando a escolhida não pode ser usada; null: nada a oferecer. */
    alternativa(): IaChat | null {
      if (motivo === null || ias === null) return null;
      return ias.opcoes.find((o) => o.ia !== ias!.escolhida && o.situacao === 'pronta')?.ia ?? null;
    },
    /** Devolve o motivo se não deu certo. */
    async escolher(ia: IaChat): Promise<string | null> {
      if (!apiIas) return FALHA_ESCOLHA;
      const r = await pedir(() => apiIas.escolher(ia), FALHA_ESCOLHA);
      if (!r.ok) return r.erro;
      ias = r.dados;
      mudou();
      await conferir();
      return null;
    },
  };

  /** A IA escolhida está neste computador? Se não der para saber, fica o que se sabia: o envio dirá. */
  async function conferir(): Promise<void> {
    const leitura = apiIas ? pedir(() => apiIas.ler(), '') : null;
    const r = await pedir(() => api.disponivel(), '');
    const i = leitura && await leitura;
    let mudouAlgo = false;
    if (i?.ok && JSON.stringify(i.dados) !== JSON.stringify(ias)) { ias = i.dados; mudouAlgo = true; }
    if (r.ok) {
      const novo = r.dados.disponivel ? null : r.dados.motivo ?? 'O Chat usa o Claude Code, que não foi encontrado neste computador.';
      if (novo !== motivo) { motivo = novo; mudouAlgo = true; }
    }
    if (mudouAlgo) mudou();
  }
}
export type EstadoChat = ReturnType<typeof criarEstadoChat>;
