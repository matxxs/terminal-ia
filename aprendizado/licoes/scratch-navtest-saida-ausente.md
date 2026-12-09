---
slug: scratch-navtest-saida-ausente
vezes: 1
ultima: 2026-12-09
---
## O que aconteceu
Em dois comandos Bash seguidos (18:20), no diretório `navtest` do scratchpad, um `sed -i` editou o script de teste e o comando terminou com `exit=127` e `cat: saida.json: No such file or directory`.
O primeiro `sed` trocou `console.log(JSON.stringify(...))` por `fs.writeFileSync(...)`; o segundo mexeu na lista de nomes de teste (chaves, hash, aspas, crase).

## Causa
Causa não registrada. O `exit=127` indica comando não encontrado durante a execução, e `saida.json` nunca foi gerado, então o script não chegou a gravar a saída.

## O que fazer da próxima vez
Antes de encadear `sed -i` com aspas e crases em Bash, confira o script editado (Read) e rode-o separado do `cat saida.json`.
Verifique qual comando devolveu 127 e só leia `saida.json` se o script terminar com sucesso.
