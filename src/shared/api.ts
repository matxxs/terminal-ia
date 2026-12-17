import type { DadosSubagente, EstadoSubagentes, EstadoTerminal, Evento, TipoCli } from './eventos.ts';
import type { Projeto, TerminalReg } from '../main/db.ts';
import type { ApiChat, ApiIasChat } from './chat.ts';
import type { ApiContas } from './contas.ts';
import type { OpcaoCriar, TerminalLista } from './retomada.ts';
import type { Codificacao, FormatoGravar, LeituraArquivo, ListaAlterados, ListaPasta, MudancaArquivos, PedacoDesfazer, ResultadoFiltro } from './arquivos.ts';
import type { Quebra } from './codificar.ts';
import type { ApiGit } from './git.ts';
import type { EstadoAtualizacao, EventoAtualizacao, ResultadoInstalar, SituacaoAtualizacao } from './atualizacao.ts';

/**
 * Código de erro que o renderer trata de forma própria ('inexistente': a pasta do projeto sumiu; 'cancelado': a pessoa recusou a
 * confirmação do Windows, ou parou a sugestão da mensagem do commit, o puxar ou o enviar; 'mudou': o arquivo no disco não é mais o
 * que a aba leu, e nada foi gravado; 'codificacao': o arquivo só ASCII ganhou um acento e a pessoa precisa escolher o formato, e nada foi gravado).
 */
export type CodigoErro = 'inexistente' | 'cancelado' | 'mudou' | 'codificacao';
/** O que gravar, desfazer e trazer de volta devolvem: a versão nova e o formato em que o arquivo ficou (`quebra` null: nenhuma). */
export interface Gravado { versao: string; codificacao: Codificacao; quebra: Quebra | null }
/** `detalhe`: o texto original de quem falhou (o git), para mostrar abaixo do resumo em `erro`. */
export type Resp<T> = { ok: true; dados: T } | { ok: false; erro: string; codigo?: CodigoErro; detalhe?: string };
/** `emDuvida`: não foi achada, mas uma pasta do PATH não respondeu, e ela pode estar lá. */
export interface CliInfo { tipo: TipoCli; nome: string; caminho: string | null; emDuvida: boolean }
/**
 * Texto recente e estado do terminal, lidos no mesmo instante no main. `estado`: último emitido
 * (null se ainda não houve nenhum); terminal sem PTY (ex.: app reaberto) vem como 'encerrado'.
 */
export interface Reproducao { dados: string; estado: EstadoTerminal | null }
/** O computador inteiro, com todos os programas. Cada campo só vem quando foi medido. */
export interface ComputadorMedido {
  /** CPU de 0 a 100. */
  cpu?: number;
  /** Memória física em uso e total, em bytes. */
  ramUsada?: number;
  ramTotal?: number;
}
/**
 * Medição de CPU dos terminais: percentual do computador inteiro (todos os núcleos lógicos), de 0 a 100, somando o processo
 * raiz do terminal e tudo o que ele abriu. `porTerminal` tem uma entrada por terminal vivo, pelo id do terminal.
 * `disponivel: false`: o auxiliar de leitura falhou ou foi bloqueado; os terminais não são afetados.
 * Os campos opcionais só vêm quando medidos: `ramPorTerminal` (memória privada em uso, em bytes, da mesma árvore),
 * `projetoPorTerminal` (a pasta de cada terminal vivo, para o menu somar por pasta) e `computador`.
 * Os números são a média das últimas leituras (LEITURAS_NA_MEDIA, em main/cpu/ipc-cpu.ts).
 */
export type MedidaCpu =
  | { disponivel: true; porTerminal: Record<string, number>; ramPorTerminal?: Record<string, number>;
      projetoPorTerminal?: Record<string, number>; computador?: ComputadorMedido }
  | { disponivel: false };
