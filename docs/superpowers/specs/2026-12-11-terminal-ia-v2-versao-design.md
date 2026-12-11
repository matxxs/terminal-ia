# Versão para distribuir: tema Clássico, ícone e instalador

Data: 2026-12-11. Pedido do usuário: "faça um tema no novo Terminal IA que tem as cores do terminal atual e não esqueça de
ajustar o ícone da aplicação, seja ele para instalação ou na abertura do aplicativo". Decisões dele: o novo substitui o
Terminal IA atual ("vamos excluir o projeto terminal e substituir pelo v2, aí vamos melhorar e adaptar o instalador"), e o
tema padrão é o Clássico. Objetivo: o usuário gera uma versão e distribui.

## Segurança (vale para tudo e não se negocia)

- Nunca rodar neste computador o instalador nem o desinstalador gerados: o instalador substituiria o Terminal IA de verdade
  que o usuário usa. Nunca abrir o `.exe` portátil nem o de `win-unpacked` com a pasta de dados real. Um teste rápido do
  `win-unpacked` só vale com a mesma pasta de dados isolada que o `test:tela` usa; se essa troca de pasta não funcionar no
  app empacotado, não abra e diga isso no relatório.
- Nada em `%APPDATA%\terminal-ia` (dados do app atual: o Electron nomeia a pasta pelo `name` do `package.json` empacotado
  do 0.1.9, "terminal-ia", que não tem productName), `%APPDATA%\terminal-ia-v2` (dados reais do usuário no novo),
  `~/.claude`, `~/.codex`, `~/.gemini`. O app novo nunca abre o banco do atual. Nunca rodar o instalador nem o
  desinstalador com `--delete-app-data`.
- Nada de publicar: sem `--publish`, sem configuração de envio, sem atualização automática nesta versão.

## 1. Tema "Clássico"

- Entrada nova em `src/shared/temas.ts`: id `classico`, nome "Clássico", escuro, autor "Cores do Terminal IA 0.1". Cores do
  app atual (fonte: `C:\GitHub\terminal_ia\src\renderer\styles.css:1-18` e `src\renderer\js\terminais.js:80-87`, só para
  ler os valores):
  - fundo `#0e1015`, painel `#151821`, principal `#1c202b`, borda `#262b38`, texto `#dfe3ec`, suave `#8b93a7`;
  - acento `#6ea8fe`, acentoTexto `#6ea8fe`, sobreAcento `#08121f` (texto do botão principal no atual);
  - verde `#4ade80`, amarelo `#fbbf24`, vermelho `#f87171`;
  - terminal: azul `#6ea8fe`, magenta `#c084fc` (tabela de azul e magenta por tema).
  - bordaCampo: no atual é `#343b4d`, que não chega ao contraste de 3:1 que o validador do app exige. Use o valor mais perto
    dele, no mesmo tom, que passe. Vale o mesmo para qualquer outra cor que o validador recusar: menor mudança que passa, e
    a lista de cores mudadas (antes e depois) vai no relatório.
- O Clássico é o tema padrão: é o tema de quem abre o app pela primeira vez, `tokens.css` passa a repetir as cores dele (o
  teste que hoje compara com o Grafite passa a comparar com o padrão) e a cor de fundo da janela antes de carregar é a dele.
  Quem já escolheu um tema continua com o seu.
- Vem instalado, como os outros temas que já vêm instalados; aparece primeiro na lista.
- Os testes da lista de temas passam a esperar 13, na ordem nova.

## 2. Ícone

- O mesmo desenho do ícone do Terminal IA atual: o sinal ">_" em `#6ea8fe` sobre um quadrado escuro de cantos arredondados
  com borda discreta. Referência visual: `C:\GitHub\terminal_ia\build\icon.png` (olhe a imagem; não copie código do app
  atual).
- Gerado pelo próprio `scripts/gerar-icone.mjs` do novo, sem dependência nova: `build/icon.ico` com 16, 24, 32, 48, 64, 128 e
  256 px, `build/icon.png` em 512 px e o `assets/tray.png` da bandeja. Legível em 16 px (traço mais grosso
  nos tamanhos pequenos, não só reduzido).
