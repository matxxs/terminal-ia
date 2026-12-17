#!/usr/bin/env python3
"""Mede a qualidade de cada arquivo TypeScript ou JavaScript (Electron) e gera mapa/dados.js para o visualizador.
Mede o que é contável (sempre igual). A opinião dos agentes entra por mapa/opinioes/*.json."""
import glob, hashlib, json, os, re, subprocess, sys
from collections import Counter

raiz = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ".")

def ler(p):
    b = open(p, "rb").read()
    try:
        return b.decode("utf-8")
    except UnicodeDecodeError:
        return b.decode("cp1252")

arquivos = [os.path.normpath(p) for ext in ("js", "ts") for p in glob.glob(os.path.join(raiz, "src", "**", "*." + ext), recursive=True)
            if "vendor" not in p.replace("\\", "/").split("/")]
arquivos.sort()

def simples(p):
    return os.path.splitext(os.path.basename(p))[0]

# O mesmo nome em pastas diferentes vira "pasta/nome" (ex.: git/ipc e chat/ipc); senão um arquivo apagaria o outro.
vezes = Counter(simples(p) for p in arquivos)
nome_de = {p: simples(p) if vezes[simples(p)] == 1 else os.path.basename(os.path.dirname(p)) + "/" + simples(p) for p in arquivos}
fontes = {nome_de[p]: (p, ler(p)) for p in arquivos}

CATCH_VAZIO = r"catch\s*(?:\([^)]*\))?\s*\{\s*(?://[^\n]*\n\s*)*\}"

# Onde começa e termina cada rotina vem do compilador do TypeScript (mapa/rotinas.mjs). Por expressão regular não dava: ela não
# via método "private" nem cabeçalho em várias linhas, e somava as linhas deles à rotina de cima.
def ler_rotinas():
    r = subprocess.run(["node", os.path.join(os.path.dirname(os.path.abspath(__file__)), "rotinas.mjs"), raiz], capture_output=True)
    if r.returncode:
        sys.exit("mapa/rotinas.mjs falhou: " + r.stderr.decode("utf-8", "replace")[-800:])
    return json.loads(r.stdout.decode("utf-8"))

rotinas_de = ler_rotinas()

# O texto só da rotina: sem as rotinas com nome que estão dentro dela, que contam por si.
def texto_da(r, todas, ls):
    dentro = [(o["inicio"], o["fim"]) for o in todas if o is not r and r["inicio"] <= o["inicio"] and o["fim"] <= r["fim"]
              and (o["inicio"], o["fim"]) != (r["inicio"], r["fim"])]
    return "\n".join(ls[k - 1] for k in range(r["inicio"], r["fim"] + 1) if not any(a <= k <= b for a, b in dentro))

# SQL montado por concatenação ou ${} em vez de parâmetros (?).
SQL_MONTADO = r"\.(?:prepare|exec|run|get|all)\(\s*(?:`[^`]*\$\{|'[^'\n]*'\s*\+|\"[^\"\n]*\"\s*\+)"
# Só conta o que recebe valor de fora: um ${CONSTANTE} do próprio código (nome todo em maiúsculas) não é risco.
def sql_montado(t):
    n = 0
    for m in re.finditer(SQL_MONTADO, t, re.I):
        crase = t.find("`", m.start(), m.end())
        if crase >= 0:
            texto = t[crase:(t.find("`", crase + 1) + 1 or len(t))]
            if all(re.fullmatch(r"[A-Z][A-Z0-9_]*", v.strip()) for v in re.findall(r"\$\{([^}]*)\}", texto)):
                continue
        n += 1
    return n

def janelas(t):
    ls = [l.strip() for l in t.splitlines() if len(l.strip()) > 3 and not l.strip().startswith("//")]
    return [hashlib.md5("\n".join(ls[i:i + 8]).encode()).hexdigest() for i in range(len(ls) - 7)]

repetidas = Counter(h for _, t in fontes.values() for h in set(janelas(t)))

opinioes = {}
for f in glob.glob(os.path.join(raiz, "mapa", "opinioes", "*.json")):
    try:
        for o in json.load(open(f, encoding="utf-8")):
            opinioes.setdefault(o["unit"], []).append({"gravidade": int(o.get("gravidade", 1)), "texto": str(o["problema"])})
    except Exception as e:
        print("opinião ignorada:", f, e)

