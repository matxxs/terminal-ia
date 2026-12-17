---
slug: node-e-edicao-trecho-ausente
vezes: 8
ultima: 2026-12-15
---
## O que aconteceu
Edições de arquivo feitas por `node -e` com asserção do trecho a trocar falharam cinco vezes no diário de 2026-12-10 (17:35, 18:44, 18:55, 18:57 e 22:18), com exit 1: `nao achou: timeout`, `marcas`, `nao achei (ou repetido)`, `a` e `NAO ACHOU OU REPETIDO` (22:18, três arquivos de `terminal_ia_v2_subagentes`). Em 2026-12-11 10:08, um `node -` com heredoc em `terminal_ia_v2_versao` deu `NAO ACHOU (0)` em `test/temas-estado.test.ts`: o trecho não existia no arquivo. Em cada caso a asserção deu throw antes da troca, então o arquivo não foi alterado por aquele script.
Em 2026-12-11 12:56, um script `.mjs` com heredoc em `terminal_ia_v2_edicao` (em `scratchpad/edicao/falso.mjs`) estourou no próprio `throw` da troca (`achei <n>`, com n diferente de 1), no mesmo ponto de falha: o trecho não era único ou não existia. O diário não mostra o valor de n.
Em 2026-12-15 14:22, um script em Bash deu `NAO ACHOU OU REPETIDO (0)` em `mapa/visualizador.html` (trecho `function montarCidade(...)`). Causa informada pelo usuário: o arquivo usa CRLF e o trecho procurado tinha LF.

## Causa
Na maioria dos casos o diário não registra por que o texto não bateu. Em 2026-12-15 a causa foi fim de linha: arquivo CRLF, trecho com LF (trecho de várias linhas nunca casa).

## O que fazer da próxima vez
- Antes de trocar texto, leia o trecho com Read e faça a troca com Edit; o Edit exige Read prévio.
- Se a asserção falhar, não reexecute o mesmo script: confira a presença do trecho com `grep -c PADRAO arquivo; echo "exit=$?"`.
- Se o trecho tem várias linhas, suspeite de CRLF: confira com `grep -c $'\r' arquivo` e use Edit, ou normalize o trecho (`\r\n`) no script.
- Para script multilinha, grave-o com Write fora de `/tmp` e rode em comando separado (ver bash-spike-heredoc-exit-1).
