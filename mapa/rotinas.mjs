// Mede as rotinas (funções, métodos, acessores, construtores) pelo próprio compilador do TypeScript do projeto.
// Uso: node mapa/rotinas.mjs <raiz>  ->  JSON { "<caminho a partir de src>": [{ nome, inicio, fim, linhas }] }
// "linhas" = linhas da rotina menos as das rotinas com nome que estão dentro dela: cada uma conta por si.
// Função sem nome (o que se passa para addEventListener, map, describe…) conta na rotina de fora.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const raiz = path.resolve(process.argv[2] || '.');
const pasta = path.dirname(createRequire(path.join(raiz, 'package.json')).resolve('typescript/package.json'));
const carregar = (p) => import(pathToFileURL(path.join(pasta, p)).href);
const { API } = await carregar('dist/api/sync/api.js');
const ts = await carregar('dist/ast/is.js');
const unix = (p) => p.replace(/\\/g, '/');
const src = unix(path.join(raiz, 'src')) + '/';

const ehFuncao = (n) => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n)
  || ts.isConstructorDeclaration(n) || ts.isGetAccessorDeclaration(n) || ts.isSetAccessorDeclaration(n);
function nomeDe(n, pai) {
  if (ts.isConstructorDeclaration(n)) return 'constructor';
  const nome = n.name ?? (pai && (ts.isVariableDeclaration(pai) || ts.isPropertyDeclaration(pai) || ts.isPropertyAssignment(pai)) ? pai.name : null);
  return nome ? String(nome.text ?? 'sem nome') : null;
}

const api = new API({ cwd: raiz });
const saida = {};
try {
  const projeto = api.updateSnapshot({ openProjects: [unix(path.join(raiz, 'tsconfig.json'))] }).getProjects()[0];
  for (const arquivo of projeto.rootFiles) {
    if (!unix(arquivo).toLowerCase().startsWith(src.toLowerCase()) || arquivo.endsWith('.d.ts')) continue;
    const sf = projeto.program.getSourceFile(arquivo);
    const linha = (p) => sf.getLineAndCharacterOfPosition(p).line + 1;
    const lista = [];
    const visita = (n, pai, dona) => {
      let nova = dona;
      if (ehFuncao(n) && n.body) {
        const nome = nomeDe(n, pai);
        if (nome) {
          const inicio = linha(n.getStart ? n.getStart(sf) : n.pos), fim = linha(n.end);
          if (!dona || fim > inicio) { // a de uma linha só, dentro de outra, é só uma linha da de fora
            nova = { nome, inicio, fim, linhas: fim - inicio + 1 };
            lista.push(nova);
            if (dona) dona.linhas -= fim - inicio + 1;
          }
        }
      }
      n.forEachChild((f) => { visita(f, n, nova); });
    };
    visita(sf, null, null);
    saida[unix(arquivo).slice(src.length)] = lista;
  }
} finally { api.close(); }
console.log(JSON.stringify(saida));
