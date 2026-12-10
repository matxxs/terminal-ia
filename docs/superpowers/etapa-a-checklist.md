# Checklist manual da etapa A (Terminal IA v2)

Roteiro para conferir o app na mão. Marque cada item; se algo não bater com o "Esperado", veja a seção final.

## 0. Preparação

- [ ] Em `C:\GitHub\terminal_ia_v2`, rode `npm start` (compila e abre o Electron).
  Esperado: abre uma janela com o título "Terminal IA v2". Ela roda ao lado do 0.1.9 sem conflito, porque usa a pasta de dados própria `terminal-ia-v2`.
- [ ] Para repetir o primeiro uso, feche o app por completo e apague a pasta `terminal-ia-v2` em `%APPDATA%`.

## 1. Primeiro uso, identidade e saudação

- [ ] Na primeira abertura, a tela de boas-vindas pede o seu nome.
  Esperado: título "Bem-vindo ao Terminal IA", campo "Seu nome" (até 40 caracteres) com o botão "Continuar"; nome vazio, só com espaços ou só com caracteres invisíveis mostra o erro junto ao campo.
- [ ] Salve um nome (ex.: "Ana Souza"). Aperte `Enter` duas vezes seguidas.
  Esperado: um único aviso "Nome salvo."; o título muda para a saudação pela hora local ("Bom dia, Ana" das 5h às 11h, "Boa tarde, Ana" das 12h às 17h, "Boa noite, Ana" no resto); o avatar da lateral e o rodapé dela mostram "AS" e "Ana Souza"; o botão passa a ser "Salvar".
- [ ] Clique no seu nome, no pé da barra lateral: abre "Configurações" (o mesmo que o item com a engrenagem em "MINHA CONTA"). Troque o nome no campo "Nome" (botão "Salvar nome") e volte ao Início.
  Esperado: a saudação e a lateral usam o nome novo. O campo não está mais em "Aparência e temas".

## 2. Teclado e foco

- [ ] Aperte `Tab` repetidamente desde o início da página.
  Esperado: o primeiro foco é o link "pular" (skip link) para o conteúdo principal; ele aparece na tela. `Enter` nele leva o foco ao `<main>`.
- [ ] Continue com `Tab` por toda a interface (lateral, painéis, botões).
  Esperado: todo item interativo recebe foco, sempre com contorno visível, na ordem visual, sem armadilha (dentro do terminal, a saída é pelo `F6`, seção 6; na fila de terminais de um painel, `Tab` para só num item e as setas andam entre eles, seção 5).

## 3. Abrir pasta (projeto) e recentes

- [ ] Clique em "Abrir pasta…" e escolha uma pasta no diálogo nativo do Windows.
  Esperado: o projeto aparece na lateral e a tela de terminais abre. O cabeçalho é uma linha só (até 40px de altura): o nome do projeto, o caminho e, ao lado, em fonte mono, "ramo <nome do ramo>" (ex.: "ramo main") se a pasta for um repositório git, ou "sem git" se não for. Em HEAD destacado aparecem os 7 primeiros caracteres do commit. Caminho ou ramo longos terminam em reticências; parando o mouse em cima aparece o texto inteiro. À direita ficam "Novo terminal" (com texto) e dois botões só com ícone e dica: "Recolher todos" (setas) e "Fechar projeto" (pasta com um traço).
- [ ] Abra também uma pasta que seja um worktree do git (o `.git` dela é um arquivo).
  Esperado: o ramo do worktree aparece normalmente.
- [ ] Feche o projeto (botão "Fechar projeto", o ícone de pasta com um traço) e, em outra pasta, arraste-a do Explorer para a zona "Arraste uma pasta aqui ou".
  Esperado: ao soltar, a pasta abre como projeto, igual ao botão. Soltar um arquivo (não pasta) mostra um aviso, sem quebrar.
- [ ] Pasta que sumiu: com o app aberto, renomeie no Explorer a pasta de um projeto já aberto antes. No Início, clique nesse projeto em "Recentes".
  Esperado: aviso "A pasta <caminho> não existe mais e foi removida dos recentes."; o projeto some dos recentes e da lateral, e o foco vai para "Escolher pasta…".
- [ ] Repita com outro projeto renomeado, desta vez clicando nele na lateral (de qualquer tela).
  Esperado: o mesmo aviso; o projeto some da lateral e o app volta ao Início.

## 4. Terminais lado a lado

