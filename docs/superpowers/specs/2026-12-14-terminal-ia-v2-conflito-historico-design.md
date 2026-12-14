# Conflito com agente ou manual, Histórico e progresso do git

Data: 2026-12-14. Aprovado pelo usuário no chat ("ok pode seguir"), depois de pedir: no conflito, "duas opções, corrigir com
agente ou corrigir manual"; o agente definido num parâmetro de configuração ("exemplo /altis-git-merge"); a correção manual
"igual o Tortoise", com a lista de arquivos e, ao clicar, a comparação com "as mesmas opções"; "buscar histórico (...) data
ou o nome da branch"; e, ao "dar git sync, git pull e git push", uma janela "mostrando como está sendo enviado igual o
Tortoise". Escolhas feitas no chat: comparação em três partes (opção A), parâmetro com o contexto da junção depois do
comando (opção A), histórico do repositório inteiro (opção B), resultado = arquivo da pasta (abordagem 1), Conflitos e
Histórico em janela nova do Windows (recomendada e aceita).

Complementa `2026-12-11-terminal-ia-v2-git-design.md` (§4 Junção com conflito) e usa o editor e a aba de leitura de
`2026-12-11-terminal-ia-v2-arquivos-edicao-design.md`.

## Regra que vale para tudo

- Valem as regras do git no app: só comandos com argumentos, sem shell, com tempo limite, um de cada vez por projeto; nunca
  `--force`, `--no-verify`, `reset`, `clean`, `rebase`, `stash`, apagar ramo ou reescrever histórico. Erro do git aparece
  resumido em português, com o texto original logo abaixo.
- Semelhança com o TortoiseGit nos nomes, na disposição e nas ações, porque a equipe usa bastante a ferramenta. Nada da
  aparência dele é copiado: cores, ícones e fontes são os do app.
- Telas: cor por `var(--…)`, texto de 12px ou mais, alvos de 32px ou mais, foco visível, AA nos 13 temas, estado nunca só
  pela cor, `textContent`, textos em PT-BR, `prefers-reduced-motion`, sem dependência nova.

## Ordem de entrega

Um commit (ou mais) e testes por parte, nesta ordem:

1. Corrigir com agente e o parâmetro (§1).
2. Janela de progresso e Sincronizar (§2).
3. Base das janelas novas (§3) e o Histórico (§4).
4. Conflitos: lista (§5) e comparação em três partes (§6).

## 1. Corrigir com agente

- Painel Commit, seção "Com conflito": "Resolver com o Claude" passa a "Corrigir com agente"; ao lado, "Corrigir
  manualmente" (abre a janela Conflitos, §5). "Desfazer a junção" e "Concluir a junção" ficam como estão. O aviso "A junção
  parou: N arquivos com conflito" e "Nada foi perdido" continua.
- Configurações → Parâmetros: campo "Comando do agente de conflito", chave `conflito.comandoAgente`, vazio por padrão.
  Ajuda: "Vazio: o pedido padrão vai para a IA do Chat. Preenchido (ex.: /altis-git-merge): o comando vai na frente do
  pedido." Aceita uma linha, até 80 caracteres, sem aspas, `%` nem `!` e sem `-` no começo (viraria uma opção da CLI) (a regra de `seguroNoComando`, porque o texto vai como
  argumento da linha de comando). A tela confere ao digitar e o processo principal confere de novo ao salvar (a chave entra
  na lista aceita por `config:salvar`).
- Ao clicar, abre um terminal novo da IA do Chat no projeto, como hoje:
  - vazio: o pedido de hoje (arquivos de texto com conflito, os que ela não deve mexer, o que é proibido);
  - preenchido: `<comando> <pedido de hoje>`, num argumento só. O texto depois do comando chega à skill como argumento.
- A dica do botão diz o que vai acontecer: "Abre o Claude com /altis-git-merge" ou "Abre o Claude com o pedido padrão"
  (com o nome da IA do Chat, não "Claude" fixo).
- O parâmetro vale para todos os projetos (as configurações do app são globais). Num projeto sem a skill, a IA responde que
  não conhece o comando; o app não tenta adivinhar.

## 2. Janela de progresso e Sincronizar

