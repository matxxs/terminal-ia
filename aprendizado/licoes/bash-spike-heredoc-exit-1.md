---
slug: bash-spike-heredoc-exit-1
vezes: 1
ultima: 2026-12-10
---
## O que aconteceu
Em 09:07 e 09:08 (2026-12-10), três comandos Bash seguidos no diretório `scratchpad/spike-hooks` terminaram com `Exit code 1`.
Os comandos misturavam `cd`, `S=$(pwd -W)`, `: > events.jsonl`, `node -e` e um heredoc `cat > watch3.mjs <<'EOF'` em uma única chamada.
O `ls -la watch.jsonl` das 09:07 mostrou o arquivo presente, então o `cd` inicial funcionou.

## Causa
Causa não registrada. No diário, os comandos aparecem sem quebras de linha, então não dá para saber se o erro veio do comando ou do registro.

## O que fazer da próxima vez
Ao rodar script multilinha pelo Bash, grave o arquivo com Write e execute `node <arquivo>` em comando separado.
Confira o exit code de cada passo antes de ler a saída; não trate a saída de um comando com `Exit code 1` como resultado válido.