- [ ] Use "Novo terminal" e crie um Claude Code.
  Esperado: no seletor, CLI que não está instalada aparece marcada "não encontrada" e não pode ser escolhida; "Terminal" (o terminal comum) fica sempre disponível, por último. Os nomes são os mesmos em todo o app: "Claude Code", "Codex", "Gemini", "OpenCode" e "Terminal".
- [ ] Crie também um terminal comum.
  Esperado: cada CLI tem o seu painel, e os dois aparecem lado a lado. Cada painel tem só um cabeçalho fino (logo, nome da CLI, número do terminal, status em texto e, à direita, renomear, recolher, maximizar e fechar) e o terminal logo abaixo, sem caixa de mensagem. Os terminais são numerados no projeto ("Claude Code #1", "Terminal #2"); fechando o 1 e criando outro, o novo recebe o número 3 (nunca repete um número em uso). Ao criar um terminal, o foco já vai para dentro dele: dá para digitar na hora.
- [ ] Crie mais um Claude Code.
  Esperado: nenhum painel novo. O do Claude passa a se chamar "Claude Code x2" e mostra o terminal novo ("#3"); o anterior continua rodando, fora da vista. O painel do terminal comum fica como estava.
- [ ] Crie terminais de CLIs diferentes até ter 1, 2, 3, 4 e 5 painéis e observe a área a cada passo (janela em 1280x800).
  Esperado: os painéis ocupam toda a altura entre o cabeçalho e a barra inferior, sem rolagem da página e sem margens em volta, sempre na mesma ordem: Claude Code, Codex, Gemini, OpenCode, Terminal. 1 painel: ocupa a área toda. 2: duas colunas lado a lado. 3: o primeiro alto à esquerda e os outros dois empilhados à direita. 4: grade 2x2. 5: colunas automáticas (cada uma com pelo menos 360px) e linhas de mesma altura. Entre os painéis há só uma divisória fina de 2px, sem cantos arredondados nem sombra; o painel com o foco dentro ganha o contorno na cor de destaque. O texto de cada terminal se reajusta ao novo tamanho.
- [ ] Observe o texto de status em cada painel (é o do terminal à vista).
  Esperado, conforme o que acontece: "Trabalhando" (saída ativa), "Aguardando" (ocioso), "Precisa da sua resposta" (CLI fez uma pergunta), "Encerrado" (processo terminou), "Indisponível" (o terminal não conseguiu iniciar, por exemplo pasta apagada ou CLI removida depois de aberta). O status muda sozinho.
- [ ] Observe a barra inferior da tela.
  Esperado: uma linha fina (até 28px) com as contagens ("3 terminais · 1 em execução · 0 painéis recolhidos"), que acompanham os painéis, e as dicas ("F6 sai do terminal para o próximo cartão ou Novo terminal", "Ctrl+Shift+C copia e Ctrl+Shift+V cola no terminal", "Os terminais continuam rodando se você fechar o app"). A dica do F6 aparece sempre, mesmo na janela no tamanho mínimo com a barra lateral aberta (se faltar espaço, as contagens é que ganham reticências); as outras dicas que não couberem somem inteiras (nunca cortadas pela metade). O status de cada terminal fica no painel dele.

## 5. Painéis

- [ ] Com dois Claude Code e um Codex, clique em "Claude Code x2".
  Esperado: os terminais abrem para a direita, no mesmo cabeçalho, no lugar do número: "#1" e "#3", cada um com o ponto de cor do seu status. O da vista tem uma barra embaixo, e o texto do status dele continua ao lado. O terminal não muda de tamanho nem de lugar. No Codex, com um terminal só, o nome é texto simples, sem "x1".
- [ ] Clique em "#1" e depois em "#3".
  Esperado: o painel mostra o terminal escolhido e o foco vai para dentro dele: dá para digitar na hora. A fila continua aberta. O texto do outro está todo lá quando você volta, inclusive o que chegou enquanto ele estava fora da vista, na mesma posição de rolagem. Trocar não faz a CLI se redesenhar nem muda o status.
- [ ] Clique de novo em "Claude Code x2"; depois abra a fila, troque de tela ou de projeto e volte.
  Esperado: o clique fecha a fila. Ao voltar, cada painel mostra o terminal que você tinha escolhido e a fila como você a deixou (até fechar o app; ao abrir o app, as filas começam fechadas).
