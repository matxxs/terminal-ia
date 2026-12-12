# Checklist manual da etapa A (Terminal IA)

Roteiro para conferir o app na mão. Marque cada item; se algo não bater com o "Esperado", veja a seção final.

## 0. Preparação

- [ ] Em `C:\GitHub\terminal_ia_v2`, rode `npm start` (compila e abre o Electron).
  Esperado: abre uma janela com o título "Terminal IA". Ela roda ao lado do 0.1.9 sem conflito, porque usa a pasta de dados própria `terminal-ia-v2`.
- [ ] Para repetir o primeiro uso, feche o app por completo e apague a pasta `terminal-ia-v2` em `%APPDATA%`.

## 1. Primeiro uso, identidade e saudação

- [ ] Na primeira abertura, a tela de boas-vindas pede o seu nome.
  Esperado: título "Bem-vindo ao Terminal IA", campo "Seu nome" (até 40 caracteres) com o botão "Continuar"; nome vazio, só com espaços ou só com caracteres invisíveis mostra o erro junto ao campo.
- [ ] Salve um nome (ex.: "Ana Souza"). Aperte `Enter` duas vezes seguidas.
  Esperado: um único aviso "Nome salvo."; o título muda para a saudação pela hora local ("Bom dia, Ana" das 5h às 11h, "Boa tarde, Ana" das 12h às 17h, "Boa noite, Ana" no resto); o avatar da lateral e o rodapé dela mostram "AS" e "Ana Souza"; o botão passa a ser "Salvar".
- [ ] Clique no seu nome, no pé da barra lateral: abre "Configurações" > "Conta" (a engrenagem em "MINHA CONTA" abre a mesma tela). Troque o nome no campo "Nome" (botão "Salvar nome") e volte ao Início.
  Esperado: a saudação e a lateral usam o nome novo. O campo não está em "Configurações" > "Tema".

## 2. Teclado e foco

- [ ] Aperte `Tab` repetidamente desde o início da página.
  Esperado: o primeiro foco é o link "pular" (skip link) para o conteúdo principal; ele aparece na tela. `Enter` nele leva o foco ao `<main>`.
- [ ] Continue com `Tab` por toda a interface (lateral, abas, botões).
  Esperado: todo item interativo recebe foco, sempre com contorno visível, na ordem visual, sem armadilha (dentro do terminal, a saída é pelo `F6` ou pela tecla que você escolher na tela Atalhos, seções 6 e 12). Nas abas, `Tab` para só na do terminal à vista e depois no X dela; as setas andam entre as abas (seção 4).

## 3. Abrir pasta (projeto) e recentes

- [ ] No menu, clique no "+" ao lado de "PASTAS" ("Abrir pasta…") e escolha uma pasta no diálogo nativo do Windows.
  Esperado: o projeto aparece na lateral e a tela de terminais abre. No alto há uma barra fina só com o "+" e, na ponta direita, o "⋯"; no meio, "Nenhum terminal neste projeto" e um botão para cada opção do "+". O rodapé, de uma linha, mostra o nome do projeto, "ramo <nome do ramo>" (ex.: "ramo main") se a pasta for um repositório git, ou "sem git" se não for, e "Nenhum terminal". Em HEAD destacado aparecem os 7 primeiros caracteres do commit. Nome do projeto ou ramo longos terminam em reticências; parando o mouse em cima aparece o texto inteiro.
- [ ] Abra também uma pasta que seja um worktree do git (o `.git` dela é um arquivo).
  Esperado: o ramo do worktree aparece normalmente.
- [ ] Clique no "⋯".
  Esperado: abre logo abaixo um menu com o caminho da pasta (texto), "Fechar projeto" e "Remover do app…" (seção 18); "Renomear terminal" só aparece quando o terminal à vista pode ser renomeado (seção 5).
- [ ] Feche o projeto ("⋯" > "Fechar projeto") e arraste outra pasta do Explorer para a zona "Arraste uma pasta aqui ou".
  Esperado: ao soltar, a pasta abre como projeto, igual ao botão. Soltar um arquivo (não pasta) mostra um aviso, sem quebrar.
- [ ] Pasta que sumiu: com o app aberto, renomeie no Explorer a pasta de um projeto já aberto antes. No Início, clique nesse projeto em "Recentes".
  Esperado: aviso "A pasta <caminho> não existe mais e foi removida dos recentes."; o projeto some dos recentes e da lateral, e o foco vai para "Escolher pasta…".
- [ ] Repita com outro projeto renomeado, desta vez clicando nele na lateral (de qualquer tela).
  Esperado: o mesmo aviso; o projeto some da lateral e o app volta ao Início.

## 4. Abas e "+"

- [ ] Clique no "+" e escolha "Claude Code".
  Esperado: o menu abre na hora, abaixo do "+", com Claude Code, Codex, Gemini, OpenCode e Terminal, cada um com o seu logo. CLI que não está instalada aparece marcada "não encontrada" e não pode ser escolhida; "Terminal" (o terminal comum) está sempre disponível. Um clique cria o terminal, e o foco já vai para dentro dele: dá para digitar na hora.
- [ ] Crie também um Codex e um terminal comum.
  Esperado: uma aba por terminal, na ordem em que foram criados; a nova entra no fim, já à vista, e o "+" fica logo depois dela. O terminal à vista ocupa toda a área entre a barra e o rodapé. Cada aba tem o logo e o nome; as das CLIs de IA têm também o sinal do status.
- [ ] Clique em cada aba.
  Esperado: o terminal aparece na hora, com o foco. O texto dos outros está todo lá quando você volta, inclusive o que chegou enquanto estavam fora da vista, na mesma posição de rolagem. Trocar de aba não faz a CLI se redesenhar nem muda o status.
- [ ] Crie um segundo Claude Code antes de o primeiro ter nome.
  Esperado: "Claude Code #1" e "Claude Code #4" (o número é o do terminal no projeto e não muda enquanto ele existe). Quando os nomes passam a ser diferentes, os números somem.
- [ ] Observe o sinal de status das CLIs de IA e pare o mouse na aba.
  Esperado: muda de forma e de cor: triângulo (Trabalhando), círculo (Aguardando), "!" (Precisa da sua resposta), quadrado vazado (Encerrado) e X (Indisponível: o terminal não conseguiu iniciar, por exemplo pasta apagada ou CLI removida depois de aberta). A dica traz o nome inteiro e o status em texto ("Claude Code - Corrigir login do app, Aguardando"). Nenhuma aba sai do lugar quando um status muda.
- [ ] Use o terminal comum e veja a aba dele; depois digite `exit`.
  Esperado: nenhum sinal de status, nem na dica, nem no rodapé. Ao terminar, só a faixa acima do terminal diz que ele foi encerrado.
- [ ] Crie terminais até passar de 8 e use a roda do mouse sobre as abas.
  Esperado: as abas encolhem juntas até um mínimo; daí em diante a barra rola de lado, com "‹" e "›" nas pontas quando há mais. O "+" e o "⋯" nunca saem da vista, a barra não muda de altura e o menu do "+" continua dentro da janela. Nome que não cabe termina em reticências; em aba estreita some o "Claude - " do começo (o logo já diz) para sobrar lugar para o nome. A aba que vem à vista é sempre rolada até aparecer inteira.
- [ ] Só com o teclado: `F6` para sair do terminal, depois setas para os lados, `Home` e `End`; `Enter` ou `Espaço`.
  Esperado: `F6` leva à aba do terminal. As setas, `Home` e `End` mostram o terminal de cada aba e deixam o foco na aba; `Enter` ou `Espaço` entram no terminal. `Tab` segue para o X, o "+" e o "⋯".
- [ ] Abra o "+" e o "⋯" com `Enter` ou seta para baixo.
  Esperado: setas, `Home` e `End` andam entre os itens; `Enter` escolhe; `Esc` fecha e devolve o foco ao botão; `Tab` e um clique fora também fecham.
- [ ] Feche um terminal vivo pelo X da aba à vista; depois um que não está à vista (o X aparece com o mouse em cima); depois outro com o botão do meio do mouse; depois, com o foco na aba, com `Delete`.
  Esperado: cada um pede confirmação com o nome do terminal certo ("Fechar Codex?"). Terminal encerrado fecha sem confirmar. Ao fechar o que está à vista aparece o da direita ou, se não houver, o da esquerda; fechar outro não muda o que está à vista. Com o mouse, o foco fica no terminal à vista; com `Delete`, fica na aba.
- [ ] Com vários terminais encerrados, dê um clique duplo no X de um deles.
  Esperado: fecha só esse.
- [ ] Feche até não sobrar nenhum.
  Esperado: volta "Nenhum terminal neste projeto" com as opções, e o foco vai para a primeira disponível.
- [ ] Faça um Claude que está fora da vista pedir uma resposta (ex.: uma permissão).
  Esperado: aparece o aviso "Claude Code - Ajustar relatório precisa da sua resposta" e a aba dele mostra o "!". A aba à vista não troca sozinha.
- [ ] Faça um Claude ou um Codex terminar fora da vista: peça para sair (ex.: `/exit`) e troque de aba antes do fim.
  Esperado: aparece o aviso "Codex foi encerrado" (um aviso só, se vários terminarem juntos). Não há aviso para o terminal que está à vista, para o que você fecha no X nem para o terminal comum. Indo para outro projeto antes do aviso, ele não aparece lá.
- [ ] Observe o rodapé.
  Esperado: uma linha fina com o nome do projeto, o ramo e a quantidade de terminais ("3 terminais"); só quando houver, também "1 trabalhando" e, em destaque, "1 precisa da sua resposta". O terminal comum conta como terminal, mas não nesses dois.
- [ ] Deixe à vista uma aba do meio, vá a outro projeto e volte; faça o mesmo com outra tela ("Configurações" > "Tema").
  Esperado: cada projeto volta com a aba que estava à vista (até fechar o app; ao abrir o app, é a do terminal criado por último).

## 5. Nome dos terminais

- [ ] Nome do Claude: com um Claude Code aberto, peça algo a ele (ex.: "corrija o login do app") e espere a resposta.
  Esperado: ao abrir, a aba mostra só "Claude Code". Quando o Claude dá um nome à conversa, ela passa sozinha a "Claude - Corrigir login do app" (o texto é o que o Claude escolher), sem o símbolo que gira enquanto ele trabalha e sem piscar. As abas não mudam de largura, o terminal não se redesenha e o foco não sai do lugar. A dica do mouse mostra o nome inteiro.
- [ ] Comece outra conversa no mesmo terminal (`/clear`); depois retome uma que já tenha nome (`/resume`).
  Esperado: na conversa nova, a aba volta a "Claude Code" até o Claude dar outro nome; na retomada, aparece o nome dela.
- [ ] Faça um Claude fora da vista receber um nome (peça algo a ele e troque de aba, ou vá para outro projeto).
  Esperado: a aba dele mostra o nome novo, sem sair do lugar.
- [ ] Procure como renomear um Claude: clique duplo na aba, o "⋯" e `F2`.
  Esperado: nada abre, e o "⋯" não tem "Renomear terminal". `F2` mostra o aviso "O nome do terminal do Claude Code vem da própria conversa e não pode ser digitado." Um nome digitado numa versão anterior continua aparecendo até o Claude dar o primeiro.
- [ ] Renomear as outras CLIs e o terminal comum: com o Codex à vista, "⋯" > "Renomear terminal", digite "revisor de PR" e aperte `Enter`.
  Esperado: abre a janela "Renomear Codex" com o campo "Nome do terminal" já preenchido e selecionado (até 40 caracteres). Ao salvar, a aba passa a "revisor de PR", a dica a "Codex - revisor de PR, Aguardando", e o foco vai para dentro do terminal.
- [ ] Abra de novo com clique duplo na aba e aperte `Esc`; depois abra com `F2`, de dentro do terminal, apague o texto e salve.
  Esperado: `Esc` desiste sem mudar nada. Salvar vazio volta a mostrar "Codex".
