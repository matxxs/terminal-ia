// No papel do app: pede as quatro coisas que abrem uma IA e, quando o teste fecha a entrada dele, espera parar() e acaba na hora, como o
// app depois do quit. As IAs de mentira e as pastas vêm do ambiente (montarIas).
import { once } from 'node:events';
import { criarLeitorDeIas } from '../../src/main/contas/situacao.ts';
import { Banco } from '../../src/main/db.ts';

const leitor = criarLeitorDeIas(new Banco(':memory:').contas, { raiz: process.argv[2]!, limite: 60_000 });
void leitor.situacao('claude');
void leitor.sair('claude');
void leitor.modelos('codex');
void leitor.versao('codex');
process.stdin.resume();
await once(process.stdin, 'end');
await leitor.parar();
process.exit(0);