- [ ] Só com o teclado: com o foco em "Claude Code x2", `Enter`, `Tab`, setas para os lados, `Home` e `End`.
  Esperado: `Enter` ou `Espaço` abre e fecha; `Tab` entra na fila pelo terminal à vista; setas, `Home` e `End` só andam; `Enter` ou `Espaço` escolhe. `Esc` na fila a fecha e devolve o foco a "Claude Code x2".
- [ ] Faça um Claude que está fora da vista pedir uma resposta (ex.: uma permissão).
  Esperado: aparece o aviso "1 · Claude Code precisa da sua resposta" e o título do painel ganha um "!" ("Claude Code x2 !"; na dica do mouse e no leitor de tela, "Claude Code, 2 terminais, 1 precisa da sua resposta"). Na fila aberta, o item dele também tem o "!". O terminal à vista não troca sozinho.
- [ ] Crie Claudes até ter 8 ou mais, alguns com nome comprido, e abra a fila.
  Esperado: nomes compridos terminam em reticências (inteiros na dica do mouse). O que não cabe rola de lado dentro do cabeçalho (roda do mouse ou setas do teclado), com "‹" e "›" nas pontas quando há mais. O cabeçalho não cresce e os botões da direita não saem do lugar.
- [ ] "Recolher" / "Expandir" em um painel; "Recolher todos" / "Expandir todos".
  Esperado: o rótulo do botão ("Recolher Claude Code", falado pelo leitor de tela e mostrado na dica do mouse) e a seta (para cima recolhe, para baixo expande) acompanham o estado; o painel recolhido sai da grade e vai para a faixa acima dela, só com o cabeçalho (32px), e a grade se reorganiza com os que ficaram. A altura da faixa não muda quando um status muda. Com outro painel maximizado, expandir um recolhido sai do modo maximizado, e o painel expandido aparece com o foco no botão dele.
- [ ] Recolha o painel do Claude, clique em "Claude Code x2" e escolha um terminal; repita com o Codex maximizado.
  Esperado: abrir a fila não expande o painel. Escolher expande, sai do maximizado que o esconderia e leva o foco para dentro do terminal escolhido.
- [ ] Maximizar um painel e restaurar.
  Esperado: o painel ocupa a área. `Esc` sai do modo maximizado quando o foco está fora do terminal (ex.: nos botões do cabeçalho); com o foco dentro do terminal o `Esc` vai para a CLI e não restaura (use o botão de restaurar, ou `F6` e depois `Esc`).
- [ ] Feche um terminal vivo (dica "Fechar 3 · Claude Code": fecha o da vista), com outros no mesmo painel; depois feche até não sobrar nenhum.
  Esperado: pede confirmação; ao confirmar, o painel mostra o terminal seguinte dele, ou o anterior, e o foco vai ao cabeçalho desse painel. Com um terminal só, o título volta a "Claude Code". Fechando o último do painel, ele some e o foco vai ao cabeçalho do painel vizinho; fechando o último do projeto, ao botão "Novo terminal". Terminal encerrado fecha sem confirmar.

- [ ] Renomear: clique no lápis do cabeçalho de um painel (dica "Renomear 1 · Claude Code"), digite "revisor de PR" e aperte `Enter`.
  Esperado: abre a janela "Renomear 1 · Claude Code" com o campo "Nome do terminal" já preenchido e selecionado (até 40 caracteres). Ao salvar, o cabeçalho passa a "#1 · revisor de PR", as dicas dos botões e a fila usam o nome novo na hora, e o foco vai para dentro do terminal.
- [ ] Abra de novo com clique duplo no "#1 · revisor de PR" (no cabeçalho ou na fila) e aperte `Esc`; depois abra, apague o texto e salve.
  Esperado: `Esc` desiste sem mudar nada. Salvar vazio volta a mostrar só o número ("#1").
- [ ] Dê um nome a um terminal, saia por completo (bandeja > "Sair") e abra de novo.
  Esperado: o nome continua lá.

## 6. Digitar no terminal, F6, copiar e colar

- [ ] A digitação acontece direto no terminal: clique dentro dele (ou chegue lá pelo `F6`) e digite.
  Esperado: não existe outra caixa de texto; o que você digita vai para o programa do terminal. Clicar no cabeçalho do painel (fora dos botões), na faixa de aviso ou na margem também põe o foco no terminal à vista naquele painel; o `F6` seguinte continua a partir dele.
- [ ] Com o foco dentro do terminal (xterm), aperte `Tab`.
  Esperado: o `Tab` fica dentro do terminal (vai para o programa), não sai.