export interface Api {
  config: { obter<T>(chave: string, padrao: T): Promise<T>; salvar(chave: string, valor: unknown): Promise<Resp<null>> };
  projetos: { escolher(): Promise<Resp<Projeto | null>>; adicionar(caminho: string): Promise<Resp<Projeto>>;
              /** Rejeita se o banco não responder: falha nunca vira lista vazia. */
              listar(): Promise<Projeto[]>; remover(id: number): Promise<Resp<null>>;
              /** Ramo git atual (SHA curto se destacado); null se a pasta não é repositório git. */
              ramo(id: number): Promise<Resp<string | null>> };
  clis: { detectar(): Promise<CliInfo[]> };
  /** A tela "CLIs e modelos": as contas de cada IA, a situação e o modelo delas. */
  contas: ApiContas;
  terminais: { /**
                * Sem opção: terminal novo, na conta da pasta (sem escolha, a Principal). `conta`: terminal novo nesta conta. `entrar`: uma aba só com o
                * login desta conta, no comando da própria IA; ela encerra quando ele acaba. `retomar`: a conversa guardada da aba pausada (o
                * main lê o código no banco; a tela nunca o tem). `substituir`: "Começar uma nova" no lugar da aba cuja conversa não
                * voltou; devolve a aba nova (outro id, mesmo título e lugar).
                */
               criar(projetoId: number, tipo: TipoCli, opcao?: OpcaoCriar): Promise<Resp<TerminalReg>>;
               /** `pausada`: aba de IA com conversa guardada e sem processo nesta execução do app; abrir a aba a retoma. Rejeita se o banco não responder. */
               listar(projetoId: number): Promise<TerminalLista[]>;
               escrever(id: string, dados: string): void; redimensionar(id: string, cols: number, rows: number): void;
               fechar(id: string): Promise<Resp<null>>; reproduzir(id: string): Promise<Reproducao>;
               /** O estado de reproduzir, sem a saída guardada: null antes do primeiro; encerrado sem PTY. */
               estado(id: string): Promise<EstadoTerminal | null>;
               /** Nome digitado (até 40 caracteres); vazio volta ao nome da CLI. Recusado no Claude, que dá o próprio nome. */
               renomear(id: string, nome: string): Promise<Resp<TerminalReg>>;
               /** Cola a área de transferência no que está com o foco da página. */
               colar(): Promise<Resp<null>>;
               /** Terminal retomado: a CLI terminou de redesenhar a conversa (500 ms sem saída) ou passaram 15 s. */
               aoPronto(cb: (id: string) => void): () => void;
               /** A conversa não voltou: o processo retomado terminou antes de ficar pronta (no máximo 15 s), ou nem abriu. `linha`: a última que a CLI escreveu. */
               aoRetomadaFalhou(cb: (id: string, linha: string | null) => void): () => void;
               /**
                * Abre o PowerShell ou o Prompt de Comando como administrador, numa janela própria do Windows, na pasta do projeto,
                * com a confirmação do Windows. dados.pastaAplicada false: o Prompt de Comando pode ter aberto em outra pasta.
                * unidadeDeRede true: a pasta está numa unidade de rede, que a janela de administrador pode não enxergar. Recusar a confirmação volta com codigo 'cancelado'.
                */
               abrirAdm(projetoId: number, shell: 'powershell' | 'cmd'): Promise<Resp<{ pastaAplicada: boolean; unidadeDeRede: boolean }>> };
  cpu: {
    /** Liga ou desliga a medição desta janela (recarregar ou fechar a janela desliga). Medidas chegam por aoMedir. */
    ligar(ligar: boolean): Promise<Resp<null>>;
    aoMedir(cb: (m: MedidaCpu) => void): () => void;
  };
  chat: ApiChat;
  /** Quem responde no Chat (Configurações). */
  chatIa: ApiIasChat;
  caminhoDoArquivo(arquivo: File): string;
  aoEvento(cb: (e: Evento) => void): () => void;
  aoDados(cb: (id: string, dados: string) => void): () => void;
  /**
   * Disponibilidade dos painéis e subagentes em andamento (reidrata a tela). Pode mudar, nos dois sentidos, a cada
   * Claude aberto, e nenhum evento avisa: releia depois de criar um. A resposta não tem ordem em relação às mensagens
   * de aoEvento e aoDadosSubagente: assine-as antes de pedir e junte o texto com parteNova (texto-subagente.ts).
   */
  subagentes: {
    estado(): Promise<Resp<EstadoSubagentes>>;
    /** A pessoa fechou o painel: o texto deste subagente não vem mais, nem em estado(). O evento do fim ainda vem. */
    dispensar(terminalId: string, agentId: string): Promise<Resp<null>>;
  };
  /** Texto novo do transcript de um subagente; sempre chega antes do evento subagente.encerrado. */
  aoDadosSubagente(cb: (d: DadosSubagente) => void): () => void;
  /**
   * Painel Arquivos e aba de arquivo (shared/arquivos.ts). Só dentro da pasta do projeto; caminhos com "/" a partir dela ("" é
   * a própria pasta). Grava só o arquivo que a página leu, e só se o disco ainda tem a `versao` lida (senão erro com código
   * 'mudou', e nada é gravado). Cada vigiar(id, true) precisa de um vigiar(id, false); recarregar a página desliga todos.
   */
  arquivos: {
    /** `esperar`: espera o git (a resposta sem ele pode vir com git 'lendo'). */
    listar(projetoId: number, pasta: string, esperar?: boolean): Promise<Resp<ListaPasta>>;
    filtrar(projetoId: number, texto: string): Promise<Resp<ResultadoFiltro>>;
    /** Todos os arquivos mudados do projeto (botão "Só alterados"); `esperar`: espera o git. */
    alterados(projetoId: number, esperar?: boolean): Promise<Resp<ListaAlterados>>;
    ler(projetoId: number, caminho: string, esperar?: boolean): Promise<Resp<LeituraArquivo>>;
    /** O Explorador com o arquivo selecionado; o arquivo nunca é aberto nem executado. */
    mostrarNaPasta(projetoId: number, caminho: string): Promise<Resp<null>>;
    /** Abre a pasta no Explorador; num arquivo, a pasta dele com ele selecionado. "" é a pasta do projeto. */
    abrirNoExplorador(projetoId: number, caminho: string): Promise<Resp<null>>;
    /** dados: ao ligar, se a pasta está sendo vigiada (false: a atualização automática não funciona agora). */
    vigiar(projetoId: number, ligar: boolean): Promise<Resp<boolean>>;
    aoMudar(cb: (m: MudancaArquivos) => void): () => void;
    /** Salvar: `texto` com "\n"; o main põe o formato e as quebras do arquivo. `formato.lida`: a codificação que a leitura
     * deu (o main só grava se lê os bytes do mesmo jeito). dados: a versão nova e o formato em que o arquivo ficou. */
    gravar(projetoId: number, caminho: string, texto: string, versao: string, formato: FormatoGravar): Promise<Resp<Gravado>>;
    /** Volta trechos (ou linhas deles) ao último commit. */
    desfazer(projetoId: number, caminho: string, versao: string, pedacos: PedacoDesfazer[]): Promise<Resp<Gravado>>;
    /** Devolve os bytes de antes do último desfazer, se o arquivo ainda está como ele deixou (`versao`). */
    trazerDeVolta(projetoId: number, caminho: string, versao: string): Promise<Resp<Gravado>>;
    /** A última aba do arquivo fechou: o main esquece que ele foi lido (não grava nem traz de volta até ser lido de novo). */
    esquecer(projetoId: number, caminho: string): Promise<Resp<null>>;
    /** Quantos arquivos a página tem editados e não salvos: com algum, fechar a janela ou sair espera a pergunta. */
    naoSalvos(quantos: number): Promise<Resp<null>>;
    /** A pessoa resolveu todos (salvou ou descartou): o fechar ou sair que esperava segue. */
    podeSair(): Promise<Resp<null>>;
    /** O main segurou um fechar ou sair: pergunte sobre os não salvos e chame podeSair() se a pessoa não voltar. */
    aoPedirParaSair(cb: () => void): () => void;
  };
  /** Painel Commit, menu do ramo e junção (shared/git.ts). Erros com o resumo em `erro` e o texto do git em `detalhe`. */
  git: ApiGit;
  /**
   * Atualização automática (shared/atualizacao.ts), só no app instalado. Assine aoEvento antes de pedir estado(): a
   * situação segue os eventos com aplicarEvento.
   */
  atualizacao: {
    estado(): Promise<Resp<EstadoAtualizacao>>;
    /** O botão "Procurar atualização"; no npm start e no portátil volta com o motivo. */
    procurar(): Promise<Resp<SituacaoAtualizacao>>;
    /**
     * "Reiniciar agora". Com terminais rodando e confirmado false, volta { terminaisVivos } sem instalar: pergunte e chame com true.
     * `naoSalvos`: quantos arquivos editados faltam salvar agora; com algum, a página pergunta antes (aoPedirParaSair).
     */
    instalar(confirmado: boolean, naoSalvos: number): Promise<Resp<ResultadoInstalar>>;
    aoEvento(cb: (e: EventoAtualizacao) => void): () => void;
  };
  /** Pastas trazidas do Terminal IA 0.1 nesta abertura (para o aviso); a segunda pergunta já volta 0. */
  importacao: { pendente(): Promise<Resp<number>> };
}
declare global { interface Window { api: Api } }