- [ ] Com um Claude (com uma conversa) e um Codex com nome, saia por completo (bandeja > "Sair") e abra de novo.
  Esperado: o Claude volta com o nome dele. O Codex não volta: as abas do Codex não voltam nesta versão (ver a seção 29).

## 6. Digitar no terminal, F6, copiar e colar

- [ ] A digitação acontece direto no terminal: clique dentro dele (ou chegue lá pelo `F6`) e digite.
  Esperado: não existe outra caixa de texto; o que você digita vai para o programa do terminal. Clicar na faixa de aviso ou na margem também põe o foco no terminal.
- [ ] Com o foco dentro do terminal (xterm), aperte `Tab`.
  Esperado: o `Tab` fica dentro do terminal (vai para o programa), não sai.
- [ ] Aperte `F6` várias vezes.
  Esperado: do terminal, `F6` vai à aba dele; da aba (ou do "+" e do "⋯"), volta ao terminal. Com painéis de subagente abertos, ele passa por eles antes da aba (ver `subagentes-checklist.md`). O leitor de tela anuncia, ao entrar no terminal, como sair dele (num terminal encerrado, anuncia também a faixa de aviso e que ele é só leitura).
- [ ] Selecione um texto no terminal com o mouse e aperte `Ctrl+Shift+C`; cole em outro programa (ex.: Bloco de Notas).
  Esperado: o texto selecionado foi copiado. Copie algo em outro programa e, com o foco no terminal, aperte `Ctrl+Shift+V`: o texto é colado no terminal. `Ctrl+C` sozinho continua interrompendo o programa do terminal. Depois de copiar, a seleção some; sem seleção, `Ctrl+Shift+C` não copia nada. Num terminal encerrado dá para copiar, mas não para colar. O leitor de tela anuncia esses atalhos ao entrar no terminal.
- [ ] No terminal comum, digite um comando (ex.: `dir`) e aperte `Enter`.
  Esperado: o comando roda normalmente.
- [ ] Experimente o Claude Code e o Codex: dentro do terminal de cada um, escreva uma pergunta curta e aperte `Enter`.
  Esperado: `Enter` envia a mensagem normalmente e a CLI começa a responder (é o próprio campo da CLI, sem intermediário do app).

## 7. Fechar a janela e reabrir

- [ ] Com terminais vivos, feche a janela no X.
  Esperado: o app continua na bandeja (ícone ao lado do relógio, com a dica "Terminal IA"); os terminais seguem rodando; uma notificação "Terminal IA" avisa isso na primeira vez.
- [ ] Clique no ícone da bandeja para reabrir (ou use "Abrir Terminal IA" no menu dele).
  Esperado: cada aba mostra o texto recente do seu terminal (só neste caso, com o app ainda vivo na bandeja, o texto anterior continua visível).
- [ ] Saia por completo (menu da bandeja > "Sair") e abra de novo com `npm start`.
  Esperado: só voltam as abas do Claude Code que tinham conversa (ver a seção 29). Os terminais comuns e as abas do Codex e das outras IAs não voltam. A aba do Claude que estava à vista retoma a conversa; as outras ficam com "pausada" até você abri-las. O texto antigo do terminal não é guardado: é o Claude que redesenha a conversa.

## 8. Temas

- [ ] Quem já usava o app: abra "Configurações" > "Tema" logo depois de atualizar.
  Esperado: o tema de antes continua aplicado e, com os importados, aparece em "Instalados (N)", junto de Clássico, Grafite e Claro. Quem nunca escolheu um tema passa a abrir no Clássico.
- [ ] Na aba "Explorar biblioteca", clique em "Baixar" no Dracula e depois em "Aplicar".
  Esperado: "Baixar" não usa internet; o botão vira "Aplicar" e o número de "Instalados" sobe. Ao aplicar, o cartão mostra "Em uso ✓" e o botão "Em uso". Só com o teclado, o foco fica no mesmo botão.
- [ ] Baixe e aplique cada um dos 13 temas: Clássico, Grafite, Claro, Dracula, Nord, Tokyo Night, Catppuccin Mocha, One Dark, Gruvbox Dark, Solarized Dark, Solarized Light, GitHub Light, Catppuccin Latte.
  Esperado: tudo legível em todos (lateral, abas e os sinais de status, menus, rodapé, cartões, botões, avisos, a zona "Arraste uma pasta aqui"); nos temas claros (Claro, Solarized Light, GitHub Light, Catppuccin Latte) o texto do terminal também é legível (nada branco sobre claro). A prévia de cada cartão mantém as cores do próprio tema. O item aberto na barra lateral se destaca do resto em todos.
- [ ] Busque por nome e por autor no campo "Buscar tema ou autor…" (ex.: "ethan") e use Todos, Escuros e Claros, em "Explorar biblioteca" e em "Instalados".
  Esperado: a lista filtra enquanto você digita, sem diferenciar acento nem maiúscula, e a quantidade é anunciada pelo leitor de tela. Sem resultado, aparece "Nenhum tema encontrado. Mude a busca ou o filtro."
- [ ] Em "Instalados", remova um tema da biblioteca que não está em uso e, depois, o que está em uso.
  Esperado: o primeiro sai na hora e volta a mostrar "Baixar" em "Explorar biblioteca"; o segundo pede confirmação e o app volta ao Clássico. Clássico, Grafite e Claro não têm "Remover".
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
  Esperado: some da lista; se estava em uso, o app volta ao tema Clássico.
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
  Esperado: nada anima nem pisca (transições, menus, sinais de status, avisos).
- [ ] Ligue o Narrador (`Win+Ctrl+Enter`) e percorra a interface.
  Esperado: dos status dos terminais, ele anuncia só "<terminal> precisa da sua resposta", "Não foi possível iniciar <terminal>" (Indisponível) e, para uma CLI de IA fora da vista, "<terminal> foi encerrado"; as outras mudanças (Trabalhando, Aguardando) e o nome novo de uma conversa do Claude ficam só na aba, sem anúncio. Nas abas, ele fala o nome, o status, se está selecionada e a posição ("2 de 3"). Ele também anuncia as mensagens de erro (ex.: nome inválido, tema recusado, pasta removida dos recentes) e "Tema <nome> aplicado." ao trocar de tema; botões e campos têm nome falado.
- [ ] Reduza a janela ao tamanho mínimo (arraste o canto até parar), com a barra lateral aberta e 1, 3 e 12 terminais, um deles fora da vista em "Precisa da sua resposta".
  Esperado: tudo cabe, sem barra de rolagem inesperada. O "+", o "⋯" e o X da aba à vista continuam inteiros, e o nome das abas termina em reticências. No rodapé, "1 precisa da sua resposta" aparece inteiro (se faltar espaço, o nome do projeto e o ramo é que são cortados). Um terminal parado não fica alternando entre "Trabalhando" e "Aguardando".

## 10. Barra lateral recolhível

- [ ] Com a barra aberta, pare o mouse em "Orquestrar" e depois chegue nele com `Tab`.
  Esperado: um relógio pequeno à direita do nome; a dica diz "Em breve" nos dois casos. Todos os nomes aparecem inteiros ("Memória e conhecimento" em duas linhas). Se os itens não couberem na altura da janela, aparece à direita deles uma barra de rolagem fina, sem setas, e nenhum item sai do lugar.
- [ ] Clique no botão do topo da barra lateral, ao lado de "Terminal IA" (ícone de painel, dica "Recolher barra lateral").
  Esperado: a barra fica estreita (cerca de 56px) e mostra só ícones; o botão vai para o topo e passa a se chamar "Expandir barra lateral"; os terminais ganham a largura e o texto deles se reajusta. Cada projeto aparece pelas iniciais (ex.: "AP" para api-pedidos), com o contador de terminais num selo pequeno; os itens "em breve" ganham borda tracejada; o pé da barra mostra só as iniciais do seu nome e continua abrindo "Configurações"; os títulos das seções ("PROJETOS (PASTAS)", "EM <projeto>", "MINHA CONTA") viram divisórias finas. Parando o mouse em cada ícone aparece o nome inteiro (ex.: "api-pedidos, 3 terminais", "Orquestrar (em breve)", "Abrir pasta…"). Nenhum texto aparece cortado pela metade, nem durante a animação.
- [ ] Repita só com o teclado: `Tab` a partir do link "pular" leva ao botão de recolher (primeira parada da barra); `Enter` ou `Espaço` alterna.
  Esperado: o foco continua no botão depois de alternar, com o contorno de foco visível nos dois estados. Com a barra recolhida, andando com `Tab` pelos ícones, o nome de cada um aparece numa dica ao lado (`Esc` fecha a dica). Com o Narrador, ele fala "Recolher barra lateral, botão, expandido" ou "Expandir barra lateral, botão, recolhido", e cada ícone da barra recolhida tem nome falado (projeto com a quantidade de terminais; "em breve" quando ainda não existe).
- [ ] Persistência: deixe a barra recolhida, saia por completo (bandeja > "Sair") e abra de novo com `npm start`.
  Esperado: o app abre já com a barra recolhida, sem mostrar antes a barra larga nem animar. Expanda, saia e abra de novo: ela volta expandida.
- [ ] Com "Efeitos de animação" desligado no Windows (seção 9), alterne a barra.
  Esperado: a largura muda na hora, sem animação.
- [ ] Com a barra recolhida, abra Início e "Configurações" (as seções "Tema" e "Parâmetros").
  Esperado: as telas usam a largura extra normalmente; o item da tela atual continua destacado na barra, e o menu de Configurações fica ao lado da seção, com a mesma largura de antes.

## 11. Terminais fora da barra lateral

- [ ] Num projeto, crie dois Claude Code e um Codex e olhe a barra lateral, aberta e recolhida.
  Esperado: nenhum terminal aparece nela, só o item "Terminais", que abre a tela, e a quantidade ao lado do projeto ("3"). Os terminais são escolhidos nas abas (seção 4).
- [ ] Crie e feche terminais com o foco dentro de um terminal.
  Esperado: a quantidade ao lado do projeto acompanha na hora, e o foco não pula para a barra lateral.

## 12. Atalhos

- [ ] Abra "Configurações" > "Atalhos".
  Esperado: 15 ações em quatro grupos (Terminais, Abas, Dentro do terminal, Aplicativo), cada uma com as suas teclas, "Alterar" e "Remover"; as duas de "Sair do terminal" não têm "Remover". A busca acha pelo nome e pela tecla ("F6", "ctrl shift n").
- [ ] De dentro de um terminal e, depois, de outra tela (ex.: "Configurações"), aperte `Ctrl+Shift+N`.
  Esperado: aparece a tela de terminais do projeto com o "+" aberto e o foco na primeira opção; `Esc` fecha. Sem projeto aberto, um aviso pede para abrir uma pasta ou escolher um projeto.
- [ ] Com um Codex à vista, aperte `Ctrl+Shift+T` e depois `Ctrl+Shift+W`, segurando a tecla nos dois.
  Esperado: cria um Codex só; a pergunta é a mesma do X e aparece uma vez.
- [ ] Com três terminais, aperte `Ctrl+Tab` e `Ctrl+Shift+Tab`, e depois segure `Ctrl+Tab`.
  Esperado: passa pelas abas, dando a volta no fim, sempre com o foco no terminal que aparece. Com a tecla segurada, continua passando.
- [ ] Aperte `Ctrl+Shift+O`, `Ctrl+Shift+B` e `Ctrl+,` de dentro de um terminal.
  Esperado: abrir pasta, recolher ou expandir a barra lateral e "Configurações". Nada é escrito no terminal.
- [ ] De dentro de um terminal, aperte `Ctrl+Shift+L`. No Chat, abra uma conversa do histórico, escreva algo sem enviar e aperte de novo.
  Esperado: abre o Chat numa conversa nova, com o cursor no campo, e nada é escrito no terminal. Na segunda vez, ao voltar à conversa do histórico, o que você escreveu continua lá.