- [ ] Aperte `F6` várias vezes, depois `Shift+F6`.
  Esperado: do terminal, `F6` vai ao cabeçalho do próximo painel (ao título "Claude Code x2"; com um terminal só, ao botão "Recolher"); outro `F6` entra no terminal à vista desse painel; depois do último painel, `F6` volta aos botões do cabeçalho da página ("Novo terminal"). `Shift+F6` faz o caminho inverso (do terminal, vai ao cabeçalho do mesmo painel). Painel recolhido continua sendo uma parada pelo cabeçalho dele (o terminal dele é pulado); com um painel maximizado, só ele (e os recolhidos) entram no caminho. A dica "F6 sai do terminal para o próximo cartão ou Novo terminal" aparece no rodapé, e o leitor de tela anuncia ao entrar no terminal como sair dele (num terminal encerrado, anuncia também a faixa de aviso e que ele é só leitura).
- [ ] Selecione um texto no terminal com o mouse e aperte `Ctrl+Shift+C`; cole em outro programa (ex.: Bloco de Notas).
  Esperado: o texto selecionado foi copiado. Copie algo em outro programa e, com o foco no terminal, aperte `Ctrl+Shift+V`: o texto é colado no terminal. `Ctrl+C` sozinho continua interrompendo o programa do terminal. A dica "Ctrl+Shift+C copia e Ctrl+Shift+V cola no terminal" aparece no rodapé, e o leitor de tela a anuncia ao entrar no terminal.
- [ ] No terminal comum, digite um comando (ex.: `dir`) e aperte `Enter`.
  Esperado: o comando roda normalmente.
- [ ] Experimente o Claude Code e o Codex: dentro do terminal de cada um, escreva uma pergunta curta e aperte `Enter`.
  Esperado: `Enter` envia a mensagem normalmente e a CLI começa a responder (é o próprio campo da CLI, sem intermediário do app).

## 7. Fechar a janela e reabrir

- [ ] Com terminais vivos, feche a janela no X.
  Esperado: o app continua na bandeja (ícone ao lado do relógio, com a dica "Terminal IA v2"); os terminais seguem rodando; uma notificação "Terminal IA v2" avisa isso na primeira vez.
- [ ] Clique no ícone da bandeja para reabrir (ou use "Abrir Terminal IA v2" no menu dele).
  Esperado: os painéis mostram o texto recente de cada terminal (só neste caso, com o app ainda vivo na bandeja, o texto anterior continua visível).
- [ ] Saia por completo (menu da bandeja > "Sair") e abra de novo com `npm start`.
  Esperado: os terminais antigos aparecem como "Encerrado", com uma faixa compacta acima do terminal explicando como continuar e a área do terminal vazia (o texto anterior não é guardado entre execuções). Digitar dentro de um terminal encerrado não faz nada.

## 8. Temas

- [ ] Quem já usava o app: abra "Aparência e temas" logo depois de atualizar.
  Esperado: o tema de antes continua aplicado e, com os importados, aparece em "Instalados (N)", junto de Grafite e Claro.
- [ ] Na aba "Explorar biblioteca", clique em "Baixar" no Dracula e depois em "Aplicar".
  Esperado: "Baixar" não usa internet; o botão vira "Aplicar" e o número de "Instalados" sobe. Ao aplicar, o cartão mostra "Em uso ✓" e o botão "Em uso". Só com o teclado, o foco fica no mesmo botão.
- [ ] Baixe e aplique cada um dos 12 temas: Grafite, Claro, Dracula, Nord, Tokyo Night, Catppuccin Mocha, One Dark, Gruvbox Dark, Solarized Dark, Solarized Light, GitHub Light, Catppuccin Latte.
  Esperado: tudo legível em todos (lateral, painéis, cartões, botões, avisos, a zona "Arraste uma pasta aqui"); nos temas claros (Claro, Solarized Light, GitHub Light, Catppuccin Latte) o texto do terminal também é legível (nada branco sobre claro). A prévia de cada cartão mantém as cores do próprio tema. O item aberto na barra lateral se destaca do resto em todos.
- [ ] Busque por nome e por autor no campo "Buscar tema ou autor…" (ex.: "ethan") e use Todos, Escuros e Claros, em "Explorar biblioteca" e em "Instalados".
  Esperado: a lista filtra enquanto você digita, sem diferenciar acento nem maiúscula, e a quantidade é anunciada pelo leitor de tela. Sem resultado, aparece "Nenhum tema encontrado. Mude a busca ou o filtro."
