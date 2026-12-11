# Beerworx — prova de conceito de roteirização

Demonstração no navegador (JavaScript puro, sem instalação) de rotas diárias de manutenção de linhas de chopp montadas por algoritmo, comparadas com o método manual atual simulado.

- 100 clientes **sintéticos** em Calgary e cidades vizinhas (nenhum dado real de cliente).
- Problema tratado como VRPTW: vários técnicos, vários dias, janelas de horário, tempo de serviço por torneira, contas com chave.
- Motor: inserção de menor custo + busca local ruin & recreate + 2-opt, rodando num Web Worker.
- Comparativo: km, combustível, horas ao volante, espera, contas por técnico-dia, contas órfãs, e a variante "convergir para a base".

## Arquivos
- `index.html` — página publicada no GitHub Pages (gerada).
- `solver.js` — o motor, isolado atrás de `BW.solveAll({data, params}) → {baseline, opt, conv}`. Na fase Python/OR-Tools só ele é trocado.
- `dev/page.html` — fonte da página; `node dev/build.js` gera o `index.html`.
- `dev/test.js` — roda o motor em Node com vários cenários: `node dev/test.js`.

Mapa: Leaflet + CARTO/OpenStreetMap (gratuito, sem chave).
