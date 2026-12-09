---
slug: pdf-sem-renderizador
vezes: 1
ultima: 2026-12-09
---
## O que aconteceu
Ao ler o PDF em `C:\Users\Altis\Downloads\Terminal IA — Telas do App.pdf`, o Read falhou: `pdftoppm is not installed` (poppler-utils ausente).
Em seguida, a tentativa via Bash com `python -I` e `import fitz` (PyMuPDF) falhou com `ModuleNotFoundError: No module named 'fitz'`.

## Causa
Esta máquina não tem poppler nem PyMuPDF instalados. O diário não registra como a leitura foi resolvida depois.

## O que fazer da próxima vez
Antes de ler PDF com o Read (parâmetro `pages`) ou com Python, avise o usuário que não há renderizador de PDF.
Não tente outra biblioteca às cegas: peça as telas como imagem (PNG/JPG) ou a instalação do poppler.