- [ ] Em "Instalados", remova um tema da biblioteca que não está em uso e, depois, o que está em uso.
  Esperado: o primeiro sai na hora e volta a mostrar "Baixar" em "Explorar biblioteca"; o segundo pede confirmação e o app volta ao Grafite. Grafite e Claro não têm "Remover".
- [ ] Importar tema válido: "Importar arquivo de tema…" e escolha um arquivo `.json` com este conteúdo:

```json
{
  "id": "meu-tema-verde",
  "nome": "Meu Tema Verde",
  "autor": "Eu",
  "escuro": true,
  "fundo": "#1e1f23",
  "painel": "#2c2d31",
  "principal": "#323338",
  "borda": "#4a4c53",
  "bordaCampo": "#7d818c",
  "texto": "#f2f3f5",
  "suave": "#c4c7ce",
  "acento": "#14532d",
  "acentoTexto": "#86efac",
  "sobreAcento": "#ffffff",
  "verde": "#4ade80",
  "amarelo": "#fbbf24",
  "vermelho": "#f87171"
}
```

  Esperado: a aba "Instalados" abre com o tema, marcado "Importado" e com o botão "Remover", e ele pode ser aplicado.
- [ ] Importar tema inválido: o mesmo JSON, mas com `"id": "baixo-contraste"`, `"texto": "#33343a"` e `"suave": "#34353b"` (contraste muito baixo).
  Esperado: a importação é recusada e TODOS os erros de contraste aparecem listados (texto e suave sobre fundo, painel e principal), não só o primeiro. Teste também um JSON malformado e uma cor fora do formato `#rrggbb`.
- [ ] Remover o tema importado ("Remover" > confirmar "Remover tema").
  Esperado: some da lista; se estava em uso, o app volta ao tema Grafite.
- [ ] Na aba "Criar o meu", escolha um tema em "Começar de", dê um nome e mude algumas cores, pela amostra e pelo campo `#rrggbb`.
  Esperado: a prévia muda na hora e o tema do app não. "Salvar tema" e o que falta para salvar ficam sempre à vista, embaixo. Na janela mínima, com a barra lateral aberta, a prévia fica presa no alto enquanto as cores rolam.
- [ ] Clique em "Salvar tema" sem dar um nome. Depois troque o "Tipo" de um tema escuro para "Claro".
  Esperado: o campo do nome fica marcado e recebe o foco. Com o tipo trocado aparece "O fundo da tela é escuro. Confira se o tipo é mesmo Claro.", e mesmo assim dá para salvar.
- [ ] Ponha em "Texto" uma cor parecida com a do fundo (ex.: `#555555` a partir do Grafite).
  Esperado: "Contraste mínimo" lista a cor, com os valores em português; clicar nela leva ao campo. Enquanto houver cor na lista, o tema não é salvo.
- [ ] Com mudanças não salvas, clique em outra aba, em um item da barra lateral, em outro projeto e em "Cancelar".
  Esperado: cada um pergunta "Sair sem salvar?"; `Esc` ou "Continuar editando" mantém tudo como estava.
- [ ] Corrija a cor e salve. Depois use "Editar" e "Remover" no tema criado.
  Esperado: ele entra em "Instalados" como "Criado por você", com o seu nome como autor. Salvar a edição do tema em uso atualiza o app na hora.

## 9. Acessibilidade e janela

- [ ] Windows: Configurações > Acessibilidade > Efeitos visuais > desligue "Efeitos de animação". Reabra o app.
  Esperado: nada anima nem pisca (transições, fila de terminais, indicadores de status, avisos).
- [ ] Ligue o Narrador (`Win+Ctrl+Enter`) e percorra a interface.
  Esperado: dos status dos terminais, ele anuncia só "<terminal> precisa da sua resposta" e "Não foi possível iniciar <terminal>" (Indisponível); as outras mudanças (Trabalhando, Aguardando, Encerrado) ficam no texto do painel, sem anúncio. Ele também anuncia as mensagens de erro (ex.: nome inválido, tema recusado, pasta removida dos recentes) e "Tema <nome> aplicado." ao trocar de tema; botões e campos têm nome falado.