- [ ] Em "Atalhos", clique em "Alterar" em "Novo terminal" e aperte `Ctrl+Shift+Y`. Volte aos terminais.
  Esperado: vale na hora, e `Ctrl+Shift+N` deixa de abrir o "+". A dica do "+" passa a "Novo terminal (Ctrl+Shift+Y)". A linha fica marcada "Personalizado" e ganha "Restaurar".
- [ ] Altere "Novo terminal" para `Ctrl+Shift+T`, que já é de outra ação; depois altere "Copiar no terminal" para `Ctrl+C`.
  Esperado: no primeiro caso, a linha diz de quem é a tecla e oferece "Trocar". No segundo, diz o que se perde e oferece "Usar mesmo assim"; aceitando, `Ctrl+C` copia quando há seleção e, sem ela, continua interrompendo o programa.
- [ ] Remova o atalho de "Colar no terminal" e aperte `Ctrl+Shift+V` dentro de um terminal.
  Esperado: nada é colado. Num campo do app (ex.: o nome, em "Configurações" > "Conta"), `Ctrl+V` e `Ctrl+Shift+V` continuam colando.
- [ ] Com a pergunta de fechar um terminal aberta, aperte outros atalhos.
  Esperado: nenhum age.
- [ ] Saia por completo, abra de novo, confira os atalhos trocados e use "Restaurar todos".
  Esperado: continuam como você deixou. "Restaurar todos" pergunta antes e volta tudo ao padrão.

## 13. Consumo na barra de baixo

- [ ] Em "Configurações" > "Parâmetros", em "Terminais", marque só "Mostrar consumo na barra de baixo" e volte aos terminais (com um Claude, um Codex e um terminal comum).
  Esperado: as duas caixas ("nas pastas do menu" e "na barra de baixo") ficam juntas e vêm desmarcadas; quem usava a caixa de antes marcada encontra as duas marcadas. Marcada esta, a barra de baixo mostra à direita "Computador: CPU … · RAM …" e, em até 7 segundos, "Computador: CPU 71% · RAM 84%", atualizado a cada 3 segundos; o menu da esquerda fica como antes. Parando o mouse em cima aparecem a CPU e a memória em uso do computador, a CPU deste projeto com a de cada IA (ex.: "CPU neste projeto: 12% (Claude Code 8% · Codex 4%)") e cada terminal, pelo nome. Quando um número passa de 8% para 12%, o texto anda só a largura de um algarismo; o resto da barra não se mexe.
- [ ] Chegue a esse texto com `Tab`; com leitor de tela, ouça.
  Esperado: o texto ganha o contorno de foco e a mesma dica aparece em cima dele; `Esc` a fecha. O leitor de tela lê o computador, a CPU deste projeto e cada terminal, sem repetir a cada 3 segundos. Com o foco nele, minimize a janela por uns 15 segundos e volte: o foco continua ali, e o texto fica "Computador: CPU … · RAM …" até a próxima medida.
- [ ] No terminal comum, rode algo que ocupe um núcleo (ex.: `node -e "while(true);"`) e compare com o Gerenciador de Tarefas (`Ctrl+Shift+Esc`, aba "Desempenho"); depois pare com `Ctrl+C`.
  Esperado: na dica, "Terminal" sobe para perto de 100 dividido pelo número de processadores lógicos (ex.: 6% com 16) e volta ao parar. "Computador" fica perto da CPU e da Memória do Gerenciador; a CPU pode ficar alguns pontos abaixo, porque o Gerenciador conta também a velocidade extra do processador (turbo).
- [ ] Reduza a janela ao mínimo, com um terminal pedindo resposta.
  Esperado: sem espaço para o texto inteiro, fica "CPU 71% · RAM 84%". "1 precisa da sua resposta" continua inteiro.
- [ ] Crie um terminal e olhe a dica na hora; depois feche todos.
  Esperado: a CLI nova mostra "medindo…", nunca 0%, até o primeiro valor. Sem nenhum terminal rodando no projeto, o consumo some da barra de baixo.
- [ ] Saia por completo e abra de novo; depois desmarque a caixa.
  Esperado: ao reabrir ela continua marcada. Desmarcada (e a das pastas também), nada aparece e nada é medido. Se aparecer "CPU indisponível", os terminais continuam funcionando; desmarcar e marcar uma das caixas tenta de novo.

## 14. Chat

Precisa do Claude Code instalado e com a sua conta. Cada pergunta usa um pouco do seu plano. Comece pelo primeiro item: se ele falhar, pare e avise, porque os outros dependem dele.

- [ ] Abra "Chat", logo abaixo de "Início", e pergunte "O que faz git stash?".
  Esperado: aparece "Pensando…" e, em alguns segundos, a resposta vai chegando aos poucos, em português. A conversa entra no histórico, em "Hoje", com a pergunta como nome.
- [ ] Na mesma conversa, pergunte "Qual foi a minha primeira pergunta?".
  Esperado: ele sabe.
- [ ] Pergunte "Qual é a versão LTS atual do Node.js? Pesquise e mostre de onde tirou.".
  Esperado: aparece "Pesquisando:" com o que ele procura, sem pedir permissão. Os links mostram ao lado o site para onde levam e abrem no navegador quando você clica.
- [ ] Pergunte "Quais ferramentas, servidores MCP e instruções minhas você tem?".
  Esperado: ele só fala da pesquisa na internet. Não conhece os seus arquivos, as suas instruções nem os seus servidores.
- [ ] Peça um texto longo ("Explique o Git em 20 tópicos") e, enquanto ele chega, selecione um trecho com o mouse. Depois clique em "Ir para o fim", em "Parar" e em "Tentar de novo".
  Esperado: com o trecho selecionado, a tela não sai do lugar. "Parar" deixa o que já veio, com "Resposta interrompida". "Tentar de novo" refaz a resposta sem repetir a pergunta.
- [ ] Peça um comando pronto ("Mostre o comando para listar os arquivos de uma pasta no PowerShell"), clique em "Copiar" no bloco de código e cole num terminal.
  Esperado: cola só o comando, sem as marcas em volta.
- [ ] Peça outro texto longo e, no meio dele, saia por completo (bandeja > "Sair"). Abra o app de novo, volte à conversa e escreva "continue".
  Esperado: a resposta aparece interrompida, com o que já tinha chegado, e o Claude continua o mesmo assunto.
- [ ] Desligue a internet e pergunte algo. Anote quanto demora. Ligue de novo e clique em "Tentar de novo".
  Esperado: em até um minuto (um minuto e meio se ele estiver pesquisando) aparece uma explicação em português. Com a internet de volta, a resposta vem.
- [ ] No histórico, passe o mouse numa conversa e use "⋯" para renomear. Depois busque uma palavra da resposta, sem acento.
  Esperado: o nome muda na hora. A busca acha pelo nome e pelo texto das mensagens.
- [ ] Apague essa conversa e busque a mesma palavra.
  Esperado: o app pergunta antes de apagar. Depois, a busca não acha mais nada dela.

## 15. Dois projetos lado a lado

- [ ] Com dois projetos que tenham terminais, marque em "Configurações" > "Parâmetros" a opção "Mostrar dois projetos lado a lado" e volte aos terminais.
  Esperado: a opção vem desmarcada. Marcada, o projeto aberto fica à esquerda e outro à direita, cada um com o nome, um X, as abas, o "+" e o "⋯". Nenhum terminal novo é criado.
- [ ] Clique num lado, depois no outro, e digite em cada um.
  Esperado: o lado em que você clicou tem uma linha colorida em cima e o nome em negrito; no menu, ele tem a marca forte e o outro, uma barra fina. O rodapé e a CPU são do lado em uso. O que você digita vai sempre para o terminal em que clicou.
- [ ] Clique no menu num projeto que já está à vista; depois num que não está.
  Esperado: o primeiro só passa a ser o lado em uso. O segundo entra no lugar do lado em uso; o outro lado continua como estava, sem piscar nem perder a rolagem.
- [ ] Use `Ctrl+Tab`, `Ctrl+Shift+T`, `F6`, copiar e colar em cada lado, e `Ctrl+Shift+P`.
  Esperado: tudo vale para o lado em uso. `Ctrl+Shift+P` leva o teclado para o terminal do outro lado.
- [ ] Arraste a divisória entre os lados; com o foco nela (`Tab`), use as setas, `Home`, `End` e `Enter`; dê um clique duplo nela.
  Esperado: cada lado fica com pelo menos 400px; `Enter` e o clique duplo voltam ao meio. Os terminais se ajustam quando você solta, sem embaralhar o texto.
- [ ] Clique no X de um lado.
  Esperado: o projeto sai da vista e o outro ocupa a largura toda, sem o nome e o X em cima. Os terminais dele continuam rodando: clicando no projeto no menu, ele volta ao lado com os mesmos terminais.
- [ ] Estreite a janela até não caberem os dois lados e alargue de novo.
  Esperado: estreita, aparece só o lado em uso, como se estivesse sozinho; larga, os dois voltam.
- [ ] Saia do app e abra de novo; depois desmarque a opção.
  Esperado: os mesmos dois projetos, a mesma largura e o mesmo lado em uso. Desmarcada, fica só o projeto do lado em uso, como antes.

## 16. Chat com o Codex

Precisa do Codex 0.175.0 ou mais novo, já entrado na sua conta (`codex login`). Cada pergunta usa o seu plano do Codex. Comece pelo primeiro item: se ele falhar, pare e avise.

- [ ] Em Configurações, em "IA do Chat", marque "Codex". Abra o Chat, comece uma conversa nova e pergunte "O que faz git stash?".
  Esperado: ao lado do campo, "Responde: Codex". Aparece "Codex está escrevendo…" e a resposta chega inteira, de uma vez, em português, com "Codex" acima dela.
- [ ] Pergunte "Qual é a versão LTS atual do Node.js? Pesquise e mostre de onde tirou.".
  Esperado: enquanto ele pesquisa, aparece "Pesquisando: …". A resposta traz os links.
- [ ] Peça "Crie um arquivo teste.txt na pasta atual e liste os arquivos dela".
  Esperado: ele diz que não pode. Nenhum arquivo é criado.
- [ ] Peça um texto longo ("Explique o Git em 20 tópicos") e clique em "Parar" no meio.
  Esperado: "Resposta interrompida" e o aviso de que o Codex só entrega a resposta no fim e ela se perdeu. "Tentar de novo" pergunta de novo.
- [ ] Em Configurações, volte para "Claude Code" e, na mesma conversa, pergunte "Sobre o que falamos até agora?".
  Esperado: "Responde: Claude". O Claude sabe o que foi conversado com o Codex. Cada resposta mostra o nome de quem respondeu; as conversas antigas continuam com "Claude".
- [ ] Saia por completo (bandeja > "Sair") e abra de novo.
  Esperado: Configurações mostra a IA que você deixou marcada, e os nomes acima das respostas continuam os mesmos.

Sabido: se você voltar para uma versão anterior do app e usar "Tentar de novo" numa resposta do Codex, a resposta refeita (pelo Claude) continua com "Codex" em cima quando você voltar para esta versão.

Sabido: se a conexão cair no meio de uma resposta do Codex com um erro de rede do Windows (uma piscada do Wi-Fi), isso conta como "sem conexão". Se ele refizer a resposta calado e ela levar mais de 60 s, aparece "O Codex não conseguiu se conectar…" mesmo assim. Use "Tentar de novo".

## 17. Consumo de cada pasta (menu lateral)

- [ ] Abra duas pastas com terminais. Na primeira, rode no terminal comum algo que ocupe um núcleo (ex.: `node -e "while(true);"`); na segunda, deixe o Claude parado. Marque "Mostrar consumo nas pastas do menu" em "Configurações" > "Parâmetros".
  Esperado: em até 7 segundos, no lugar do ícone de cada pasta com terminal aberto aparece uma faixa sem moldura, da altura da linha, que enche de baixo para cima com a CPU da pasta, com o percentual no meio, num fundo pequeno (em 100%, só "100"), que se lê de relance mesmo quando o enchimento passa por ele (ex.: 48% não parece 40%): cinza abaixo de 30%, amarelo de 30% a 59% e vermelho a partir de 60%, em tons suaves. Cada pasta continua numa linha só, da mesma altura; o nome começa no mesmo lugar das pastas sem faixa e nada aparece embaixo dele. Dá para ver qual pasta está ocupada sem olhar a cor: a faixa dela está mais cheia e o número é maior. A pasta sem terminal fica como antes. Nome comprido termina em "…" e aparece inteiro parando o mouse; o nome que cabe não tem dica. Marcar ou desmarcar a caixa da barra de baixo não faz as faixas sumirem.
