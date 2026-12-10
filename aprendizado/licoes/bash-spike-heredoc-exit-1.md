---
slug: bash-spike-heredoc-exit-1
vezes: 2
ultima: 2026-12-10
---
## O que aconteceu
Em 09:07 e 09:08 (2026-12-10), três comandos Bash seguidos no diretório `scratchpad/spike-hooks` terminaram com `Exit code 1`.
Os comandos misturavam `cd`, `S=$(pwd -W)`, `: > events.jsonl`, `node -e` e um heredoc `cat > watch3.mjs <<'EOF'` em uma única chamada.
O `ls -la watch.jsonl` das 09:07 mostrou o arquivo presente, então o `cd` inicial funcionou.
Em 10:10 (2026-12-10), um heredoc longo para gravar `scratchpad/plano/t11.md` não rodou: o Claude Code recusou o comando por ser longo demais para o shell no Windows.

## Causa
Nos casos de 09:07 e 09:08, causa não registrada: no diário os comandos aparecem sem quebras de linha.
No caso de 10:10, o próprio erro registrado diz que o comando é longo demais para ser passado ao shell no Windows, inteiro ou em pedaços.

## O que fazer da próxima vez
Ao rodar script multilinha ou comando longo pelo Bash, grave o arquivo com Write fora de `/tmp` e execute `node <arquivo>` em comando separado.
Confira o exit code de cada passo antes de ler a saída; não trate a saída de um comando com `Exit code 1` como resultado válido.
