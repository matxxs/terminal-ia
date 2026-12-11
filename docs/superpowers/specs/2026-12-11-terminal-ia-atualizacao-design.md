# Terminal IA — atualização automática, publicação e pastas do 0.1.9

Data: 2026-12-11. Ramo: `atualizacao`, saído do `main` 0774a8d. O `main` do repositório terminal-ia agora é o v2.

## Por quê

O v2 substitui o Terminal IA 0.1.9 instalado na equipe. O pedido do usuário foi **reaproveitar como o 0.1 publica uma versão e como ele se atualiza**. O 0.1 já faz isto:
- o app instalado procura a última release no GitHub `matxxs/terminal-ia`;
- baixa a versão sozinho;
- oferece "Reiniciar agora".

Publicada a 0.2.0 pelo mesmo caminho, todo 0.1.9 instalado se atualiza para o v2.

O usuário também pediu que, na primeira abertura, o v2 traga as pastas de projeto do 0.1.9.

## Referências do 0.1 (reaproveitar, adaptando para TypeScript e para as regras do v2)

Cópias tiradas do histórico do git (commit 2877e35) e guardadas em `C:\Users\Altis\AppData\Local\Temp\claude\s\845361886079\scratchpad\app-0.1\`:

| Arquivo | Linhas | O que tem |
|---|---|---|
| `src/main/updater.js` | | atualizador |
| `src/renderer/js/app.js` | 173-225 | aviso de progresso, aviso "Atualização pronta" e "Reiniciar agora" |
| `src/preload.js` | 76-82 | ponte do atualizador |
| `src/main/ipc.js` | 174-175 | canais do atualizador |
| `build/installer.nsh` | | página do desinstalador |
| `package.json` | | blocos `build` e `publish`; usava `electron-updater` ^6.8.9 |
| `README.md` | 294-303 | passos de versão |
| `src/main/db.js` | | tabela `projects` |

Script de publicação usado de fato (fora do git): `C:\GitHub\terminal_ia\dist-0.1\publish-0.1.8.ps1`. Compare com `publish-0.1.5.ps1` e `publish-0.1.7.ps1`.

Guia de instalação para colegas: `C:\GitHub\terminal_ia\dist-0.1\compartilhar\LEIA-ME.txt`.

Não abra nem altere nada em `C:\GitHub\terminal_ia`. Só leia esses arquivos.

## 1. Identidade do pacote

- `package.json` `name` passa a ser `terminal-ia`. Hoje é `terminal-ia-v2`.
  - Pasta de programa (corrigido na rodada de correção 1; a meta anterior, "instalação nova e atualização na mesma
    `Programs\terminal-ia`", partia de premissa errada):
    - Com `oneClick: false`, o electron-builder usa o `productName` em `APP_FILENAME`: toda instalação nova, como já era
      em toda instalação padrão do 0.1, vai para `%LOCALAPPDATA%\Programs\Terminal IA`.
    - A atualização mantém o `InstallLocation` do registro (mesmo `APP_GUID` do 0.1): fica na pasta em que o 0.1.9 estava.
    - Não force `terminal-ia` com `preInit`: o `instFilesPre` acrescenta `\Terminal IA` ao caminho escolhido, e o resultado
      ficaria aninhado.
  - Confira o efeito no script do NSIS gerado pelo `npm run dist` (o electron-builder 25.1.8 não grava
    `builder-effective-config.yaml`; o `builder-debug.yml` e as definições do makensis servem).
- A pasta de dados continua `%APPDATA%\terminal-ia-v2`, definida explicitamente no `main.ts`. Ela não pode depender do `name`.
- Versão: continua `0.2.0`, que é maior que 0.1.9.
- O nome visível continua como já está: "Terminal IA" no app instalado e "Terminal IA v2" no `npm start`.

## 2. Atualização automática (mesmo comportamento do 0.1)

Dependência nova: `electron-updater` 6.x, compatível com o Electron 43.3.0. O usuário pediu explicitamente.

**Só no app instalado.** Ficam de fora:
- o `npm start`, porque `app.isPackaged` é falso;
- o portátil, detectado por `process.env.PORTABLE_EXECUTABLE_DIR`.

Nesses dois casos o atualizador não liga.

**Procura e download:**
- Procura ao abrir e depois a cada 4 horas. O timer usa `unref`.
- `autoDownload = true` e `autoInstallOnAppQuit = false`, como no 0.1.

**Na tela:**
- Enquanto baixa, aparece um aviso discreto: "Baixando atualização 42%".
- Quando termina, aparece o aviso "Atualização pronta". Ele diz a versão nova e tem dois botões:
  - "Mais tarde": fecha o aviso. A atualização fica disponível em Configurações.
  - "Reiniciar agora": se houver terminal com programa rodando, usa a mesma confirmação de quando se fecha o app. Confirmado, chama `quitAndInstall(true, true)`, que instala em silêncio e reabre o app.
- Erros:
  - Numa procura automática, o erro não aparece na tela. Fica no log, porque estar sem internet é normal.
  - Quando a procura foi pedida pelo botão, a tela mostra "Não foi possível procurar atualização. Confira a internet e tente de novo."

**Canais IPC:**
- Seguem o padrão `{ok, dados|erro}`, com a checagem de remetente exata do projeto (→ 'Janela inválida.').
- Ações: procurar e instalar agora.
- Eventos para a tela: baixando, progresso, pronta, atualizado, erro.

**Testes.** O `autoUpdater` é injetado e falso. Nenhum teste usa rede de verdade.

## 3. Versão em Configurações

Configurações ganha uma seção "Sobre", no menu interno já existente. Ela mostra:
- "Versão 0.2.0", vinda de `app.getVersion()`;
- o botão "Procurar atualização";
- uma linha de situação, uma destas:
  - "Procurando…"
  - "Você está na versão mais recente."
  - "Baixando 42%"
  - "Atualização pronta: versão X", com o botão "Reiniciar agora"
  - o erro.

No `npm start` e no portátil, o botão fica desligado e a linha diz:
- npm start: "A atualização automática só funciona no app instalado."
- portátil: "No portátil, baixe a versão nova nas releases do GitHub."

## 4. Publicar uma versão (mesmo caminho do 0.1)

**Configuração do build:**
- Em `package.json`, o `publish` passa a ser `{provider: github, owner: matxxs, repo: terminal-ia, releaseType: release}`. Sem isso, o `app-update.yml` não é gerado.
- `dist` e `dist:portable` passam `--publish never` explicitamente. Nenhum build publica nada.

**`scripts/publicar.ps1`:** porta generalizada de `publish-0.1.8.ps1`.
- Lê a versão do `package.json`.
- As notas da versão vêm de `notas-da-versao/<versão>.md`, em PT-BR e obrigatórias. Crie `notas-da-versao/0.2.0.md` contando a troca para o v2.
- Antes de qualquer envio, recusa:
  - se falta o instalador, o portátil, o `.blockmap` ou o `latest.yml` em `pacote/`;
  - se o `latest.yml` é de outra versão (o 0.1.8 subiu um `latest.yml` da 0.1.9);
  - se o sha512 do `latest.yml` não bate com o instalador;
  - se a árvore do git está suja;
  - se o HEAD não está em `origin/main`. Nesse caso a mensagem é "Envie o main para o GitHub antes de publicar.";
  - se a tag `v<versão>` já tem release publicada.
- Depois disso, segue o fluxo do 0.1:
  1. cria a release como rascunho no HEAD;
  2. sobe os 4 arquivos;
  3. confere tamanho e sha256 de cada um;
  4. publica com `make_latest`;
  5. confere `/releases/latest`.
- O token vem só de `GH_TOKEN` ou `GITHUB_TOKEN`. Nunca é impresso nem gravado.
- `-Simular` faz todas as checagens locais e imprime o plano, sem rede.
- Script npm: `publicar`.

**README:** a seção "Gerar e publicar uma versão" traz o passo a passo:
1. `npm version patch|minor`;
2. escrever as notas;
3. `npm run dist`;
4. `git push --follow-tags`;
5. `npm run publicar`.

O README também ganha a seção "Instalar", adaptada do `LEIA-ME.txt` do `compartilhar` (inclui o aviso do SmartScreen).

## 5. Página do desinstalador (mesma do 0.1)

`build/installer.nsh` é uma porta do 0.1, com as mesmas opções:
- **Reparar:** baixa a última release do mesmo repositório e reinstala.
- **Manter dados.**
- **Apagar tudo:** apaga `%APPDATA%\terminal-ia-v2` e também `%APPDATA%\terminal-ia`, a pasta do 0.1.
  - Os caminhos são explícitos, sem depender de `${APP_FILENAME}`.
  - O texto da página diz as duas pastas.

A atualização silenciosa nunca apaga nada. Ela usa `--updated` e `/KEEP_APP_DATA`, como no 0.1.

`build.nsis.deleteAppDataOnUninstall` nunca é ligado: o `APP_PACKAGE_NAME` agora é `terminal-ia`, e a remoção do próprio
electron-builder apagaria a pasta do 0.1 (`$APPDATA\terminal-ia`), e não a `terminal-ia-v2`. Um teste garante.

O `npm run dist` precisa compilar o NSIS sem erro. A página é conferida por teste estático do `.nsh`.

## 6. Pastas do 0.1.9 na primeira abertura

No início do processo principal, antes de a tela listar as pastas, roda uma importação.

**Quando roda:**
- Só se a chave de config `importacao_0_1` não existe.
- O banco do 0.1 é `%APPDATA%\terminal-ia\terminal-ia.db`. O caminho vem injetado, para os testes.

**Como lê o banco do 0.1:**
- Abre somente leitura (`node:sqlite`, `readOnly`) e nunca escreve nele.
- Consulta `projects` com `archived = 0`, ordenado por `sort_order` e depois por `name`.

**O que entra no v2:**
- Só a pasta que passa em `verificarPastaProjeto`: caminho absoluto, fora da rede e que existe. A que não passa é contada como ignorada.
- O nome é o do 0.1, que pode ter sido editado lá.
- A ordem do 0.1 se mantém no v2, que ordena por `ultimo_uso` decrescente. A primeira do 0.1 recebe o `ultimo_uso` mais recente.
- Uma pasta que já existe no v2 não é alterada.

**Marca de importação feita** (`importacao_0_1` = `{quando, importadas, ignoradas}`):
- É gravada também quando o banco do 0.1 não existe.
- Não é gravada se o banco existe mas não abre (por exemplo, travado). Nesse caso tenta de novo na próxima abertura.

**Aviso na tela:** se importou pelo menos uma pasta, aparece uma vez "Trouxemos N pastas do Terminal IA 0.1."

**Testes:** banco do 0.1 de mentira, criado em pasta temporária com o esquema de `db.js`. Nunca se usa o `%APPDATA%` real.

## Fora do escopo

- Anotações, perfis, sessões, cor e "arquivada" do 0.1.
- Mudar o nome visível no `npm start`.
- Atualização do portátil.
- Assinatura de código.

## Segurança (vale para quem implementa e para os testes)

**Nunca:**
- chamar a API do GitHub nem rodar `publicar.ps1` sem `-Simular`;
- definir ou ler `GH_TOKEN` ou `GITHUB_TOKEN`;
- dar push;
- rodar o instalador, o desinstalador, o portátil ou o `win-unpacked` gerados;
- abrir o app de verdade;
- tocar em `%APPDATA%\terminal-ia`, `%APPDATA%\terminal-ia-v2` ou `%APPDATA%\Terminal IA`;
- alterar `C:\GitHub\terminal_ia`.

**Rede:** só o `npm install electron-updater`.

**Atualizador nos testes:** sempre falso.

## Pronto quando

- `npm test`, `typecheck`, `build` e o `test:tela` completo passam.
- O `npm run dist` gera instalador, portátil, `.blockmap`, `latest.yml` e `app-update.yml`. O `app-update.yml` aponta para github matxxs/terminal-ia.
- O NSIS compila com a página do desinstalador.
- O `publicar.ps1 -Simular` passa com o pacote gerado e recusa cada caso inválido em teste.
- O checklist ganha uma seção nova para conferência manual.
- As fotos da seção Sobre e do aviso "Atualização pronta" ficam em `scratchpad\atualizacao\shots`.