- Abre, dentro da janela que pediu, em: Buscar (pelo botão), Puxar, Enviar, Publicar, Juntar e Sincronizar. A busca
  automática ao abrir o painel continua silenciosa (`fetch --quiet`, sem janela).
- Conteúdo, de cima para baixo:
  - título do que acontece ("Puxando de origin/main", "Enviando para origin/main", "Juntando feature/x em main");
  - a linha do comando, como o app a executou (`git push --progress -- origin main:main`);
  - barra de progresso com a fase e a porcentagem quando o git informa ("Recebendo objetos: 45%"); sem porcentagem, barra
    indeterminada (parada com `prefers-reduced-motion`, com o texto "em andamento");
  - a saída do git em tempo real, em fonte de terminal: linhas com `\r` atualizam a última linha, como no terminal; a saída
    dos hooks e as linhas `remote:` aparecem junto;
  - ao terminar, "✓ Concluído" ou "✗ Falhou" com o resumo em português (o `resumirErro` de hoje) e o texto do git abaixo.
- Botões: "Cancelar" enquanto roda; "Fechar" (e Esc) depois. Caixa "Fechar sozinho quando der certo", guardada em
  `git.progresso.fecharSozinho` (padrão: desmarcada).
- Cancelar encerra o git e os processos filhos dele (no Windows, a árvore do processo). Depois do cancelamento: "Cancelado.
  O git foi interrompido." e, no envio, "o servidor pode ter recebido parte; Buscar mostra como ficou". O estado do painel é
  relido.
- Depois de Puxar ou Sincronizar com commits novos: botão "Ver o que chegou" (abre o Histórico filtrado pelo intervalo
  `antes..depois` da HEAD, §4).
- Juntar que para com conflito: "A junção parou: N arquivos com conflito", com "Corrigir manualmente" e "Corrigir com
  agente" (§1).
- O git das operações com servidor passa a rodar em fluxo (`spawn`, sem shell), com `--progress`, o mesmo ambiente de hoje
  (`GIT_TERMINAL_PROMPT=0`, `LC_ALL=C`…) e o tempo limite de 180 s contado desde a última saída do git, não desde o começo.
  Leitura e commit seguem em buffer, como hoje. Juntar um ramo local (`merge`, sem servidor) usa a mesma janela, com a saída
  mostrada no fim.
- Sincronizar (novo), no painel Commit ao lado de Buscar, Puxar e Enviar, e no menu do ramo:
  - pergunta uma vez: "Puxar de origin/main e enviar N commits?" (sem nada a enviar: "Puxar de origin/main?");
  - na mesma janela, em duas etapas: Puxar (`pull --ff-only --no-rebase --progress`), depois Enviar (`push --progress`);
  - ramos divergidos: o Puxar falha e a janela para com "Os ramos divergiram: use Juntar origin/main em main", sem enviar;
  - ramo sem servidor: vira Publicar, com a mesma pergunta de hoje;
  - nada a puxar nem a enviar: "Já está em dia".

## 3. Janelas novas (base)

- `src/main/janelas.ts`: abre a janela de um tipo (`historico`, `conflitos`) para um projeto. Uma por tipo e projeto; pedir
  de novo traz a aberta para a frente e aplica o filtro novo (ex.: o arquivo no Histórico).
- Mesmas `webPreferences` da principal (preload, `contextIsolation`, `sandbox`, sem `nodeIntegration`), `window.open` negado,
  navegação para fora bloqueada. Carrega `src/renderer/ferramenta.html`, que monta só a ferramenta do tipo. O tipo, o projeto
  e o filtro vêm do processo principal por IPC (o registro das janelas), não da URL.
- Título: "Histórico · <projeto>" e "Conflitos · <projeto> · main ← feature/x". Mesmo ícone e tema da principal; trocar o
  tema troca nas janelas abertas.
- Lembram tamanho, posição e se estavam maximizadas (`janela.historico.posicao`, `janela.conflitos.posicao`); fora de todas
  as telas, abrem centralizadas na tela da principal.
