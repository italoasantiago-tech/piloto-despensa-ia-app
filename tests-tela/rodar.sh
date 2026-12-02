#!/bin/sh
# Testes da tela (simulam o navegador). Precisam do jsdom, que não faz parte do site:
#   npm install --no-save jsdom   (na pasta do projeto)   e depois   sh tests-tela/rodar.sh
cd "$(dirname "$0")" || exit 1
falhou=0
for f in *.test.cjs; do
  saida=$(node "$f" 2>&1)
  echo "== $f: $(echo "$saida" | grep -c '^PASSA') passaram, $(echo "$saida" | grep -c '^FALHA') falharam"
  echo "$saida" | grep -E '^(FALHA|ERR)' && falhou=1
done
exit $falhou
