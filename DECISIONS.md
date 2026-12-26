# Decisões de produto
Preservar a SPA com seções por autorização, sessão OIDC em memória e consultas isoladas por empresa. Manter o vocabulário utilizado em operações e seletores de regressão. Separar arte de apresentação de snapshots. Medir em base local sintética pelo fluxo oficial do Core. Nenhuma fonte externa de dados operacionais.

- A arte de entrada foi modelada proceduralmente no Blender e renderizada em WebP com transparência, sem WebGL no login. O ativo não é um inventário de cargas.
- regional.geojson deriva de Natural Earth, escala 1:50 milhões, world-atlas 2.0.2, countries-50m, decodificado com topojson-client 3.1.0. Seleção de Brasil, Uruguai, Argentina, Chile, Bolívia, Peru e Paraguai, coordenadas com quatro casas. Licença em apps/web/public/world-atlas-LICENSE.txt. Não usar a costa generalizada para navegação real. A camada perde contraste com o zoom.
- Instâncias mantêm a referência de seleção da entidade em cada peça. Escala portuária esquemática, com menos detalhes para grandes conjuntos e perfil baixo. As cargas do convés usam a largura da maior unidade para evitar cruzamentos. Nenhuma pose gráfica autoriza alterações no estoque.