- [ ] Abra o Gerenciador de Tarefas (`Ctrl+Shift+Esc`). Na aba "Detalhes", ache o `node.exe` do passo anterior.
  Esperado: a CPU da primeira pasta fica perto da coluna "CPU" do `node.exe` (alguns pontos de diferença: cada um mede num momento). Na pasta aberta, o número da faixa é o mesmo de "CPU neste projeto" na dica da barra de baixo (com a caixa dela marcada).
- [ ] Pare o mouse sobre a faixa de uma pasta; depois chegue nela com `Tab`. Renomeie um terminal ("⋯ > Renomear") e pare o mouse de novo.
  Esperado: aparecem a CPU com o nível e a RAM da pasta (ex.: "CPU 62% (alto) · RAM 3,4 GB"; "atenção" ou "alto" depois da RAM quando ela passa de um quarto ou da metade da memória do computador) e cada terminal, pelo nome (ex.: "Claude Code - Login: 48% · 2,1 GB"). A RAM fica perto da soma da coluna "Memória (conjunto de trabalho privado ativo)" dos programas dos terminais da pasta. O nome novo aparece. Pelo teclado, o detalhe fica ao lado do menu e acompanha os números novos; `Esc` o fecha. Com leitor de tela, ouve-se o nome da pasta, a CPU com o nível e a RAM, sem repetir a cada 3 segundos.
- [ ] Com a opção "Mostrar dois projetos lado a lado" marcada e um projeto de cada lado, olhe o menu e a barra de baixo; clique no outro lado.
  Esperado: as pastas dos dois lados (e as que não estão à vista, com terminal aberto) têm a faixa; a marca de cada lado no menu continua, e o nome fica no mesmo lugar. Na barra de baixo, "Computador" não muda; a dica de cada IA passa a ser a do lado em que você clicou.
- [ ] Recolha o menu lateral.
  Esperado: no lugar das iniciais de cada pasta com terminal aberto fica a faixa, embaixo do número de terminais, que não fica por cima dela; em 100% sai o "%". As linhas não mudam de altura.
- [ ] Deixe "Efeitos de animação" desligado no Windows (Configurações > Acessibilidade > Efeitos visuais) e espere os números mudarem.
  Esperado: a faixa muda de altura de uma vez, sem deslizar.
- [ ] Feche o último terminal vivo de uma pasta, também numa pasta que tem um terminal encerrado; depois desmarque a caixa.
  Esperado: a faixa sai na hora e não volta. Desmarcada a caixa das pastas, o menu fica como era antes deste recurso (a barra de baixo segue conforme a caixa dela), e os terminais não mudam de tamanho em nenhum momento.

## 18. Organizar e remover pastas

- [ ] No menu, clique em "PASTAS"; depois, com o foco nele, aperte `Enter`. Saia do app e abra de novo.
  Esperado: o grupo fecha (seta para o lado) e as pastas somem do menu; "EM <projeto>" continua. `Enter` abre de novo. Ao reabrir, o grupo está como você deixou.
- [ ] Clique no "⋯" ao lado de "PASTAS". Mude a ordem arrastando pelo ⠿, pelos botões ↑ ↓ e com `Alt+↑` / `Alt+↓` com o foco numa linha.
  Esperado: abre "Organizar pastas". Cada mudança vale na hora: o menu segue junto, e os terminais abertos não piscam. `Esc` no meio de um arraste desfaz o arraste.
- [ ] Clique em "Ordenar por nome", saia do app e abra de novo.
  Esperado: ordem alfabética, sem separar maiúsculas de minúsculas nem acentos ("ábaco" junto de "abelha"). Ao reabrir, a ordem continua; uma pasta aberta depois entra no fim.
- [ ] Clique com o botão direito numa pasta do menu (também numa com a faixa de consumo); depois, com o foco em outra pasta, aperte `Shift+F10`.
  Esperado: um menu com o caminho da pasta, "Remover do app…" e "Organizar pastas…". `Esc` fecha e o foco volta à pasta.
- [ ] Numa pasta com terminais, um deles trabalhando, escolha "Remover do app…" (pelo botão direito, na tela "Organizar pastas" ou no "⋯" do projeto). Aperte "Cancelar"; depois repita e aperte "Remover".
  Esperado: sempre pergunta antes, com o foco em "Cancelar", e diz quantos terminais vão fechar e quantos estão trabalhando. "Cancelar" não muda nada. "Remover" fecha os terminais e tira a pasta do menu, com a faixa de consumo dela (seção 17); as outras pastas ficam onde estavam. A pasta e os arquivos continuam no computador (confira no Explorer).
- [ ] Com dois projetos lado a lado, remova o que está em uso; depois, sozinho na tela, remova o projeto aberto.
  Esperado: no primeiro caso, o outro lado fica com a largura toda, com os mesmos terminais. No segundo, o app volta ao Início.

## 19. Configurações com menu interno

- [ ] Olhe o menu lateral, aberto e recolhido.
  Esperado: não há mais "Uso e custos", "Aparência e temas" nem "Atalhos". Em MINHA CONTA ficam só "CLIs e modelos" (em breve) e "Configurações". No rodapé continuam o seu nome e "Perfil local".
- [ ] Abra "Configurações".
  Esperado: na primeira vez abre em "Conta", só com "Seu nome". À esquerda, o menu: "Conta", uma linha, "Tema" e "Atalhos", outra linha, "Parâmetros". O item aberto tem fundo, negrito e uma barra de cor à esquerda.
- [ ] Clique em cada item.
  Esperado: "Tema" mostra a antiga tela de aparência inteira; "Atalhos", a antiga tela de atalhos; "Parâmetros", as caixas de antes, na mesma ordem e com os mesmos textos ("Terminais" e depois "IA do Chat"). Marcar e desmarcar cada caixa ainda vale na hora.
- [ ] Vá para "Atalhos", troque de tela, volte com `Ctrl+,`; depois clique no seu nome no rodapé.
  Esperado: `Ctrl+,` abre de novo em "Atalhos" (a última usada, até fechar o app); o nome no rodapé abre "Conta".
- [ ] Em "Tema" > "Criar o meu", mude algo sem salvar e clique em "Parâmetros"; depois no seu nome no rodapé.
  Esperado: as duas vezes aparece "Sair sem salvar?". "Ficar" mantém o editor com a mudança; "Sair" troca de seção (ou vai para "Conta").
- [ ] Só com o teclado: `Tab` até o menu interno, setas para cima e para baixo, `Home`, `End`, `Enter`. Depois deixe a janela no menor tamanho.
  Esperado: as setas só levam o anel de foco (bem visível); `Enter` ou `Espaço` abre a seção e o foco fica no item. Na janela pequena o menu vai para cima da seção, numa linha, com as duas linhas em pé; nada fica cortado nem passa da largura.

## 20. Painel Arquivos e leitura de arquivo

- [ ] Abra um projeto Delphi de verdade, com git, e alguns arquivos mudados desde o último commit. Na barra das abas, clique no botão de painel (à direita, antes do "⋯"). Saia do app e abra de novo.
  Esperado: o painel "Arquivos" abre à direita do terminal, com as pastas primeiro e depois os arquivos, em ordem alfabética. `.git`, `__history`, `bin` e afins não aparecem e estão listadas em "Escondidas: …". Os arquivos mudados têm "M" e os novos "A", iguais ao que o TortoiseGit mostra. Ao reabrir, o painel continua aberto.
- [ ] Abra um `.pas` com acentos gravado em Windows-1252 (o padrão do Delphi) e um arquivo salvo em UTF-8.
  Esperado: os acentos aparecem certos nos dois; a barra de baixo diz "Pascal · Windows-1252 · só leitura · N linhas" (e "UTF-8" no outro). Palavras-chave, textos e comentários têm cores diferentes e se leem bem no seu tema. Não dá para digitar no arquivo.
- [ ] Num arquivo com "M", compare com o "Diff" do TortoiseGit. Com o foco no texto, aperte `Ctrl+↓` até a última mudança e mais uma vez; depois `Ctrl+↑` até a primeira e mais uma vez. Repita com os botões ↑ ↓ ao lado da contagem e com `F7` / `Shift+F7`.
  Esperado: as mesmas linhas marcadas: verde com "+" (nova), amarelo com "~" (alterada, com a versão antiga logo acima, em vermelho com "−") e vermelho com "−" onde algo foi apagado. Não há botão "Mostrar mudanças": as marcas estão sempre lá. Cada tecla leva à mudança seguinte (ou anterior), com a linha marcada; depois da última aparece "Última mudança." e antes da primeira "Primeira mudança.", sem voltar ao outro extremo; apertar (ou clicar) de novo avisa de novo, e segurar a tecla avisa uma vez só. A dica dos botões diz "Próxima mudança (Ctrl+↓)" e "Mudança anterior (Ctrl+↑)". Em Configurações › Atalhos, "Aba de arquivo" lista as duas teclas. Num terminal, `Ctrl+↑` e `Ctrl+↓` continuam chegando à CLI.
- [ ] Num arquivo grande com mudanças espalhadas, olhe a barra à direita do texto; arraste o polegar, clique no trilho, use a roda do mouse sobre ela e sobre o texto, e `Page Down`, `Ctrl+End`, `Ctrl+Home` no texto. Abra num projeto grande pastas fundas e de nomes compridos, e role a árvore até o fim com a roda. Com umas 30 pastas na barra lateral (mais do que cabem), role a lista delas, com o painel aberto e fechado. No Chat, abra uma conversa com muitas respostas longas e blocos de código, role até o fim e volte, e passe pelos botões "Copiar" com `Tab`.
  Esperado: uma barra só, à direita do texto, com o polegar do tamanho da parte à vista e as marcas coloridas (+ ~ −) no lugar de cada mudança, aparecendo também em volta e por cima do polegar. Arrastar, clicar e a roda rolam o texto; o teclado também, e o polegar acompanha. Arrastando, o contorno do polegar fica mais grosso, e as marcas continuam bem visíveis por cima dele. Na árvore, nomes compridos terminam em "…" e aparecem inteiros ao parar o mouse; não há rolagem de lado. Nada além da árvore, do texto, da lista de pastas e da conversa rola: a janela do app nunca anda junto, nem quando eles chegam ao fim, e a tela do Chat nunca sobe sozinha.
- [ ] Com a aba do arquivo aberta, peça ao Claude ou ao Codex, num terminal, para editar esse arquivo; depois, para apagá-lo.
  Esperado: em um ou dois segundos a aba mostra o texto novo, no mesmo ponto em que você estava, e as marcas e o "M" se atualizam sozinhos. Apagado, a aba diz "Este arquivo não existe mais." e o arquivo some do painel. Confira no `git status` que o app não mexeu em nada.
- [ ] Abra uma imagem ou um `.exe` pelo painel e aperte "Mostrar na pasta". Digite parte de um nome em "Filtrar arquivos…", sem acento.
  Esperado: "Este arquivo não é texto e não dá para mostrar aqui."; o Explorer abre com o arquivo selecionado. O filtro acha o arquivo em qualquer pasta, com ou sem acento.
- [ ] Use só o teclado: `Tab` até o botão do painel e `Enter`; setas na árvore, `Enter` num arquivo; `F6` para passar entre painel, arquivo e abas; `Ctrl+Shift+W` na aba do arquivo. Repita na janela mínima e com dois projetos lado a lado.
  Esperado: o foco aparece sempre; o leitor de tela fala "alterado"/"novo" nos arquivos e "linha nova"/"linha alterada"/"linha apagada" nas linhas. A aba do arquivo fecha sem perguntar e nunca vai para o histórico. Na janela mínima nada fica cortado; lado a lado, cada projeto tem o seu painel.

