# 037 · Matriz rodoviária sintética

Primeiro incremento de ALG-04 conforme [ADR 007](007-scenes.md). A [rede micro](../../data/road-graph/micro.json) associa os quatro códigos do seed a coordenadas WGS84 fictícias. Os cruzamentos intermediários definem a polilinha. Metros e segundos são pesos inteiros positivos da via por sentido. Não há consulta externa, previsão real de tráfego ou preenchimento por linha reta.

O engine executa Dijkstra por origem, minimizando segundos e depois metros. Os dois custos pertencem ao **mesmo** caminho. A ordem de desempate na fila inclui o código do nó. A matriz preserva a sequência de paradas, inclusive repetições. `None` indica destino inalcançável, código desconhecido é erro de entrada e `TimeoutError` indica limite excedido. O futuro solver deve proibir os arcos inalcançáveis. A geometria é expandida sob demanda por `leg`.

Uma instância de `RoadMatrix` atende um grafo e um conjunto fixo de arcos fechados. O hash SHA-256 identifica esse contexto, não um pedido de otimização. Mudanças exigem outra instância. Limites: 2.048 nós, 8.192 arcos, 128 paradas por matriz, 128 árvores em memória por instância e até 30 s por consulta. Não há cache compartilhado entre organizações.

Antes de guardar uma árvore, o verificador confere custos pelos predecessores e testa todas as vias abertas a partir de nós alcançáveis. Um destino ausente ou custo que ainda permita melhoria invalida a árvore. Pesos positivos impedem ciclos na cadeia de predecessores. O teste de propriedades compara todas as células com Floyd-Warshall sob bloqueios direcionais.

O grafo cobre apenas o cenário micro. A ligação às versões de unidades do Core, a malha demo, o VRPTW com baseline, a validação da viagem e a apresentação no mapa permanecem pendentes. Nenhuma distância calculada aqui movimenta estoque ou veículos.