units = []
for nome, (p, t) in fontes.items():
    linhas = t.count("\n") + 1
    probs = []
    def achado(qtd, peso, teto, texto):
        if qtd:
            probs.append({"pontos": min(qtd * peso, teto), "texto": texto % qtd})
    achado(len(re.findall(CATCH_VAZIO, t)), 28, 56, "%d bloco(s) catch vazio: o erro é engolido")
    achado(sql_montado(t), 12, 48, "%d trecho(s) de SQL montado por concatenação")
    usa = set()
    for mod in re.findall(r"require\(\s*['\"](\.[^'\"]+)['\"]\s*\)|from\s+['\"](\.[^'\"]+)['\"]", t):
        alvo = os.path.normpath(os.path.join(os.path.dirname(p), mod[0] or mod[1]))
        usa.update(nome_de[c] for c in (alvo, alvo + ".js", alvo + ".ts") if c in nome_de)
    achado(len(re.findall(r"\.innerHTML\s*=", t)), 8, 24, "%d atribuição(ões) a innerHTML")
    medidas = rotinas_de.get(os.path.relpath(p, os.path.join(raiz, "src")).replace("\\", "/"), [])
    maior = max((r["linhas"] for r in medidas), default=0)
    if maior > 28:
        probs.append({"pontos": min((maior - 28) // 2 + 14, 35), "texto": "método com %d linhas" % maior})
    j = janelas(t)
    dup = sum(1 for h in j if repetidas[h] > 1)
    if j and dup * 100 // len(j) > 20:
        probs.append({"pontos": min(dup * 45 // len(j), 32), "texto": "%d%% do código é cópia de outro arquivo" % (dup * 100 // len(j))})
    if re.search(r"(?:password|senha|secret|token)\w*\s*[:=]\s*['\"][^'\"\s]{4,}['\"]", t, re.I):
        probs.append({"pontos": 30, "texto": "senha ou token fixo no código"})
    if linhas > 220:
        probs.append({"pontos": 10, "texto": "arquivo com %d linhas" % linhas})
    ops = opinioes.get(nome, [])
    pontos = sum(x["pontos"] for x in probs) + sum(min(o["gravidade"], 3) * 8 for o in ops)
    # cada rotina vira um bloco do mapa: o que é dela fica nela; o que é do arquivo vai para a maior
    rotinas = []
    ls = t.splitlines()
    for m in medidas:
        corpo, n = texto_da(m, medidas, ls), m["linhas"]
        r = 28 * len(re.findall(CATCH_VAZIO, corpo))
        r += 12 * sql_montado(corpo)
        if n > 28:
            r += min((n - 28) // 2 + 14, 35)
        rotinas.append({"nome": m["nome"], "linhas": n, "ruim": r})
    if not rotinas:
        rotinas = [{"nome": nome, "linhas": linhas, "ruim": 0}]
    resto = max(0, pontos - sum(r["ruim"] for r in rotinas))
    max(rotinas, key=lambda r: r["linhas"])["ruim"] += resto
    for r in rotinas:
        r["ruim"] = min(100, r["ruim"])
    units.append({"nome": nome, "pasta": os.path.relpath(os.path.dirname(p), os.path.join(raiz, "src")).replace("\\", "/"), "linhas": linhas, "nota": max(0, 100 - pontos),
                  "problemas": [x["texto"] for x in probs], "rotinas": rotinas, "opinioes": [o["texto"] for o in ops],
                  "usa": sorted(u for u in usa if u in fontes and u != nome)})

total = sum(u["linhas"] for u in units) or 1
resumo = {"units": len(units), "linhas": total, "nota": round(sum(u["nota"] * u["linhas"] for u in units) / total),
          "vermelhas": sum(1 for u in units if u["nota"] < 50), "amarelas": sum(1 for u in units if 50 <= u["nota"] < 80),
          "verdes": sum(1 for u in units if u["nota"] >= 80)}
os.makedirs(os.path.join(raiz, "mapa"), exist_ok=True)
with open(os.path.join(raiz, "mapa", "dados.js"), "w", encoding="utf-8") as f:
    f.write("window.MAPA = " + json.dumps({"resumo": resumo, "units": units}, ensure_ascii=False) + ";\n")
print(json.dumps(resumo, ensure_ascii=False))
print("piores:", ", ".join("%s (%d)" % (u["nome"], u["nota"]) for u in sorted(units, key=lambda u: u["nota"])[:6]))