- Fecham junto com o app. Remover o projeto fecha as janelas dele.
- Trava dos canais: a checagem `j.webContents !== e.sender` dos canais de git e de arquivos vira uma tabela "tipo de janela →
  canais permitidos". A principal continua com todos. Histórico: só leitura de git (estado, ramos, log, detalhe do commit).
  Conflitos: leitura de git, as versões do conflito, as escolhas de conflito que já existem (lado, manter, apagar, marcar como
  resolvido), desfazer e concluir a junção, corrigir com agente (o terminal abre na principal, que vem para a frente), ler e
  salvar só os arquivos em conflito do projeto. Canal fora da tabela ou projeto diferente do da janela: recusado e registrado
  no log.
- Avisos: o estado do git vai para a principal e para as janelas abertas do projeto; arquivo salvo numa janela avisa as
  outras.
- Um arquivo só fica editável numa janela por vez: o processo principal guarda quem tem mudanças não salvas em cada arquivo.
  A outra janela mostra o arquivo só para leitura, com o aviso "Com mudanças não salvas na janela Conflitos" (ou "numa aba da
  janela principal"). Uma aba sem mudanças recarrega quando o arquivo é salvo na outra janela.
- Sair do app com mudanças não salvas na janela Conflitos entra na confirmação de sair (`close-confirmation`).

## 4. Histórico (como o "Show Log")

- Abre pelo menu do ramo ("Histórico…"), pelo painel Commit, pela janela Conflitos (rodapé e cada arquivo, filtrado pelo
  arquivo) e pela janela de progresso ("Ver o que chegou", filtrado pelo intervalo).
- Filtros no topo:
  - Ramo: "Ramo atual (main)" (padrão), "Todos os ramos" (`--branches --remotes --tags`) ou um ramo local ou remoto, com
    digitação para filtrar a lista (vinda de `for-each-ref`);
  - De e Até: datas; "De" vale desde 00:00 e "Até" até 23:59:59 do dia, no horário do computador;
  - Procurar, com "em": mensagem (`-i -F --grep=`), autor (`-i -F --author=`), hash (4 a 64 caracteres hexadecimais; mostra
    o commit se existir) ou arquivo (`--follow -- <arquivo>`, segue renomeação);
  - o intervalo de "Ver o que chegou" aparece como etiqueta removível ("Só o que chegou às 10:32 ✕").
- Mudar um filtro cancela a busca anterior e busca de novo.
- Lista: hash curto, mensagem (primeira linha) com etiquetas dos ramos e tags que apontam para o commit, autor, data (formato
  do app). Junção marcada com "⑂" e o texto "junção" no nome acessível. 200 por vez, com "Carregar mais"
  (`--max-count=200 --skip=N`).
- Detalhe do commit selecionado, embaixo: mensagem inteira, autor e e-mail, data, hash (copiável), pais (clicáveis); os
  arquivos do commit com A, M, D, R; clicando num arquivo, o que mudou nele, só para leitura, com cor e marcas +/−. Para junção,
  as mudanças contra o primeiro pai.
- Botão direito no commit: "Copiar hash" e "Copiar mensagem". Nada que mude o repositório.
- Comandos (todos `log`, já permitido):
  - lista: `log --format=<campos separados por \x1f, registros por \x1e> --date=iso-strict` + filtros + `--end-of-options
    <ramo|intervalo>` + `-- <arquivo>`;
  - arquivos do commit: `log -1 --name-status --format= --diff-merges=first-parent --end-of-options <hash>`;
  - mudança de um arquivo: `log -1 -p --no-color --no-ext-diff --no-textconv --format= --diff-merges=first-parent
    --end-of-options <hash> -- <arquivo>` (vale também para o primeiro commit do repositório).
- Segurança: o texto digitado vai sempre num argumento só (`--grep=<texto>`); ramo só se estiver no `for-each-ref`; hash e
  intervalo só com 4 a 64 caracteres hexadecimais; data só `AAAA-MM-DD`; o arquivo depois de `--`. `--output`, `-o`,
  `--ext-diff` e `--textconv` são recusados pelo `permitido()`.

## 5. Conflitos: a lista (como o "Resolve")

- "Corrigir manualmente" (painel Commit e janela de progresso) abre a janela Conflitos do projeto.
- Topo: "Junção de feature/x em main · 3 de 5 resolvidos".
- Lista: caminho, tipo ("os dois mudaram", "os dois criaram", "apagado de um lado", "binário", "submódulo") e situação ("C ·
  2 blocos", "✓ pronto" sem marcas e ainda não marcado, "✓ resolvido" depois do `add`). Os resolvidos nesta janela continuam
  na lista enquanto ela estiver aberta; reabrindo, a lista mostra só os que ainda estão em conflito no git. O conflito DD
  fica de fora, como hoje.
- Ações (botões na linha e botão direito):
  - "Comparar e corrigir" (clique, Enter): abre a comparação (§6); só arquivo de texto;
  - "Usar o meu (main)" e "Usar o que chega (feature/x)": `checkout --ours|--theirs -- <arquivo>` e `add -- <arquivo>`;
    pergunta antes: "Troca o arquivo inteiro pela versão de main. O que você editou nele se perde.";
  - "Marcar como resolvido": `add -- <arquivo>`; recusado com marcas de conflito ("ainda há 2 blocos de conflito");
  - "Histórico do arquivo": abre o Histórico filtrado pelo arquivo;
  - apagado de um lado e binário: as mesmas escolhas do "Escolher…" de hoje; submódulo: "resolva pelo terminal", sem ação.
- Rodapé: "Corrigir com agente", "Histórico", "Desfazer a junção" (pede confirmação) e "Concluir a junção" (mesmas regras de
  hoje: nenhum "C" e `diff --cached --check --no-relative`). Concluída ou desfeita a junção, a janela diz isso e oferece
  "Fechar".
- A lista acompanha o estado do git (o mesmo aviso do painel Commit).
- A leitura das marcas (`marcarConflitos`, hoje em `src/renderer/git/conflito-logica.ts`) passa para `src/shared/`, para o
  processo principal recusar "Marcar como resolvido" com marcas.

## 6. Conflitos: a comparação em três partes (como o TortoiseGitMerge)

- Ao abrir um arquivo, a lista vira uma coluna estreita à esquerda (nome e "C"/"✓"); a comparação ocupa o resto.
- Partes:
  - em cima, à esquerda: "O que chega: feature/x" (`:3:`); à direita: "O seu: main" (`:2:`); só leitura;
  - embaixo: "Resultado", o arquivo da pasta, no editor do app (`montarEditor`), com os blocos marcados e nomeados como hoje.
- Versões lidas com `cat-file blob :1:<arquivo>`, `:2:` e `:3:`, decodificadas como os outros arquivos do app
  (`src/main/arquivos/texto.ts`). Sem `:1:` (o arquivo não existia na base), a parte diz isso e as linhas não são coloridas
  contra a base.
- Nas partes de cima: linhas que o ramo mudou em relação à base com fundo de cor e marca na margem (`+`, `~`); bloco em
  conflito com rótulo "conflito 2 de 5". Diferença calculada por `src/shared/diff-linhas.ts`.
- Barra de ações:
  - "◀ Conflito anterior" (Shift+F8) e "Próximo conflito ▶" (F8);
  - no bloco em que está o cursor do Resultado: "Usar o bloco 'o que chega'", "Usar o bloco 'o seu'", "O seu antes do que
    chega", "O que chega antes do seu";
  - "Usar o arquivo inteiro: o que chega" e "… o seu": trocam só o texto do Resultado (não roda `checkout`);
  - Desfazer (Ctrl+Z) e Refazer (Ctrl+Y); cada ação acima é um passo só;
  - Salvar (Ctrl+S): grava o arquivo da pasta mantendo codificação e quebras de linha, pelo mesmo caminho de salvar de hoje;
  - "Marcar como resolvido": salva se preciso e faz `add`; recusado com bloco restante; depois passa ao próximo arquivo com
    "C";
  - "Histórico do arquivo".
- Botão direito num bloco das partes de cima: "Usar este bloco", "Usar este antes do outro", "Usar este depois do outro".
- Rodapé: "Conflito 2 de 5 · 3 resolvidos · UTF-8 · CRLF".
- Rolagem: ir para um conflito leva as três partes até ele; rolar o Resultado arrasta as de cima usando os blocos como pontos
  de alinhamento (o trecho de cada lado do bloco é achado na versão inteira daquele lado, a partir do bloco anterior); entre
  dois blocos, ou se o bloco foi editado e não é mais achado, a rolagem é proporcional.
- Funções puras, sem DOM, em `src/shared/`: aplicar a escolha num bloco (um lado, os dois em ordem; descarta a parte base do
  estilo diff3), achar o bloco em cada lado, colorir contra a base.
- Fechar a janela com mudanças não salvas pergunta "Salvar", "Descartar" ou "Cancelar".
- Arquivo binário ou acima do limite do editor não abre na comparação; a lista oferece só as escolhas de lado.
- F8 e Shift+F8: conferir no plano que não colidem com atalhos que já existem; se colidirem, o plano escolhe outros e a spec
  é ajustada.

## 7. Comandos git novos

- `cat-file blob :1:<arquivo>`, `:2:`, `:3:`: forma exata no `permitido()`, arquivo relativo, sem `-` no começo, dentro do
  repositório e em conflito.
- `log` com as opções da §4 (formato, `--date=iso-strict`, `--max-count`, `--skip`, `--since`, `--until`, `-i`, `-F`,
  `--grep=`, `--author=`, `--follow`, `--branches`, `--remotes`, `--tags`, `--name-status`, `-p`, `--diff-merges=first-parent`,
  `--end-of-options`); recusa `--output`, `-o`, `--ext-diff`, `--textconv`.
- `fetch`, `pull` e `push` com `--progress` (só pela janela de progresso).
- Nenhum comando novo muda o repositório; as escritas continuam as de hoje (`checkout --ours|--theirs -- <arquivo>`,
  `add -- <arquivo>`, `rm -- <arquivo>`, `merge --abort`, `commit`).

## 8. Testes (`node --test`)

- Repositórios temporários (`test/apoio/git-real.ts`), com um repositório local no papel do servidor; nada toca os
  repositórios reais nem a rede.
- §1: validação do parâmetro (aceita `/altis-git-merge`; recusa aspas, `%`, `!`, quebra de linha, mais de 80); pedido com e
  sem comando; dica com o nome da IA.
- §2: leitura das linhas de progresso (fase, porcentagem, `\r`, `remote:`); tempo limite por inatividade; cancelamento
  encerra o processo; Sincronizar: em dia, só puxar, puxar e enviar, divergido (não envia), sem servidor (vira Publicar).
- §3: tabela de canais por janela (Histórico não salva arquivo; Conflitos não salva arquivo fora do conflito; projeto
  diferente é recusado); uma janela por tipo e projeto; arquivo editável numa janela só.
- §4: filtros de ramo, data, mensagem, autor, hash e arquivo com renomeação; recusa de ramo inventado, `--output` e data
  inválida; paginação; detalhe e mudança de arquivo, inclusive no primeiro commit e em junção.
- §5 e §6: leitura dos estágios (com e sem base); escolhas de bloco (um lado, os dois em ordem, estilo diff3, CRLF); achar o
  bloco nos lados; "Marcar como resolvido" recusado com marcas; "Usar o meu" e "Usar o que chega" com `add`.
- Um teste prova que nenhum comando novo usa `--force`, `--no-verify` ou opção recusada.

## Fora do escopo

- Desenho do grafo dos ramos no Histórico (só a marca de junção).
- Blame, comparar dois commits quaisquer, e ações que mudam o repositório a partir do Histórico (checkout, revert,
  cherry-pick, reset, criar ramo ou tag).
- Linhas de preenchimento para alinhar as três partes linha a linha (pode vir depois, só nas partes de cima).
- Resolver conflito de submódulo no app.
- Parâmetro do agente por projeto.

## Pronto quando

1. "Corrigir com agente" usa o comando do parâmetro com o contexto da junção, ou o pedido de hoje com o parâmetro vazio.
2. Buscar, Puxar, Enviar, Publicar, Juntar e Sincronizar mostram a janela de progresso com a saída em tempo real, cancelam,
   e o Sincronizar para sem enviar quando os ramos divergiram.
3. Histórico e Conflitos abrem em janelas próprias, uma por projeto, com a trava de canais por tipo de janela.
4. O Histórico filtra por ramo, data, mensagem, autor, hash e arquivo, e mostra os arquivos e as mudanças de cada commit.
5. A janela Conflitos lista os arquivos com as ações do "Resolve" e compara em três partes com as ações do TortoiseGitMerge,
   sem perder o que o git já juntou nem o que foi editado na pasta.
6. `npm test` passa, com os testes da §8.