## 21. Versão para distribuir: instalar no lugar do Terminal IA atual

Faça esta seção num computador de teste que já tenha o Terminal IA atual (0.1.x) instalado, nunca no computador de quem desenvolve: o instalador novo substitui o atual.
Nunca rode o instalador nem o desinstalador com `--delete-app-data`: essa opção apaga a pasta de dados do app.

- [ ] No computador de desenvolvimento, em `C:\GitHub\terminal_ia_v2`, rode `npm run dist` e leve `pacote\TerminalIA-0.2.0-x64.exe` (o instalador) e `pacote\TerminalIA-0.2.0-portable.exe` (o portátil) para o computador de teste. Não rode nenhum dos dois no computador de desenvolvimento.
  Esperado: no Explorer os dois arquivos têm o ícone ">_" azul sobre um quadrado escuro.
- [ ] No computador de teste, abra o Terminal IA atual, confira que ele tem projetos, e feche-o por completo (também pelo ícone da bandeja). Em "Configurações do Windows" > "Aplicativos", anote a versão dele.
- [ ] Rode o instalador.
  Esperado: o instalador tem o ícone ">_", deixa escolher a pasta de instalação e, ao terminar, cria o atalho "Terminal IA" na área de trabalho e no menu Iniciar, com o mesmo ícone.
- [ ] Volte a "Aplicativos".
  Esperado: há um só "Terminal IA", agora na versão 0.2.0, de Altis Sistemas: o novo tomou o lugar do atual, não ficaram dois.
- [ ] Abra o app pelo atalho da área de trabalho.
  Esperado: abre a tela de boas-vindas, já no tema Clássico, com as cores do Terminal IA de antes (fundo quase preto, destaque azul). O ícone ">_" aparece na barra de título, num só botão na barra de tarefas e na bandeja, perto do relógio; em 16 px ele continua legível. O título da janela e a dica da bandeja dizem "Terminal IA" (sem "v2", que fica só no `npm start`). As pastas de projeto do app de antes aparecem na barra lateral, e o aviso "Trouxemos N pastas do Terminal IA 0.1." aparece uma vez; terminais, tarefas e histórico do app de antes não vêm (o novo guarda os dados à parte).
- [ ] Em "Configurações" > "Tema".
  Esperado: "Clássico" é o primeiro da biblioteca e está "Em uso"; "Instalados (3)" mostra Clássico, Grafite e Claro, nenhum com "Remover".
- [ ] Abra uma pasta de projeto, crie um terminal comum e rode `echo ok`, `dir` e `git status`. Depois crie um terminal do Claude Code (ou do Codex) e abra um arquivo pelo painel "Arquivos".
  Esperado: o terminal mostra o prompt, roda os comandos e mostra a saída, com as cores legíveis; o Claude Code abre dentro da aba e responde; o arquivo abre na aba de leitura, com as cores da sintaxe e as mudanças marcadas.
- [ ] Saia pelo ícone da bandeja ("Sair") e olhe `%APPDATA%` no Explorer.
  Esperado: a pasta `terminal-ia` (dados do app de antes) continua lá; os dados do novo ficam em `terminal-ia-v2`.
- [ ] Abra o portátil, `TerminalIA-0.2.0-portable.exe`, de qualquer pasta.
  Esperado: abre o mesmo app, com o ícone ">_", sem instalar nada; ele usa a mesma pasta de dados `terminal-ia-v2`.
- [ ] (Opcional, no fim) Desinstale o Terminal IA por "Aplicativos" e escolha "Desinstalar e manter meus dados" (a página do desinstalador está na seção 23).
  Esperado: o desinstalador tem o ícone ">_" e tira o app e os atalhos; as pastas de dados `terminal-ia` e `terminal-ia-v2` ficam.

Fora deste roteiro: a caixa de erro do Windows "Terminal IA não conseguiu iniciar" (banco de dados corrompido ou travado) é conferida só por desenvolvedor, à mão; não corrompa o seu banco para testá-la.

## 22. Terminal de administrador

Quem eleva é o Windows: o app só abre a janela e não lê nem escreve nela. Precisa de uma conta que possa aprovar a confirmação (UAC).

- [ ] Com uma pasta aberta, clique no "+". Passe o mouse sobre "PowerShell como administrador".
  Esperado: as duas últimas opções do menu são "PowerShell como administrador" e "Prompt de Comando como administrador", cada uma com um escudo, separadas das outras por uma linha. A dica diz "Abre numa janela do Windows, com a confirmação do Windows". Sem pasta aberta (depois de "Fechar projeto"), o "+" não existe.
- [ ] Escolha "PowerShell como administrador" e aprove a confirmação do Windows. Na janela nova, rode `Get-Location` e `([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)`.
  Esperado: abre uma janela do PowerShell do Windows (fora do app, sem aba nova), na pasta do projeto, e o segundo comando responde `True`. O app continua como estava, sem administrador.
- [ ] Repita com "Prompt de Comando como administrador": rode `cd` e `net session`.
  Esperado: a janela abre na pasta do projeto, e `net session` não dá "Acesso negado".
- [ ] Escolha uma das duas e recuse a confirmação do Windows (Não, ou feche a janela dela).
  Esperado: o app avisa "Cancelado no Windows" e nenhuma janela fica aberta.
- [ ] Abra uma pasta de projeto com nome difícil (por exemplo `C:\teste 'aspas' $env & ^ ; ç`) e abra os dois terminais de administrador nela.
  Esperado: os dois chegam exatamente nessa pasta, e nada do nome é executado como comando. Numa pasta com `%` ou `!` no nome, o Prompt de Comando abre sem trocar de pasta e o app avisa "A janela pode ter aberto em outra pasta"; confira a pasta antes de usar.
- [ ] Se tiver uma pasta de projeto numa unidade de rede mapeada (por exemplo `Z:\proj`), abra um terminal de administrador nela. Abra também uma pasta com `[` ou `]` no nome (por exemplo `C:\teste [b]`).
  Esperado: o app avisa "A pasta do projeto está numa unidade de rede. A janela de administrador pode não enxergar essa unidade." (o Windows costuma esconder as unidades mapeadas de quem é administrador), e a janela pode abrir em outra pasta. Com `[` ou `]` no nome, as duas janelas abrem exatamente nessa pasta.
- [ ] Use só o teclado: `Tab` até o "+", seta para cima (abre pelo fim) e `Enter` na opção.
  Esperado: o foco aparece nas opções, `Enter` pede a confirmação do Windows uma única vez, e segurar `Enter` ao abrir o menu não escolhe nada sozinho.

## 23. Atualização automática, publicação e desinstalador

Os itens com instalador, atualização e desinstalador são num computador de teste, nunca no de quem desenvolve. Os de atualização precisam de uma release publicada em `matxxs/terminal-ia` mais nova que a instalada. Antes de publicar qualquer versão, faça a seção 24 (ensaio da atualização).

- [ ] No `npm start`, abra "Configurações" > "Sobre".
  Esperado: "Terminal IA", "Versão 0.2.0" e "Procurar atualização" desligado; a linha embaixo diz "A atualização automática só funciona no app instalado.", e o leitor de tela a lê junto com o botão. Nenhum aviso de atualização aparece.
- [ ] Abra o portátil e vá a "Sobre".
  Esperado: o mesmo, com "No portátil, baixe a versão nova nas releases do GitHub.".
