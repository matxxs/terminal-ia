# Git no app: commit, puxar, enviar, ramos e junção

Data: 2026-12-11. Aprovado pelo usuário no chat ("sim, pode seguir"), depois de pedir sugestões para "escrever commit, dar git
push, git pull e merge, que são os principais", simplificar "como o Visual Studio" e escolher os arquivos do commit "por pasta,
como a estrutura de pastas dos arquivos, com a checkbox para marcar". Canvas: https://claude.ai/artifact/AvrKiYMKzb1BS4s6P9a7QH (parte "Git no mesmo painel")
(telas "Commit: marque pastas ou arquivos na árvore", "Clicar num arquivo de Mudanças abre o .pas com as mudanças marcadas",
"Junção com conflito, resolvida com o Claude" e "Menu do ramo, na barra de baixo"). Usa o painel e a aba de leitura do
painel Arquivos (`2026-12-11-terminal-ia-v2-arquivos-design.md`).

## Regra que vale para tudo

- Usa o git e o login que já estão no computador. O app não guarda nem pede senha; se o git precisar de login, mostra a
  mensagem dele e diz para fazer o login uma vez pelo git.
- Só comandos com argumentos, sem shell, com tempo limite, um de cada vez por projeto. Nunca `--force`, nunca `--no-verify`
  (as checagens do projeto rodam sempre), nunca `reset --hard`, `clean`, apagar ramo ou reescrever histórico.
- Erro do git aparece resumido em português, com o texto original do git logo abaixo, para quem quiser ler.

## 1. Botão e painel Commit