- [ ] Reduza a janela ao tamanho mínimo (arraste o canto até parar), com a barra lateral aberta e 1, 2, 3 e 4 painéis, um deles com vários terminais e um terminal em "Precisa da sua resposta".
  Esperado: tudo cabe; a grade mantém o mesmo arranjo (1 inteiro, 2 lado a lado, 3 com um alto à esquerda, 2x2), sem conteúdo cortado e sem barra de rolagem horizontal inesperada. O nome da CLI, a quantidade e o número ("Claude Code x2", "#3") ficam sempre à vista no cabeçalho; nome de terminal longo termina em reticências (inteiro na dica do mouse). O status aparece inteiro, nunca com reticências: em painel estreito o cabeçalho tem duas linhas. Numa mesma largura de painel, a altura do cabeçalho não muda quando o status muda nem ao abrir a fila (só ao passar de um para dois terminais), e um terminal parado não fica alternando entre "Trabalhando" e "Aguardando".

## 10. Barra lateral recolhível

- [ ] Com a barra aberta, pare o mouse em "Orquestrar" e depois chegue nele com `Tab`.
  Esperado: um relógio pequeno à direita do nome; a dica diz "Em breve" nos dois casos. Todos os nomes aparecem inteiros ("Memória e conhecimento" em duas linhas).
- [ ] Clique no botão do topo da barra lateral, ao lado de "Terminal IA" (ícone de painel, dica "Recolher barra lateral").
  Esperado: a barra fica estreita (cerca de 56px) e mostra só ícones; o botão vai para o topo e passa a se chamar "Expandir barra lateral"; os terminais ganham a largura e o texto deles se reajusta. Cada projeto aparece pelas iniciais (ex.: "AP" para api-pedidos), com o contador de terminais num selo pequeno; os itens "em breve" ganham borda tracejada; o pé da barra mostra só as iniciais do seu nome e continua abrindo "Configurações"; os títulos das seções ("PROJETOS (PASTAS)", "EM <projeto>", "MINHA CONTA") viram divisórias finas. Parando o mouse em cada ícone aparece o nome inteiro (ex.: "api-pedidos, 3 terminais", "Orquestrar (em breve)", "Abrir pasta…"). Nenhum texto aparece cortado pela metade, nem durante a animação.
- [ ] Repita só com o teclado: `Tab` a partir do link "pular" leva ao botão de recolher (primeira parada da barra); `Enter` ou `Espaço` alterna.
  Esperado: o foco continua no botão depois de alternar, com o contorno de foco visível nos dois estados. Com a barra recolhida, andando com `Tab` pelos ícones, o nome de cada um aparece numa dica ao lado (`Esc` fecha a dica). Com o Narrador, ele fala "Recolher barra lateral, botão, expandido" ou "Expandir barra lateral, botão, recolhido", e cada ícone da barra recolhida tem nome falado (projeto com a quantidade de terminais; "em breve" quando ainda não existe).
- [ ] Persistência: deixe a barra recolhida, saia por completo (bandeja > "Sair") e abra de novo com `npm start`.
  Esperado: o app abre já com a barra recolhida, sem mostrar antes a barra larga nem animar. Expanda, saia e abra de novo: ela volta expandida.
- [ ] Com "Efeitos de animação" desligado no Windows (seção 9), alterne a barra.
  Esperado: a largura muda na hora, sem animação.
- [ ] Com a barra recolhida, abra Início, Aparência e temas e Configurações.
  Esperado: as telas usam a largura extra normalmente; o item da tela atual continua destacado na barra.

## 11. Terminais fora da barra lateral

- [ ] Num projeto, crie dois Claude Code e um Codex e olhe a barra lateral, aberta e recolhida.
  Esperado: nenhum terminal aparece nela, só o item "Terminais", que abre a tela, e a quantidade ao lado do projeto ("3"). Os terminais são escolhidos no título de cada painel (seção 5).
- [ ] Crie e feche terminais com o foco dentro de um terminal.
  Esperado: a quantidade ao lado do projeto acompanha na hora, e o foco não pula para a barra lateral.

Fora deste roteiro: a caixa de erro do Windows "Terminal IA v2 não conseguiu iniciar" (banco de dados corrompido ou travado) é conferida só por desenvolvedor, à mão; não corrompa o seu banco para testá-la.

## Se algo estiver errado

Anote e envie:

- A tela (boas-vindas, terminais, aparência e temas, configurações) e o passo deste checklist.
- O que era esperado e o que aconteceu (print ajuda).
- O tema ativo no momento (principalmente em problema de legibilidade).
- A CLI envolvida (Claude Code, Codex, terminal comum...) e a versão, em problemas de digitação ou de status.
- Se usou teclado, leitor de tela ou "reduzir movimento".
