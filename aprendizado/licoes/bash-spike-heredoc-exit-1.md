---
slug: bash-spike-heredoc-exit-1
vezes: 5
ultima: 2026-12-10
---
## O que aconteceu
Em 2026-12-10, quatro comandos Bash com `Exit code 1` misturavam `cd`, variáveis, `node` e heredoc `cat > arquivo <<'EOF'` numa mesma chamada: 09:07 e 09:08 (`scratchpad/spike-hooks`), 10:10 (heredoc longo para `scratchpad/plano/t11.md`) e 10:13 (`scratchpad/rv`, heredoc de `fake.js` seguido de `node scripts/build.mjs`).
Em 10:45, outro comando Bash multilinha (`cd` + `grep ... | head -20` + novo `cd` para `scratchpad/re`) também saiu com `Exit code 1`, mas a saída do grep apareceu; causa não registrada.
No 09:07, `ls -la watch.jsonl` mostrou o arquivo presente, então o `cd` inicial funcionou.
Em 10:55, um Bash com `ls -la` de `scratchpad/pdf` e de duas pastas do repositório, encadeados com `;` e `| head`, saiu com `Exit code 1`; a primeira listagem apareceu e a segunda não, então a saída parcial enganava. Causa não registrada.

## Causa
Nos casos de 09:07 e 09:08, causa não registrada: no diário os comandos aparecem sem quebras de linha.
No caso de 10:10, o erro registrado diz que o comando é longo demais para ser passado ao shell no Windows.
No caso de 10:13, causa não registrada para o heredoc; o stack aponta `node:_http_server` com `ERR_HTTP_HEADERS_SENT`, ou seja, o script de servidor escreveu headers duas vezes.

## O que fazer da próxima vez
Ao rodar script multilinha ou comando longo pelo Bash, grave o arquivo com Write fora de `/tmp` e execute `node <arquivo>` em comando separado.
Confira o exit code de cada passo antes de ler a saída; não trate a saída de um comando com `Exit code 1` como resultado válido.
Vale também para comandos encadeados com `;` ou `|`: rode um `ls` por caminho ou use Glob para checar que cada pasta existe.
Se o erro vier do próprio script (como o `ERR_HTTP_HEADERS_SENT`), corrija o script e rode de novo; não reescreva o heredoc às cegas.