- Botão só de ícone "Commit" (um círculo cortado por uma linha, o símbolo de commit) na barra das abas, logo depois do botão
  Arquivos; dica "Commit", `aria-pressed`, e um número no canto com os arquivos mudados (no `aria-label` também: "Commit, 5
  arquivos mudados"). Só aparece em pasta com git. Pedido do usuário: "um ícone somente para arquivo e outro somente commit".
- Abre o painel Commit no mesmo lugar do painel Arquivos: um de cada vez; clicar no botão do outro troca o painel, clicar no
  do painel aberto fecha. O app lembra qual estava aberto. O painel Arquivos não tem abas.
- Topo do painel Commit: título "Commit", "main ▾" (abre o menu do ramo) e, só em ícones com dica: "Buscar novidades",
  "Puxar" com o número de commits a puxar, "Enviar" com o número a enviar. Busca novidades (fetch) ao abrir o painel e pelo
  botão.

## 2. Commit

- Campo da mensagem com o botão "Sugerir a mensagem com a IA" dentro dele: usa a IA escolhida para o Chat (Claude ou Codex),
  pelo mesmo caminho do Chat, mandando só as mudanças dos arquivos marcados (com limite de tamanho). A pessoa revisa; nada é
  commitado sem o clique dela. Gasta uso do plano da pessoa.
- Botão dividido "Commit de N arquivos"; a seta abre "Commit e enviar". Sem nada marcado: "Marque o que vai no commit", e o
  botão não faz nada. Mensagem vazia: pede a mensagem.
- "Mudanças (n)": árvore de pastas como a do painel Arquivos, cada linha com caixinha. Marcar uma pasta marca tudo o que mudou
  dentro dela; pasta com só uma parte marcada mostra "−" (estado misto, também para leitor de tela). Começa com tudo marcado.
  Marcas M (alterado), A (novo), D (apagado). Clicar no nome abre a aba de leitura com as mudanças marcadas.
- O commit leva só os arquivos marcados, com a mensagem como está.
- O ícone de sugerir só aparece com o campo vazio. A sugestão entra no campo e fica só o texto (Ctrl+Z traz o anterior); o aviso de revisar é só para leitor de tela.
  Enquanto a IA escreve, o mesmo botão vira "Parar a sugestão"; parada, uma sugestão nova já pode ser pedida. A IA recebe só
  o texto (sem ferramentas: `--tools ""` no Claude; sem busca na web; uma resposta só); arquivo que costuma guardar senha (.env, chaves, .pem, altis.ini, .ini com senha) vai só pelo nome.
- O que não vai pelo painel aparece na árvore sem caixinha de marcar, com o porquê embaixo do nome: "repositório dentro da
  pasta" (um repositório git dentro do projeto) e "tirado do git — faça o commit pelo terminal" (`git rm --cached`).
- Nome de arquivo que o Windows não aceita (nome reservado como `aux.txt`, caractere de controle): fica fora da lista e, se
  houver um no repositório (no HEAD, pelo `git ls-tree`, ou no índice), o commit pelo painel é recusado. O commit com caminhos
  refaz o índice a partir do HEAD, e o git do Windows grava esses arquivos como apagados. O painel diz antes do botão "Há N
  arquivo(s) com nome que o Windows não aceita neste repositório; um commit pelo painel o(s) apagaria. Faça este commit pelo
  terminal (git add e git commit, sem nomes de arquivo)."; o botão diz "Commit só pelo terminal", parado, com o aviso na
  descrição; o main recusa com o mesmo texto.
- Arquivo com uma parte já no índice (preparada pelo terminal): marcado, entra inteiro, como está na pasta; a nota "Arquivos
  marcados entram inteiros, como estão na pasta." aparece só quando um desses está marcado.
- Fora de um ramo (HEAD solta), o commit é recusado: "Você não está em nenhum ramo. Crie um ramo antes (Criar ramo…)."

## 3. Puxar, enviar e ramos

- Puxar: só avança se não precisar juntar. Se o ramo local e o do servidor mudaram, pergunta "Seu ramo e o do servidor
  mudaram. Juntar agora?" antes de juntar.
- Enviar: pergunta antes, "Enviar N commits para origin/<ramo>?". Ramo sem par no servidor: "Publicar o ramo <ramo> em
  <servidor>?" (origin, ou o único servidor). Sem origin e com mais de um servidor, pergunta em qual publicar.
- Trocar de ramo saindo de uma HEAD solta que deixa commits sem ramo avisa numa janela, com o hash e o comando para guardá-los.
- Menu do ramo, aberto pelo "main ▾" do painel e pelo ramo na barra de baixo (que vira botão com ↓n ↑n): cabeçalho com o ramo
  e as contagens; Puxar; Enviar N commits; Trocar de ramo… (com mudanças sem commit, avisa e não troca); Criar ramo… (a partir
  do atual); Juntar outro ramo em <atual>….

## 4. Junção com conflito

- O painel avisa "A junção parou: N arquivos com conflito" e "Nada foi perdido", com "Resolver com a IA" (abre um terminal
  novo dessa IA no projeto, com o pedido já escrito: resolver os conflitos mantendo a intenção dos dois lados, sem commit) e
  "Desfazer a junção" (pede confirmação).
- Lista "Com conflito": "C" enquanto o arquivo tiver marcas de conflito, "✓ pronto" quando não tiver mais.
- Conflito sem marcas não começa "pronto": fica "C" até sair do estado de conflito no git, com o tipo embaixo do nome.
  Binário ("binário — escolha um lado") e sem marcas: "Escolher…" abre "Ficar com a versão de <ramo atual>", "Ficar com a de
  <outro ramo>" e "Usar o arquivo como está na pasta". Apagado de um lado ("apagado de um lado"): "Manter o arquivo" e
  "Apagar o arquivo". Submódulo ("submódulo — resolva pelo terminal"): sem escolha no app, e não abre na aba de leitura.
  Cada escolha roda um comando conferido (`checkout --ours|--theirs -- <arquivo>`, `add -- <arquivo>`, `rm -- <arquivo>`).
- "Concluir a junção" só funciona quando nenhum arquivo tem "C", e ainda confere o índice do repositório inteiro (`git diff
  --cached --check --no-relative`): se sobrou marca de conflito num arquivo adicionado pelo terminal, recusa e diz o arquivo e
  as linhas. O git aponta também uma linha que é só "=======" de verdade (um título sublinhado em Markdown); a recusa diz
  então: "Se essa linha faz parte do arquivo (por exemplo, um título sublinhado com =======), conclua pelo terminal com git
  commit."
- O pedido à IA lista os arquivos de texto com conflito, diz quais ela não deve mexer (binário, apagado, submódulo) e proíbe
  commit, `merge --abort`, `reset`, `checkout --ours/--theirs` e `stash`.
- Na aba de leitura, as partes de cada lado do conflito aparecem marcadas e nomeadas ("o seu: main", "o que chega:
  feature/desconto").

## Pronto quando

1. Commit com pastas e arquivos marcados, mensagem sugerida, puxar, enviar, publicar ramo, trocar, criar e juntar ramos, e o
   conflito (resolver com a IA, desfazer, concluir) funcionam como acima.
2. Testes com repositórios temporários e um repositório local fazendo o papel de servidor; nada toca os repositórios reais da
   pessoa nem a rede. Um teste prova que nenhum comando usa `--force` ou `--no-verify`.
3. Valem as regras do app: cor por `var(--…)`, texto de 12px ou mais, alvos de 32px ou mais, foco visível, AA nos 13 temas,
   estado nunca só pela cor, `textContent`, textos em PT-BR, `prefers-reduced-motion`, sem dependência nova, IPC
   `{ok, dados|erro}` validado no main com conferência da janela. Uma exceção aos 32px: o botão do ramo na barra de baixo tem
   27px de altura, porque a barra tem 28px. Passa no mínimo do WCAG 2.5.8 (AA, 24px), e o mesmo menu abre pelo "main ▾" do
   painel Commit, que tem 32px.
4. `npm test`, `npm run typecheck`, `npm run build` e `npm run test:tela` passam.
