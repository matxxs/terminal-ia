# Terminal IA

App para Windows que reúne, numa janela só, os terminais dos seus projetos com Claude Code, Codex ou PowerShell, em
abas, e um Chat com as mesmas IAs. Electron e TypeScript.

## Instalar

1. Baixe `TerminalIA-<versão>-x64.exe` na [última release](https://github.com/matxxs/terminal-ia/releases/latest) e dê
   dois cliques.
2. O Windows pode mostrar uma tela azul: "O Windows protegeu o computador". Isso é normal e não significa vírus: o
   programa não tem certificado de assinatura digital (que é pago). Clique em **Mais informações** e depois em
   **Executar assim mesmo**.
3. Siga o assistente. Dá para escolher a pasta de instalação. Não precisa de senha de administrador: a instalação é só
   para o seu usuário.
4. Pronto. O atalho "Terminal IA" fica na área de trabalho e no menu Iniciar.

Quem já tem o Terminal IA 0.1 instalado não precisa fazer nada: ele se atualiza sozinho para esta versão, no mesmo
lugar. Na primeira abertura, as pastas de projeto do 0.1 aparecem na barra lateral.

**Prefere não instalar?** Use `TerminalIA-<versão>-portable.exe`: é o mesmo programa, abre com dois cliques, não instala
nada e não cria atalhos. O portátil não se atualiza sozinho; baixe a versão nova nas releases.

**Requisitos:** Windows 10 ou 11, 64 bits. Para as IAs funcionarem, o Claude Code e/ou o Codex precisam já estar
instalados e funcionando no terminal (`claude`, `codex`). O Terminal IA não instala essas ferramentas, só as executa.

**Se o antivírus reclamar:** alguns antivírus corporativos colocam instaladores sem assinatura em quarentena. Peça a
liberação do arquivo a quem cuida de TI, ou use o portátil.

**Desinstalar:** em "Configurações do Windows" > "Aplicativos". O desinstalador pergunta o que fazer: Reparar (baixa a
versão mais recente e instala de novo, sem mexer nos dados), Desinstalar e manter os dados, ou Desinstalar e apagar
tudo (também as pastas de dados `%APPDATA%\terminal-ia-v2` e `%APPDATA%\terminal-ia`, a do 0.1).

## Atualização automática

O app instalado procura versão nova ao abrir e a cada 4 horas, baixa sozinho e avisa "Atualização pronta". Ele só
reinicia quando você escolhe "Reiniciar agora" (no aviso ou em Configurações > Sobre); se houver terminais rodando,
pergunta antes. "Procurar atualização", em Configurações > Sobre, procura na hora.

As atualizações vêm das releases públicas de [`matxxs/terminal-ia`](https://github.com/matxxs/terminal-ia): quem usa o
app não precisa de credencial. Não há atualização automática no portátil nem no `npm start`.

## Onde ficam os dados

Em `%APPDATA%\terminal-ia-v2`: o banco SQLite (pastas, terminais, histórico, conversas do Chat) e os registros em
`logs\` (o da atualização é `logs\atualizacao.log`). O Terminal IA 0.1 guardava os dados em `%APPDATA%\terminal-ia`; essa
pasta não é alterada. Nada é enviado para fora do computador, a não ser o que você manda às IAs.

## Desenvolvimento

```powershell
npm install
npm start          # compila e abre o app ("Terminal IA v2", sem atualização automática)
npm test           # testes (node --test)
npm run typecheck
npm run test:tela  # testes das telas no Electron
npm run dist       # instalador e portátil em pacote\ (não publica nada)
```

## Gerar e publicar uma versão

1. `npm version patch` (ou `npm version minor`): muda a versão no `package.json` e cria o commit e a tag `v<versão>`.
2. Escreva as notas da versão, em português, em `notas-da-versao\<versão>.md` (são o texto da release no GitHub) e faça
   o commit delas.
3. `npm run dist`: gera em `pacote\` o instalador, o portátil, o `.blockmap` e o `latest.yml`.
4. `git push --follow-tags`: envia o `main` e a tag para o GitHub.
5. **Ensaio da atualização (obrigatório):** faça a seção 24 de `docs\superpowers\etapa-a-checklist.md`, num computador
   de teste ou no seu, com o Terminal IA 0.1.9 instalado: feche o 0.1.9 e rode
   `pacote\TerminalIA-<versão>-x64.exe --updated /S --force-run`, os mesmos argumentos que o atualizador do 0.1.9 passa.
   Confira que o app novo abre da mesma pasta (o `InstallLocation` do registro), que "Aplicativos" mostra um só
   "Terminal IA <versão>", que `%APPDATA%\terminal-ia` não mudou, que as pastas vieram com o aviso "Trouxemos N
   pastas…" uma vez e que "Configurações" > "Sobre" mostra a versão. Publicar manda a versão para todos em até 4 horas.
6. `npm run publicar`: publica a release com os 4 arquivos. Ele começa perguntando se o ensaio foi feito e, antes de
   usar a rede, pede para digitar a versão; outra coisa, ou nada, recusa.

O `npm run publicar` precisa de uma credencial do GitHub com permissão de criar releases no repositório, na variável
`GH_TOKEN` (ou `GITHUB_TOKEN`); ela nunca é mostrada. Antes de enviar qualquer coisa, ele confere e recusa se: falta um
dos 4 arquivos, o `latest.yml` é de outra versão ou não bate com o instalador (nome, sha512 e tamanho), o pacote é mais
antigo que o último commit de código ("O pacote é mais antigo que o código. Rode npm run dist de novo."), há mudança
não commitada (em arquivo do git, ou arquivo novo no que entra no pacote: `src`, `assets`, `build`, `scripts`,
`notas-da-versao`, `package.json`, `package-lock.json`, `tsconfig.json`; arquivos seus fora disso não atrapalham), o
commit ainda não está no `main` do GitHub ("Envie o main para o GitHub antes de publicar."), algo além das notas mudou
depois da tag da versão, ou a versão digitada não é a do `package.json`. No GitHub, antes do rascunho, recusa se a
versão já tem release publicada, se não é mais nova que a publicada como a mais recente, ou se a tag de lá está em
outro commit. Depois cria a release em rascunho, envia os arquivos (o que ficou pela metade é apagado e enviado de
novo), confere tamanho e sha256 de cada um no GitHub, confere de novo que a versão é a mais nova, publica como a mais
recente e confere que é ela que aparece como a última. Se a rede cair no meio, a mensagem diz em que estado a release
ficou: em rascunho, invisível para os apps; rodar `npm run publicar` de novo continua de onde parou.

`npm run publicar -- -Simular` faz só as conferências locais e mostra o plano, sem rede, sem credencial e sem pedir a
versão.