- Usado na janela e na barra de tarefas, na bandeja, no `.exe`, no instalador, no desinstalador, nos atalhos e no portátil.
  Na janela, sempre o `.ico` de vários tamanhos (para o de 16 px feito à mão valer na barra de título): no app empacotado,
  sem `icon` na BrowserWindow, o Electron usa o do exe; no `npm start`, o `icon` é o `build/icon.ico`. `npm run icone`
  refaz todos.

## 3. Instalador e versão portátil

- `electron-builder` entra como dependência de desenvolvimento (ferramenta de montar o instalador, não vai para dentro do
  app); é a única exceção à regra "sem dependência nova", autorizada pelo usuário ao pedir o instalador. Use a mesma versão
  principal do app atual (`^25.1.8`) se ela aceitar o Electron 43.3.0; se não, a mais nova que aceitar.
- Mesma identidade do Terminal IA atual, para tomar o lugar dele:
  - appId `com.altis.terminalia`, productName "Terminal IA", nome do atalho "Terminal IA";
  - instalador NSIS x64 com escolha de pasta, por usuário (oneClick false, perMachine false,
    allowToChangeInstallationDirectory true), atalho na área de trabalho e no menu Iniciar;
  - portátil x64;
  - nomes dos arquivos: `TerminalIA-${version}-${arch}.${ext}` e `TerminalIA-${version}-portable.exe`.
- Ao instalar num computador com o Terminal IA atual, o instalador reconhece o app (mesmo appId) e o substitui. A pasta de
  dados do atual (`%APPDATA%\terminal-ia`) fica intocada.
- Dados do novo: continuam em `%APPDATA%\terminal-ia-v2` (a linha que fixa essa pasta em `src/main/main.ts` fica), também no
  app empacotado.
- No app empacotado, o AppUserModelID é o appId (`com.altis.terminalia`), para a barra de tarefas e os atalhos baterem. No
  `npm start` fica como está.
- Nome fora da página (título da janela, dica e menu da bandeja, notificação, caixa de erro ao iniciar): no app empacotado,
  "Terminal IA", o que o Windows mostra; no `npm start`, "Terminal IA v2", para distinguir o de desenvolvimento do
  instalado. Uma só troca por `app.isPackaged` decide o AppUserModelID, o nome e o ícone da janela
  (`src/main/identidade.ts`). Os temas Grafite e Claro têm autor "Feito para o Terminal IA" (o padrão é o Clássico).
- `@lydell/node-pty` fica fora do asar, com os binários nativos; o app empacotado leva `dist/` (sem os `.map`), `assets/`, o
  `package.json` e as dependências de produção. `npm run dist` esvazia `dist/` antes de montar, para nada de um build
  antigo entrar no instalador.
- Saída numa pasta própria, ignorada pelo git, diferente de `dist/` (que já é a saída do build do app). Use o Electron que já
  está em `node_modules/electron/dist` para não baixar outro.
- Scripts: `npm run dist` (instalador e portátil), `npm run dist:portable` (só o portátil), `npm run icone`.
- A versão do `package.json` (0.2.0) fica como está.

## Pronto quando

1. O Clássico é o padrão de quem abre pela primeira vez, passa no validador de contraste e tem as cores acima (com as
   mudanças mínimas listadas); os testes de temas foram atualizados.
2. O ícone ">_" aparece na janela, na barra de tarefas e na bandeja no `npm start`, e o build empacotado o leva no `.exe`, no
   instalador, no desinstalador e nos atalhos (conferido pelo log do electron-builder e pelos arquivos gerados, sem rodar o
   instalador).
3. `npm run dist` gera o instalador e o portátil; o relatório lista os arquivos gerados com tamanho e mostra que o node-pty
   saiu fora do asar e que appId e productName estão certos.
4. O roteiro de conferência ganha uma seção para a pessoa: instalar num computador de teste que tenha o Terminal IA atual,
   ver que ele foi substituído, que o ícone e o tema Clássico aparecem, e que o terminal abre e roda comandos.
5. Valem as regras do app; `npm test`, `npm run typecheck`, `npm run build` e `npm run test:tela` passam.
