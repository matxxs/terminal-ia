# Lições aprendidas (uma linha por lição, no máximo 30)
- [pdf-sem-renderizador](licoes/pdf-sem-renderizador.md): Ao precisar ler um PDF, não use Read com `pages` nem `import fitz`, pois poppler e PyMuPDF não estão instalados; peça ao usuário as telas em imagem PNG/JPG ou a instalação do poppler.
- [scratch-navtest-saida-ausente](licoes/scratch-navtest-saida-ausente.md): Ao editar script de teste com `sed -i` cheio de aspas e crases, confira o arquivo com Read e rode o script antes de `cat saida.json`; se der `exit=127`, ache o comando que falhou.
