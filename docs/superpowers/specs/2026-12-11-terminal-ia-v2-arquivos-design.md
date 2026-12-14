# Painel Arquivos e aba de leitura com as mudanças marcadas

Data: 2026-12-11. Aprovado pelo usuário no chat ("gostei"), com dois pedidos já incluídos: marcar as linhas alteradas e
novas "igual o Tortoise" e deixar o botão só com o ícone "para ocupar menos espaço".

Pedido: "a questão dos arquivos do projeto, deve ser possível abrir esses arquivos, depende da linguagem para visualizar e
deve carregar na formatação da linguagem". Desenho de referência: página 1 do PDF "Terminal IA — Telas do App" (painel
Arquivos à direita da tela de terminais) e o canvas do Claude Design "Painel Arquivos na tela de terminais"
(https://claude.ai/artifact/AvrKiYMKzb1BS4s6P9a7QH), telas "Arquivo aberto numa aba de leitura" e "Painel aberto ao lado de
um terminal".

## Regra que vale para tudo

O app só lê. Nunca cria, altera, apaga, move ou executa arquivo do projeto, e nunca lê fora da pasta do projeto aberto
(caminho resolvido de verdade, atalhos e links que apontam para fora contam como fora).

## 1. Botão e painel

- Botão só com ícone de painel à direita (um retângulo com uma divisão vertical perto da borda direita, que indica que
  algo entra na tela; pedido do usuário) na barra das abas, à direita, antes do "⋯". Nome "Arquivos" no `aria-label` e
  na dica; `aria-pressed` mostra se o painel está aberto. Abre e fecha o painel; o app lembra se ficou aberto.
- Painel à direita da área dos terminais, largura fixa (cerca de 296 px), com título "Arquivos" e X para fechar.
- Campo "Filtrar arquivos…": filtra pelo nome em toda a árvore (não só nas pastas abertas). A busca acha pastas também
  (as pastas primeiro); clicar ou dar Enter numa pasta achada limpa a busca e a mostra aberta na árvore. Sem resultado, o
  texto é "Nada com “x” no nome.".
- Botão direito (ou Shift+F10 e a tecla de menu) numa linha da árvore, pasta ou arquivo: "Abrir no Explorador de Arquivos".
  Numa pasta, abre a pasta; num arquivo, abre a pasta dele com o arquivo selecionado.
- Árvore da pasta do projeto: pastas primeiro, depois arquivos, em ordem alfabética sem diferenciar maiúsculas e acentos.
  Pastas abrem e fecham (setas e Enter pelo teclado também). Carrega uma pasta só quando ela é aberta.
- Escondidas por padrão: `.git`, `node_modules`, `dist`, `build`, `bin`, `obj`, `__history`, `__recovery`, `.vs`. Uma linha
  discreta no fim da árvore diz quais estão escondidas.
- Marcas do git ao lado do nome: "M" (alterado) e "A" (novo, ainda não commitado), com legenda no pé: "M alterado · A novo",
  "desde o último commit". Vêm do git do projeto; pasta sem git ou computador sem git fica sem marcas e sem aviso de erro.
  Atualizam sozinhas quando um arquivo muda.

## 2. Aba de leitura

- Clicar num arquivo da árvore abre uma aba ao lado dos terminais, com ícone de arquivo e o nome; o X fecha. Clicar de novo
  no mesmo arquivo vai para a aba que já existe. A aba não é salva entre aberturas do app e não vira terminal no histórico.
- Topo da aba: caminho dentro do projeto (por exemplo `src › Vendas › uPedido.pas`).
- Corpo: o texto com número de linha, só para ler (dá para selecionar e copiar pelo menu do sistema; nada edita).
- Rodapé do app, à direita, enquanto a aba está à vista: linguagem, formato do texto, "só leitura" e o total de linhas
  (por exemplo "Pascal · Windows-1252 · só leitura · 214 linhas").
- **Qualquer arquivo de texto abre**, com qualquer extensão ou sem extensão; só o binário mostra a mensagem de "não é
  texto". O que não tem linguagem conhecida aparece como texto simples, com número de linha, nunca recusado.
- **Cores por linguagem**, feitas pelo próprio app (sem biblioteca nova): palavras-chave, textos, comentários, números e
  tipos. Cada linguagem é uma linha de uma tabela (palavras, marcas de comentário, aspas, números, maiúsculas ou não);
  acrescentar uma é acrescentar uma linha. A linguagem vem do nome do arquivo, da extensão ou, sem extensão conhecida, do
  programa da primeira linha `#!` (`#!/bin/bash`, `#!/usr/bin/env python3`). Linguagens:
  - Pascal/Delphi (`.pas`, `.dpr`, `.dpk`, `.inc`, `.lpr`, `.pp`) e formulários Delphi em texto (`.dfm`, `.fmx`, `.lfm`);
    projetos Delphi (`.dproj`, `.groupproj`) como XML.
  - SQL (`.sql`, `.pks`, `.pkb`, `.prc`, `.fnc`, `.trg`, `.ddl`), Java, TypeScript (`.ts`, `.tsx`, `.mts`, `.cts`),
    JavaScript (`.js`, `.jsx`, `.mjs`, `.cjs`), Python (`.py`, `.pyw`, `.pyi`), C# (`.cs`, `.csx`), Go.
  - C (`.c`, `.h`), C++ (`.cpp`, `.cc`, `.cxx`, `.hpp`, `.hh`, `.hxx`, `.ino`), Kotlin (`.kt`, `.kts`), Rust (`.rs`), PHP,
    Ruby (`.rb`, `Gemfile`, `Rakefile`), Dart, Swift.
  - JSON, XML (também `.xaml`, `.csproj`, `.config`, `.resx`, `.svg`…), HTML (também `.vue`, `.svelte`, `.razor`,
    `.cshtml`), CSS (`.css`, `.scss`, `.less`), Markdown, YAML.
  - PowerShell (`.ps1`, `.psm1`, `.psd1`), lote do Windows (`.bat`, `.cmd`), shell (`.sh`, `.bash`, `.zsh`, `.bashrc`).
  - Configuração: `.ini`, `.cfg`, `.conf`, `.properties`, `.toml`, `.editorconfig`, `.env` e `.env.*` (chave = valor).
  - `Dockerfile` (e `Dockerfile.*`) e `Makefile`.
  As cores seguem o tema e passam AA nos 12 temas.
- **Formato do texto:** UTF-8 (com ou sem BOM) ou Windows-1252, reconhecido sozinho, para os acentos saírem certos.
- **Arquivo grande:** mostra só o começo, com aviso dizendo até onde foi.
- **Binário** (imagem, executável, compactado…): "Este arquivo não é texto e não dá para mostrar aqui." e o botão "Mostrar
  na pasta", que abre o Explorador com o arquivo selecionado. O app nunca abre nem executa o arquivo.
- **Arquivo que muda** enquanto a aba está aberta (por exemplo, uma IA editou): a aba se atualiza sozinha, mantendo a
  posição de leitura o mais perto possível. Arquivo apagado: a aba diz que ele não existe mais.

## 3. Mudanças marcadas, como no Tortoise

- Vale para arquivo com "M" ou "A". Compara com o último commit.
- As marcas estão sempre à vista (não há botão para desligá-las). No topo da aba, o número de trechos ("2 trechos desde o
  último commit") e os botões "Mudança anterior (Ctrl+↑)" e "Próxima mudança (Ctrl+↓)"; `Ctrl+↑`/`Ctrl+↓` (configuráveis
  em Configurações › Atalhos) e `F7`/`Shift+F7` fazem o mesmo. Depois da última e antes da primeira, não dá a volta: avisa
  "Última mudança." ou "Primeira mudança."
- **Linha nova:** fundo verde discreto e "+" na margem.
- **Linha alterada:** fundo amarelo discreto e "~" na margem; logo acima, a versão antiga da linha, com fundo vermelho
  discreto, "−" na margem e sem número.
- **Linha apagada:** fundo vermelho discreto, "−" na margem, sem número, no lugar onde estava.
- Arquivo novo ("A"): todas as linhas marcadas como novas.
- A barra à direita do texto é a barra de rolagem dele e o mapa das mudanças ao mesmo tempo (como a do VS Code): o polegar
  mostra a parte à vista e as marcas (+ ~ −) ficam no lugar dos trechos no arquivo inteiro, por cima do polegar. Arrastar,
  clicar no trilho e a roda rolam o texto. Não há outra barra vertical. As marcas têm 3:1 sobre o polegar parado, com o
  mouse em cima e arrastando (enchimento de 30% ou menos); arrastando, o contorno fica mais grosso e na cor do texto. Segurar
  a tecla na ponta avisa uma vez; apertar de novo (ou clicar) avisa de novo.
- **Exceção aos 32px de alvo:** a régua tem 14px de largura. Ela é um controle do mouse a mais (`aria-hidden`), e tudo o que
  ela faz se faz também pela roda, pelo teclado (PageUp/PageDown, setas, Ctrl+Home/End) e pelas mudanças (Ctrl+↑/↓, F7,
  os botões ↑ ↓ de 32px). É a exceção "equivalente" do WCAG 2.5.8 (há outro controle, do tamanho mínimo, que faz o mesmo).
- **Nenhuma rolagem fora do lugar:** só a árvore, o texto e a lista de pastas rolam; a janela e `#principal` nunca. Toda
  regra de `app.css` que rola (overflow auto ou scroll) diz também `position`, senão os textos só para o leitor de tela
  (`position: absolute`) dão rolagem à janela (test/css-tokens.test.ts).
- O estado nunca é só a cor: a margem sempre traz "+", "~" ou "−", e o leitor de tela diz "linha nova", "linha alterada",
  "linha apagada".

## Pronto quando

1. A árvore, o filtro, as marcas, a aba de leitura, as cores, os formatos, o arquivo grande, o binário, a atualização
   sozinha e as mudanças marcadas funcionam como acima.
2. Nada fora da pasta do projeto é lido, e nada é gravado, movido ou executado; um teste prova os dois.
3. Valem as regras do app: cor por `var(--…)`, texto de 12px ou mais, alvos de 32px ou mais, foco visível, AA nos 12 temas,
   estado nunca só pela cor, `textContent`, textos em PT-BR, `prefers-reduced-motion`, sem dependência nova, IPC
   `{ok, dados|erro}` validado no main com conferência da janela.
4. `npm test`, `npm run typecheck`, `npm run build` e `npm run test:tela` passam.