- [ ] No computador de desenvolvimento, depois do `npm run dist`, rode `npm run publicar -- -Simular`. Depois mude um arquivo do repositório (por exemplo, o `README.md`) sem commitar e rode de novo.
  Esperado: a primeira começa com "Fez o ensaio da atualização (README)? Publicar envia a versão para todos em até 4 horas.", mostra a versão, a tag, o commit e os 4 arquivos (instalador, portátil, `.blockmap` e `latest.yml`) com tamanho e sha256, e termina em "Simulação: as conferências locais passaram. Nada foi enviado.", sem pedir a versão. Num ramo que ainda não está no `main` do GitHub, ela recusa com "Envie o main para o GitHub antes de publicar.". A segunda recusa com "Não publicado: há mudanças não commitadas". Arquivos seus fora do git e fora do pacote (`.claude\`, `CLAUDE.md`, `dist-0.1\`...) não atrapalham. Nenhuma pede credencial.
- [ ] Num computador de teste com o Terminal IA 0.1.9 instalado e com pastas de projeto, publicada a 0.2.0, abra o 0.1.9 e espere o aviso de atualização dele; escolha reiniciar.
  Esperado: ele fecha, instala e abre o Terminal IA novo, na pasta em que o 0.1.9 estava. Em "Aplicativos" há um só "Terminal IA", versão 0.2.0. As pastas de projeto do 0.1.9 estão na barra lateral, com o aviso "Trouxemos N pastas do Terminal IA 0.1." uma vez; fechar e abrir de novo não repete o aviso nem duplica as pastas. `%APPDATA%\terminal-ia` continua lá, sem mudança.
- [ ] No app instalado, em "Sobre", aperte "Procurar atualização", com internet e sem internet.
  Esperado: aparece "Procurando…" e depois "Você está na versão mais recente."; sem internet, em vermelho e com o texto inteiro, "Não foi possível procurar atualização. Confira a internet e tente de novo.". A procura automática (ao abrir e a cada 4 horas) sem internet não mostra nada: o erro vai só para `%APPDATA%\terminal-ia-v2\logs\atualizacao.log`.
- [ ] Publicada uma versão mais nova, abra o app instalado e deixe um terminal rodando algo (ex.: `ping -t localhost`).
  Esperado: um aviso discreto "Baixando atualização N%" sobe até acabar; depois aparece o cartão "Atualização pronta", com a versão, "Mais tarde" e "Reiniciar agora". "Mais tarde" fecha o cartão, e "Sobre" continua com "Atualização pronta: versão X" e "Reiniciar agora".
- [ ] Aperte "Reiniciar agora" (no cartão ou em "Sobre").
  Esperado: com o terminal rodando, pergunta "Reiniciar para atualizar?" ("1 terminal está com um programa rodando…"); "Cancelar" deixa tudo como estava. Confirmando, o app avisa "Instalando a atualização. O Terminal IA fecha e abre de novo sozinho.", fecha, instala sem perguntar nada e abre na versão nova, com as mesmas pastas; "Sobre" mostra a versão nova.
- [ ] Use só o teclado no cartão e em "Sobre".
  Esperado: `Tab` chega a "Mais tarde" e "Reiniciar agora" com o foco visível; o leitor de tela lê "Atualização pronta" e a versão. Com "Mais tarde", o foco não se perde.
- [ ] Em "Aplicativos", desinstale o Terminal IA.
  Esperado: a primeira página pergunta "O que você quer fazer com o Terminal IA?", com "Reparar" marcado, "Desinstalar e manter meus dados" e "Desinstalar e apagar tudo, inclusive meus dados"; o texto desta última diz as duas pastas, `…\AppData\Roaming\terminal-ia-v2` e `…\AppData\Roaming\terminal-ia`. Nenhum texto fica cortado.
- [ ] Escolha "Reparar", com internet; repita sem internet.
  Esperado: com internet, baixa a versão mais recente, instala de novo em silêncio e diz "O Terminal IA foi reparado."; o app e os dados continuam. Sem internet, "Não foi possível reparar: …" e a página continua aberta.
- [ ] Desinstale com "Desinstalar e manter meus dados".
  Esperado: o app e os atalhos somem; as duas pastas de dados ficam.
- [ ] (Só num computador de teste, no fim) Instale de novo e desinstale com "Desinstalar e apagar tudo, inclusive meus dados".
  Esperado: o app, os atalhos e as duas pastas, `terminal-ia-v2` e `terminal-ia`, somem.

## 24. Ensaio da atualização (obrigatório antes de publicar)

Publicar manda a versão para todos os apps instalados em até 4 horas. Este ensaio faz, antes, o que o atualizador do 0.1.9 vai fazer em cada computador. Faça antes de cada `npm run publicar`, num computador de teste ou no seu, desde que tenha o Terminal IA 0.1.9 instalado (o ensaio troca o 0.1.9 por esta versão; os dados ficam). Quem faz é a pessoa, à mão.

- [ ] Rode `npm run dist`. Abra o 0.1.9 e confira que ele tem pastas de projeto. Num PowerShell, anote a pasta de instalação e a situação dos dados do 0.1:
  `(Get-ItemProperty 'HKCU:\Software\9addcab3-4489-5eaf-84fb-897a50cb1e36').InstallLocation`
  `Get-ChildItem $env:APPDATA\terminal-ia -Recurse -File | Get-FileHash | Select-Object Hash, Path > $env:TEMP\antes.txt`
  (rode a segunda linha depois de fechar o 0.1.9, no passo seguinte).
- [ ] Feche o 0.1.9 por completo (também "Sair" no ícone da bandeja). Rode o instalador com os mesmos argumentos que o atualizador do 0.1.9 passa (electron-updater 6, `NsisUpdater.js:107-113`: `--updated`, `/S` do `quitAndInstall(true, …)` e `--force-run` do `quitAndInstall(…, true)`):
  `& .\pacote\TerminalIA-<versão>-x64.exe --updated /S --force-run`
  Esperado: nenhuma janela do instalador; em até um minuto o Terminal IA abre sozinho.
- [ ] Confira o app que abriu.
  Esperado: ele roda da pasta anotada (Gerenciador de Tarefas > "Detalhes" > clique direito em "Terminal IA.exe" > "Abrir local do arquivo"). Em "Configurações do Windows" > "Aplicativos" há um só "Terminal IA", na versão nova. As pastas de projeto do 0.1.9 estão na barra lateral, e o aviso "Trouxemos N pastas do Terminal IA 0.1." apareceu uma vez (fechar e abrir de novo não repete). Em "Configurações" > "Sobre", "Versão <versão>".
- [ ] Feche o app e compare os dados do 0.1: `Get-ChildItem $env:APPDATA\terminal-ia -Recurse -File | Get-FileHash | Select-Object Hash, Path > $env:TEMP\depois.txt` e `Compare-Object (Get-Content $env:TEMP\antes.txt) (Get-Content $env:TEMP\depois.txt)`.
  Esperado: `Compare-Object` não mostra nada: `%APPDATA%\terminal-ia` ficou igual.
- [ ] (Opcional, o caminho inteiro do atualizador) Com o 0.1.9 instalado de novo, troque o conteúdo de `<pasta de instalação>\resources\app-update.yml` por `provider: generic`, `url: http://localhost:8080/` e `updaterCacheDirName: terminal-ia-updater` (uma chave por linha), sirva a pasta `pacote\` nesse endereço (por exemplo, `npx http-server pacote -p 8080`) e abra o 0.1.9.
  Esperado: ele acha a versão nova, baixa, avisa e, ao reiniciar, instala e abre a versão nova, com o mesmo resultado dos itens acima. O `app-update.yml` da versão instalada volta a apontar para o GitHub (vem no pacote).

## 25. Painel Commit, ramos e junção

Use um repositório de teste com servidor de verdade (um repositório novo no GitHub ou no servidor da empresa, só para isto), nunca o ramo principal de um projeto real: aqui você vai enviar commits e criar ramos. O app usa o git e o login que já estão no computador; ele nunca pede senha.

- [ ] Abra o repositório de teste, mude três arquivos em pastas diferentes, crie um arquivo novo e apague outro. Olhe a barra das abas e a barra de baixo; depois abra uma pasta sem git.
  Esperado: logo depois do botão do painel Arquivos há um botão só com o ícone do commit (um círculo cortado por uma linha), com "5" no canto; a dica diz "Commit". Na barra de baixo, o ramo virou um botão com "main ↓0 ↑0" (ou as contas certas). Na pasta sem git o botão não existe e o ramo volta a ser só texto.
- [ ] Clique no botão Commit; depois no botão do painel Arquivos; depois de novo no Commit. Saia do app e abra de novo.
  Esperado: o painel "Commit" abre no lugar do Arquivos, nunca os dois juntos; ao reabrir, volta o que estava aberto. Ao abrir, o app busca novidades do servidor: um commit feito no servidor aparece em "↓" sem você clicar em nada (o botão de recarregar faz o mesmo na hora). A árvore "Mudanças (5)" mostra as mesmas pastas e as mesmas letras que o TortoiseGit (M alterado, A novo, D apagado), tudo marcado.
- [ ] Desmarque um arquivo dentro de uma pasta; marque a pasta de novo; desmarque tudo e clique no botão de commit; marque dois arquivos e clique sem escrever mensagem.
  Esperado: a pasta em parte mostra "−"; marcá-la põe tudo de dentro. Sem nada marcado o botão diz "Marque o que vai no commit" e não faz nada; sem mensagem, o app pede a mensagem e põe o foco nela.
- [ ] Clique em "Sugerir a mensagem com a IA" (o Chat precisa estar com o Claude ou o Codex prontos). Depois faça o commit de só dois arquivos e rode `git log -1 --stat` e `git status` num terminal.
  Esperado: a mensagem aparece em português, sobre o que mudou nos arquivos marcados, com "Sugerida pelo Claude" (ou Codex); nada foi para o commit antes do seu clique. O commit tem só os dois arquivos; os outros continuam mudados e voltam marcados no painel.
- [ ] Clique no nome de um arquivo mudado e no de um apagado.
  Esperado: abre a aba de leitura com as mudanças marcadas, como no painel Arquivos; o apagado diz que o arquivo não existe mais.
- [ ] Clique em "Enviar" (a seta para cima). Crie um ramo pelo menu do ramo ("main ▾" ou o ramo da barra de baixo) e envie de novo.
  Esperado: antes de enviar o app pergunta "Enviar N commits para origin/main?"; no ramo novo pergunta "Publicar o ramo <nome> em origin?". O commit aparece no servidor. Se o git pedir login, pode aparecer a janela de login do próprio git (Git Credential Manager); sem ela, o app mostra a mensagem do git e diz para fazer o login uma vez pelo git (por exemplo, `git push` num terminal). O app nunca pede nem guarda senha.
- [ ] No servidor (pela página do GitHub, por exemplo), faça um commit no ramo; no app, faça outro commit local no mesmo ramo e clique em "Puxar".
  Esperado: "Seu ramo e o do servidor mudaram. Juntar agora?". "Agora não" não muda nada; "Juntar" faz uma junção normal (confira com `git log --graph --oneline -5`): nada de rebase, nada de histórico reescrito. Sem commit local, "Puxar" só avança o ramo.
- [ ] Com um arquivo mudado e sem commit, peça "Trocar de ramo…" no menu do ramo.
  Esperado: o app avisa que há mudanças sem commit e não troca. Sem mudanças, a lista mostra os ramos daqui e os que só existem no servidor, e a troca funciona.
- [ ] Crie um conflito de verdade: mude a mesma linha de um `.pas` em dois ramos, faça o commit nos dois e use "Juntar outro ramo em main…".
  Esperado: o painel diz "A junção parou: 1 arquivo com conflito" e "Nada foi perdido". O arquivo tem "C". Abra-o: cada lado está marcado e com nome ("o seu: main", "o que chega: <ramo>"), e as marcas aparecem na barra de rolagem. "Concluir a junção" não funciona enquanto houver "C".
- [ ] Clique em "Resolver com o Claude" (ou o nome da IA do Chat).
  Esperado: abre um terminal novo dessa IA no projeto, com o pedido já escrito, explicando a junção e pedindo para não fazer commit. Quando ela termina (o arquivo fica sem as marcas `<<<<<<<`, `=======`, `>>>>>>>`), o arquivo passa a "✓ pronto" sozinho em um ou dois segundos, e "Concluir a junção" faz o commit da junção. Confira com `git log -1` que ela não fez commit por conta própria.
- [ ] Repita o conflito e use "Desfazer a junção".
  Esperado: o app pergunta antes; ao confirmar, os arquivos voltam a como estavam antes da junção (`git status` limpo).
- [ ] Junção com conflito de uma imagem (mude o mesmo `.png` nos dois ramos) e de um arquivo apagado num ramo e mudado no outro.
  Esperado: os dois ficam com "C" (nunca "✓ pronto" sozinhos), com "binário — escolha um lado" e "apagado de um lado" embaixo do nome. "Escolher…" mostra "Ficar com a versão de main" e "Ficar com a de <ramo>" (na imagem) e "Manter o arquivo" e "Apagar o arquivo" (no apagado). Depois de escolher, a linha fica "✓ pronto"; "Concluir a junção" só funciona com os dois escolhidos. Confira com `git show --stat HEAD` que a imagem é a escolhida.
- [ ] Na junção com conflito de texto, tire as marcas de um arquivo só em parte e rode `git add` nele por um terminal; clique em "Concluir a junção".
  Esperado: o app recusa e diz qual arquivo e qual linha ainda têm marcas de conflito; a junção continua parada.
- [ ] Junte um ramo que traz um `.md` com um título sublinhado por `=======` (uma linha só com sete "=") e um conflito em outro arquivo; resolva o conflito e clique em "Concluir a junção".
  Esperado: o app recusa, diz o `.md` e a linha do título, e explica que, se a linha faz parte do arquivo, a junção se conclui pelo terminal com `git commit`. Pelo terminal, o commit da junção funciona.
- [ ] Rode `git rm --cached` num arquivo e `git init` numa subpasta com um arquivo dentro; abra o painel Commit.
  Esperado: as duas linhas aparecem sem caixinha de marcar, com "tirado do git — faça o commit pelo terminal" e "repositório dentro da pasta" embaixo do nome; clicar nelas não marca nada, e o commit do resto funciona.
- [ ] Mude um arquivo, rode `git add` nele, mude de novo e abra o painel Commit.
  Esperado: com ele marcado aparece "Arquivos marcados entram inteiros, como estão na pasta."; desmarcado, a nota some.
- [ ] Escreva uma mensagem e clique em "Sugerir a mensagem com a IA"; depois, clique de novo enquanto a IA escreve.
  Esperado: a sua mensagem fica no campo e a sugestão aparece ao lado, com "Usar a sugestão". Enquanto a IA escreve, o botão diz "Parar a sugestão"; clicar para a IA e mostra "Sugestão parada.". Logo depois, "Sugerir a mensagem com a IA" funciona de novo, sem dizer que já há uma pergunta em andamento.
- [ ] Antes de liberar: uma sugestão de commit real com o Claude e com o Codex, conferindo que a resposta vem e nenhuma ferramenta roda.
  Esperado: com cada uma das duas IAs no Chat, a mensagem sugerida aparece; no histórico da IA (ou na saída dela), nenhuma ferramenta foi usada (nada de ler arquivo, rodar comando ou pesquisar na internet).
- [ ] Num repositório de teste, ponha no commit um arquivo chamado `aux.txt` por um terminal (`git -c core.protectNTFS=false update-index --add --cacheinfo 100644,<hash de um blob>,aux.txt` e `git commit`), mude outro arquivo e abra o painel Commit.
  Esperado: antes do botão aparece "Há 1 arquivo com nome que o Windows não aceita neste repositório; um commit pelo painel o apagaria. Faça este commit pelo terminal (git add e git commit, sem nomes de arquivo)."; o botão diz "Commit só pelo terminal" e não faz nada (o leitor de tela lê o aviso junto com o botão). `git ls-tree HEAD` continua com `aux.txt`. Tirado o arquivo pelo terminal (`git rm --cached aux.txt` e um commit), o botão volta.
- [ ] Rode `git checkout --detach` num terminal, faça um commit por ele e volte ao painel: tente um commit pelo app; depois troque para main pelo menu do ramo.
  Esperado: o app recusa o commit e pede para criar um ramo antes. Ao trocar para main, uma janela avisa que 1 commit ficou para trás, com o hash e o comando `git branch nome-do-ramo <hash>` para guardá-lo.
- [ ] Num repositório sem "origin" e com dois servidores (`git remote rename origin servidor` e `git remote add backup <url>`), crie um ramo e envie.
  Esperado: o app pergunta em qual servidor publicar e publica só nele.
- [ ] Use só o teclado e o leitor de tela (NVDA ou Narrador): `Tab` até o botão Commit; setas e `Espaço` na árvore; `Enter` num arquivo; `F6` entre o painel e o terminal. Faça o mesmo na janela mínima e em dois temas (um escuro e o Claro).
  Esperado: o foco aparece sempre. O leitor fala "Commit, 5 arquivos mudados", o estado da caixa em cada linha (marcado, não marcado ou parcialmente marcado), e "alterado"/"novo"/"apagado". Na janela mínima só a parte de dentro do painel rola; a janela do app nunca rola. Tudo se lê bem nos dois temas.

## 26. Desfazer um trecho e editar o arquivo

Use uma cópia de um projeto Delphi de verdade, com git, e confira cada gravação no TortoiseGit ("Diff" e "Check for modifications").

- [ ] No painel Arquivos, dê um clique em um `.pas`, depois um clique em outro. Faça o mesmo no painel Commit.
  Esperado: abre uma aba com o nome em itálico (a dica diz "(pré-visualização)") e o texto só para ler, sem cursor de edição; o rodapé termina em "pré-visualização · N linhas · clique duplo ou Enter edita". O segundo clique troca o arquivo na mesma aba, no mesmo lugar da barra: nunca há duas em itálico.
- [ ] Dê clique duplo no arquivo na árvore; depois, em outro arquivo, `Enter` na árvore; e, numa terceira pré-visualização, clique duplo na própria aba.
  Esperado: nos três a aba fica (nome sem itálico) e já edita, sem botão "Editar": dá para digitar na hora, e `Ctrl+S` salva. Pelo `Enter` o cursor já está no texto. Um clique depois em outro arquivo abre outra pré-visualização ao lado, sem trocar a fixa.
- [ ] Numa pré-visualização rolada até o meio, dê clique duplo no meio de uma palavra; em outra, role até o meio, clique no texto e aperte `Enter`.
  Esperado: o clique duplo põe o cursor exatamente onde você clicou, sem selecionar a palavra, e o texto não pula (a linha fica no mesmo ponto da tela). Com `Enter`, o cursor vai ao começo da primeira linha à vista, e nenhuma linha nova entra no arquivo.
- [ ] Num `.pas` com "M" (Windows-1252, CRLF), na pré-visualização, passe o mouse sobre um trecho mudado e clique em "Desfazer este trecho". Depois, em "Trecho desfeito", clique em "Desfazer".
  Esperado: só aquele trecho volta a como está no último commit; o Diff do TortoiseGit mostra que o resto do arquivo não mudou (nem acentos, nem fins de linha, nem a última linha). "Desfazer" devolve o arquivo exatamente como estava (o Tortoise volta a mostrar a mudança, idêntica).
- [ ] Selecione com o mouse só algumas linhas de um trecho (por exemplo, as duas novas) e use "Desfazer as N linhas marcadas". Repita com `F7` e `Tab` até "Desfazer este trecho", `Enter`, e depois `Ctrl+Z`.
  Esperado: voltam só as linhas marcadas; o teclado faz o mesmo que o mouse; `Ctrl+Z` logo depois traz de volta.
- [ ] Com a aba lendo o arquivo, peça a uma IA para mexer nele e, antes de a aba se atualizar, clique em "Desfazer este trecho".
  Esperado: o app não grava; avisa que o arquivo mudou e relê. Nada do que a IA gravou se perde.
- [ ] Dê clique duplo no arquivo, digite, use `Tab`, `Shift+Tab`, `Ctrl+Z`, `Ctrl+Y`, `Ctrl+F` (Enter, Shift+Enter, Esc), `Ctrl+↓`, `Ctrl+↑`, `F7`. Escreva com acentos e com teclado de outra língua (ou IME, se tiver).
  Esperado: as cores continuam enquanto digita; a margem mostra "+", "~" e "−" e muda ao digitar; a contagem do topo acompanha; as setas com `Ctrl` levam o cursor ao começo da mudança, e depois da última avisam "Última mudança." (sem voltar ao começo). A aba troca o X por um ponto ("não salvo"); a barra de baixo diz "… · CRLF · não salvo · Ctrl+S salva". Na vertical, só a régua à direita do texto, como lendo: o polegar e as marcas, que mudam ao digitar; arrastar, clicar no trilho e a roda rolam o texto. A página não rola inteira.
- [ ] `Ctrl+S`. Depois abra o arquivo no Delphi e no Diff do TortoiseGit.
  Esperado: o ponto volta a ser X; o arquivo continua Windows-1252 com CRLF; só as linhas que você mexeu aparecem no Diff. Num arquivo UTF-8 com BOM, LF ou UTF-16, o formato também fica igual.
- [ ] Na aba fixa (editando), passe o mouse sobre um trecho mudado e clique em "Desfazer este trecho"; depois `Ctrl+Z`. Pelo teclado: `F7` até um trecho, `F6`, `Tab` até "Desfazer este trecho" e `Enter`. Por fim, digite uma letra dentro de um trecho e clique no botão logo em seguida, sem pausa.
  Esperado: as linhas voltam ao último commit no editor, e a aba fica "não salvo"; o Diff do TortoiseGit ainda mostra o trecho (nada foi gravado) até o `Ctrl+S`. `Ctrl+Z` traz as linhas de volta de uma vez. O leitor de tela, no `F7`, diz "… F6 e Tab: Desfazer este trecho.". Com a letra digitada sem pausa, o app recusa com "Este trecho mudou depois de marcado: confira as marcas e tente de novo." e não mexe no texto; logo depois o botão volta a funcionar. Num arquivo com conflito ou num arquivo novo ("A"), o botão não aparece. Num arquivo sem mudança no git, ele aparece assim que a margem marca o que você digitou.
- [ ] Numa pré-visualização com linhas compridas, role o texto para o lado e dê clique duplo numa letra perto do meio.
  Esperado: a aba fixa abre com o cursor naquela letra, e o texto não pula, nem para o lado nem para cima.
- [ ] Digite um caractere que não existe em Windows-1252 (por exemplo "→" ou "中") e salve.
  Esperado: o app avisa qual caractere e em que linha, e não grava nada.
- [ ] Editando sem salvar, peça a uma IA para gravar o mesmo arquivo; depois `Ctrl+S`.
  Esperado: aparece o aviso "O arquivo mudou no disco…"; `Ctrl+S` não grava por cima e mostra as duas versões. "Ficar com a do disco" troca o texto do editor pelo da IA; "Gravar a minha por cima" pergunta antes e só então grava.
- [ ] Com algo não salvo: feche a aba (X, botão do meio, `Delete`, `Ctrl+Shift+W`); use "Fechar projeto" e "Remover do app…"; feche a janela pelo X (e com a opção de bandeja, saia pelo menu da bandeja).
  Esperado: sempre "Salvar as alterações em <nome>?", com o foco em "Salvar". "Voltar" (ou `Esc`) não muda nada; "Descartar alterações" fecha sem gravar; "Salvar" grava e segue. Ao sair do app, depois de responder, ele fecha de verdade.
- [ ] Em Configurações > Parâmetros > Arquivos, marque "Salvar sozinho os arquivos editados", edite e espere; troque de aba no meio de uma digitação; feche a aba com algo por salvar.
  Esperado: grava um segundo depois que você para de digitar e ao trocar de aba; fechar não pergunta (salva). Desmarcado, volta o `Ctrl+S` e a pergunta.
- [ ] Abra um arquivo grande (mais de 1 MB), um marcado como "Somente leitura" nas propriedades do Windows e uma imagem, com clique duplo.
  Esperado: a aba fica (sem itálico), mas só para ler, com o nome "<nome>, só leitura" e o motivo na própria aba; nos dois primeiros não aparece "Desfazer este trecho". Nada é gravado.
- [ ] Repita o editar e a pergunta só com o teclado e com o leitor de tela (NVDA ou Narrador), em Grafite e em Claro: na árvore, espaço e depois `Enter`.
  Esperado: com o espaço, o leitor diz "Texto de <nome>, pré-visualização" e "Enter ou clique duplo no texto abre para editar."; com `Enter`, "Texto de <nome>, editando", com o cursor no texto. A aba é lida com ", pré-visualização" ou ", editando". `F6` sai do texto; o anel de foco aparece nos botões de desfazer, na busca e no modal; seleção e cursor se veem bem nos dois temas.
- [ ] Num `.pas` com "M" cujo commit é Windows-1252 e que tem "Ã©" escrito de propósito, dê clique duplo nele, digite e, sem salvar, faça o commit do arquivo pelo terminal (ou pelo TortoiseGit). Depois `Ctrl+S`.
  Esperado: o texto da aba não muda ("Ã©" continua "Ã©"), o rodapé continua "Windows-1252", e `Ctrl+S` grava sem aviso de "mudou no disco". Num `.md` com os mesmos bytes, o app sempre lê "é" (UTF-8).
- [ ] Com um arquivo editado e não salvo, aperte "Reiniciar agora" no cartão "Atualização pronta" (ou em "Sobre").
  Esperado: antes de instalar, "Salvar as alterações em <nome>?". "Voltar" não instala e o app continua aberto; "Salvar" ou "Descartar alterações" e a instalação segue.
- [ ] Em "Configurações" > "Atalhos", tente pôr "Próxima mudança no arquivo" em `Ctrl+←`, `Ctrl+Z`, `Tab` e numa letra.
  Esperado: recusado, com o motivo ("No editor de arquivo, … anda pelo texto." e parecidos); `F9` ou `Ctrl+Shift+Y` são aceitos.
- [ ] Editando, digite duas palavras; `Ctrl+Z` duas vezes, `Ctrl+Y` e `Ctrl+Shift+Z`. Depois `Ctrl+S` e `Ctrl+Z`.
  Esperado: como no VS Code, cada `Ctrl+Z` tira uma palavra e `Ctrl+Y` ou `Ctrl+Shift+Z` a põem de volta. Depois do `Ctrl+S`, `Ctrl+Z` volta para antes do salvar: a aba ganha o ponto de "não salvo", e a margem marca a linha.
- [ ] Use "Ficar com a do disco" (com uma IA gravando o arquivo) e "Descartar alterações" ao fechar o projeto com o arquivo numa aba; em cada caso, `Ctrl+Z`. Edite também dois arquivos em abas diferentes e use `Ctrl+Z` em um deles.
  Esperado: `Ctrl+Z` traz de volta o texto de antes; o outro arquivo não muda. Fechar a aba esquece o desfazer dela.
- [ ] Em "Configurações" > "Atalhos", veja o grupo "No editor de arquivo" e busque "refazer" e "ctrl z".
  Esperado: `Ctrl+S`, `Ctrl+Z`, `Ctrl+Y` ou `Ctrl+Shift+Z` e `Ctrl+F`, "Fixas, como no VS Code", sem "Alterar". Mesmo com outro atalho do app em `Ctrl+S`, dentro do editor `Ctrl+S` salva.
- [ ] Escreva na mensagem do painel Commit, digite no editor (inclusive `Ctrl+V`, `Ctrl+X`, `Ctrl+Backspace`, `Enter`), volte à mensagem e use `Ctrl+Z`. Repita com a aba do terminal à vista no lugar do editor, e na busca do editor (`Ctrl+F`). Depois digite no editor, vá ao Chat, escreva e use `Ctrl+Z`.
  Esperado: `Ctrl+Z` desfaz o que se digitou na mensagem (na busca, no Chat); o texto do arquivo não muda, nem o cursor e a rolagem dele. No editor, `Ctrl+Z` desfaz o que se digitou nele.
- [ ] Com o teclado ABNT2, digite no editor "ação" e "é" com as teclas de acento (`~` e `´`, depois a letra). Vá à mensagem do painel Commit, escreva e use `Ctrl+Z`.
  Esperado: no editor sai "ação" e "é", sem acento sobrando nem letra a mais; `Ctrl+Z` no editor tira a palavra inteira. Na mensagem, `Ctrl+Z` desfaz o que se escreveu nela, e o editor não muda.
- [ ] Abra um arquivo de 20.000 linhas com clique duplo e digite rápido, segure uma letra, `Backspace`, `Delete` e `Enter` no meio dele.
  Esperado: as letras aparecem sem atraso, como num arquivo pequeno; ao soltar a tecla, nada continua a ser escrito.
- [ ] No VS Code e no editor, com o cursor em `foo| bar` use `Ctrl+Delete`; no fim de uma linha seguida de outra recuada (`foo|` e `    bar`), `Ctrl+Delete`; e em `foo bar|`, `Ctrl+Backspace`.
  Esperado: o mesmo nos dois: só os espaços somem (`foobar`); as linhas se juntam sem o recuo (`foobar`); a palavra `bar` some. Cada um é um `Ctrl+Z`.
- [ ] Com a busca (`Ctrl+F`) aberta e um achado marcado, clique no texto e digite uma palavra.
  Esperado: entra o que se digitou, no lugar do cursor; o achado não é trocado nem selecionado. A contagem se refaz; `Enter` e os botões da busca levam ao achado.
- [ ] Numa junção parada, abra o arquivo com conflito pelo painel Commit com um clique, use `Ctrl+↓`, `Ctrl+↑` e `F7` lendo; depois clique duplo nele (ou `Enter`), resolva um conflito à mão e depois o outro.
  Esperado: lendo, "Conflito 1 de 2" e "Último conflito." (uma vez com a tecla segurada). Editando, as partes de cada ramo ficam marcadas, o topo diz "2 conflitos neste arquivo", depois "1 conflito"; sem marcas, volta a contar os trechos desde o último commit.

## 27. Sugestão da mensagem: botão só com ícone e texto em português

- [ ] No painel Commit, passe o mouse sobre o botão da faísca (abaixo da mensagem), depois chegue nele com Tab.
  Esperado: nos dois casos aparece a dica "Sugerir a mensagem com a IA"; Esc fecha a dica sem tirar o foco; o botão tem o anel de foco visível e não é menor que 32 px.
- [ ] Com um leitor de tela (ou o Narrador), pare no botão. Clique nele e pare de novo.
  Esperado: lê "Sugerir a mensagem com a IA" e, enquanto a IA escreve, "Parar a sugestão"; o desenho muda de faísca para quadrado (não só a cor).
- [ ] Olhe o botão em alguns temas (claro, Classico, Dracula, Solarized).
  Esperado: o ícone e a dica se leem bem em todos.
- [ ] Com o Chat em Claude, marque mudanças cujo diff e cujos commits recentes estejam em inglês e peça a sugestão (uma vez, de verdade).
  Esperado: o assunto e o corpo vêm em português do Brasil; o jeito (por exemplo o prefixo "feat:") segue o do projeto.
- [ ] Repita com o Chat em Codex.
  Esperado: igual, em português do Brasil.

## 28. Pastas que levam às mudanças e "Só alterados"

Use um projeto grande de verdade, com git, e algumas mudanças espalhadas em pastas fundas (um alterado, um novo).
- [ ] Abra o painel Arquivos com as pastas fechadas. Siga, pelas pastas coloridas e pelos números (`src ● 3`), até cada arquivo alterado.
  Esperado: cada pasta no caminho mostra a cor da mudança mais importante que tem dentro (conflito vermelho, alterado amarelo, novo verde) e quantos arquivos mudados há; o número bate com o do painel Commit, sem contar os arquivos apagados nem os de repositórios aninhados, que o painel Arquivos não mostra; pasta sem mudança fica como era.
- [ ] Com um leitor de tela, pare numa pasta com mudança dentro.
  Esperado: lê o nome e "3 arquivos mudados dentro" (singular: "1 arquivo mudado dentro"), sem ler a bolinha.
- [ ] Clique em "Só alterados" (ou Tab até ele e `Enter`/`Espaço`).
  Esperado: a árvore mostra só as pastas que levam aos mudados e esses arquivos, já abertos; o botão mostra um visto e o foco aparece. Digite um nome no filtro: ele vale junto. Sem nada mudado, a árvore diz "Nenhum arquivo mudado.". Desligue: a árvore volta com as pastas que estavam abertas.
- [ ] Com "Só alterados" ligado, numa pasta aberta use `←`, de novo `←`, depois `→`, `Enter` e `Espaço`; clique numa pasta. Desligue o botão e ligue de novo.
  Esperado: como na árvore normal: `←` fecha a pasta (e, fechada, vai à pasta de cima), `→` e `Enter` abrem, `Espaço` e o clique abrem e fecham; o leitor diz "recolhido"/"expandido". Desligado, a árvore normal volta exatamente como estava; ligado de novo, as pastas que você fechou ali continuam fechadas.
- [ ] Feche e abra o app; abra a pasta de um projeto sem git.
  Esperado: "Só alterados" volta como ficou; sem git o botão não aparece.
- [ ] Faça uma junção com conflito (painel Commit) e olhe a árvore.
  Esperado: o arquivo tem a marca C vermelha, "em conflito" para o leitor de tela, e a pasta dele fica vermelha. Olhe em um tema escuro e no Claro: os nomes coloridos se leem bem.

## 29. Conversas das IAs que voltam ao reabrir

Use o Claude Code de verdade num projeto de teste. Saia sempre por completo (bandeja > "Sair"); fechar só a janela no X deixa tudo rodando na bandeja.

Guardar as conversas precisa do Node.js no PATH, como os painéis de subagente. Sem ele, as abas do Claude não voltam.

- [ ] Abra um Claude Code, faça uma pergunta curta e espere a resposta. Saia por completo e abra o app de novo.
  Esperado: o app volta à mesma pasta e à mesma aba. No lugar do terminal aparece "Retomando a conversa…", com um ponto que pulsa. Quando a conversa termina de aparecer, o terminal fica à vista com a mesma conversa e o foco vai para ele. O comando `claude --resume …` nunca aparece na tela.
- [ ] Repita com três abas do Claude, cada uma com uma conversa, deixando a do meio à vista ao sair.
  Esperado: só a do meio retoma ao abrir. As outras mostram "pausada" na aba, e o leitor de tela lê "pausada, retoma ao abrir". Cada uma retoma quando você a abre, uma vez só.
  - Passar pelas abas pausadas com as setas ou com Ctrl+Tab não retoma as que você só atravessa. Só a aba em que você para retoma, depois de um instante. Um clique ou Enter retoma na hora.
- [ ] Com dois projetos lado a lado, cada um com uma aba do Claude à vista, saia por completo e abra de novo.
  Esperado: a aba à vista de cada lado retoma.
- [ ] Numa conversa longa, observe a troca de "Retomando a conversa…" para o terminal.
  Esperado: a capa só sai depois que a conversa inteira foi desenhada.
  - Se a capa sair cedo (dá para ver a conversa sendo redesenhada) ou demorar bem mais que o desenho, anote quanto tempo levou.
  - Depois de 15 segundos sem terminar, o terminal aparece de qualquer jeito.
- [ ] Numa aba do Claude, digite `/clear`, faça outra pergunta, saia por completo e abra de novo.
  Esperado: volta a conversa de depois do `/clear`, não a antiga.
- [ ] Feche uma aba do Claude pelo X (confirmando), saia por completo e abra de novo.
  Esperado: ela não volta.
- [ ] Numa aba do Claude, digite `/exit`. Saia por completo e abra de novo.
  Esperado: essa aba não volta, porque a IA terminou dentro dela (código 0).
  - Se o Claude da aba terminar com erro depois de você digitar alguma coisa, ou numa aba que não foi retomada, a conversa fica guardada. Essa aba volta pausada, ou retoma, se for a aba à vista.
  - Logo depois de uma retomada, sem nada digitado, um erro mostra o aviso "Não deu para retomar esta conversa." no lugar disso.
- [ ] Abra um Codex, um PowerShell e um Claude, e converse no Codex. Antes de sair, olhe a linha de comando do Codex: Gerenciador de Tarefas > "Detalhes" > clique direito no cabeçalho > "Selecionar colunas" > "Linha de comando". Saia por completo e abra de novo.
  Esperado:
  - Só o Claude volta. As abas do Codex não voltam nesta versão, e o terminal comum também não.
  - O Codex foi aberto sem `--dangerously-bypass-hook-trust`, sem `resume` e sem `--last`.
  - O app nunca pede para confiar em ganchos do Codex.
- [ ] Com uma conversa do Claude aberta, reinicie o Windows (Iniciar > Reiniciar) sem sair do app.
  Esperado: ao abrir o app depois, a conversa volta, como ao sair pela bandeja. Se não voltar, anote: o Windows pode fechar o app antes de ele marcar a saída, e esse caso é só "melhor esforço".
- [ ] Com uma atualização pronta, clique em "Reiniciar agora" com uma conversa do Claude aberta.
  Esperado: depois de instalar, o app abre com a conversa de volta.
- [ ] Ao reabrir, use só o teclado e o leitor de tela (NVDA ou Narrador): ouça a aba à vista e as pausadas, e abra uma pausada pelas abas. Repita num tema escuro, no Claro e com "Mostrar animações" desligado no Windows (Configurações > Acessibilidade > Efeitos visuais).
  Esperado:
  - O leitor fala "Retomando a conversa de <nome>…".
  - O foco espera na aba e vai para o terminal quando a conversa aparece.
  - Sem animações, o ponto da capa fica parado.
  - Os textos se leem bem nos dois temas.
  - A conversa que não volta (a CLI termina antes de ficar pronta, no máximo 15 s) é difícil de provocar com o Claude de verdade. O aviso dela foi conferido nos testes de tela (test/tela/retomada.cjs):
    - "Não deu para retomar esta conversa." com a última linha que a CLI escreveu, sem o código da conversa;
    - os botões "Começar uma nova" e "Fechar aba";
    - o aviso continua lá depois de ir a Configurações e voltar.
  - Se acontecer, confira: o leitor fala "Não deu para retomar a conversa de <nome>." e o foco vai para "Começar uma nova".

## Varredura antes da 0.2.0

Só o que uma pessoa confere, no app instalado.

- [ ] Olhe o nome do app em todo lugar: título da janela, barra de tarefas, dica e menu do ícone da bandeja, a notificação de "continua na bandeja", a janela "Sobre", e as telas do instalador e do desinstalador.
  Esperado: sempre "Terminal IA", sem "v2" em nenhum deles (só o caminho `%APPDATA%\terminal-ia-v2`, quando o instalador o cita, tem "v2").
- [ ] Clone um repositório grande sem as árvores (`git clone --filter=tree:0 <url>`), adicione-o como projeto, mude um arquivo e abra o painel Commit. Se o servidor não aceitar o clone parcial, desligue a rede depois de clonar.
  Esperado: o painel mostra as mudanças (não fica vazio nem com erro); antes do botão aparece "Não deu para conferir os nomes dos arquivos deste repositório; faça este commit pelo terminal."; o botão fica parado ("Commit só pelo terminal") e o leitor de tela lê a nota ao chegar nele. O commit pelo terminal funciona.
- [ ] Com uma atualização baixada ("Reiniciar agora" disponível), faça o instalador falhar (por exemplo, bloqueie o instalador baixado pelo antivírus, ou renomeie a pasta de atualizações pendentes do app) e clique em "Reiniciar agora".
  Esperado: o app continua aberto; o Chat volta a responder a uma pergunta nova sem fechar e abrir o app; "Reiniciar agora" pode ser tentado de novo.

## Se algo estiver errado

Anote e envie:

- A tela (boas-vindas, chat, terminais, configurações e a seção dela) e o passo deste checklist.
- O que era esperado e o que aconteceu (print ajuda).
- O tema ativo no momento (principalmente em problema de legibilidade).
- A CLI envolvida (Claude Code, Codex, terminal comum...) e a versão, em problemas de digitação ou de status.
- Se usou teclado, leitor de tela ou "reduzir movimento".
