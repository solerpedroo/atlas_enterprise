# 050 · Rede e viagem na mesma referência geográfica

A Central da rede usa MapLibre com estilo local e coordenadas do laboratório. As ligações entre unidades mostram relações comerciais esquemáticas. O plano de viagem é uma camada distinta, desenhada apenas sobre os vértices do grafo da execução. A alternativa escolhida, a base, o par veículo e motorista, o hash, as vias bloqueadas, os tempos e as distâncias precisam conferir. O mapa não inventa segmentos para completar uma rota.

A leitura paginada por organização confere unicidade, coordenadas e elegibilidade dos extremos antes de desenhar a rede. O filtro de disponibilidade da ligação mantém os dois extremos visíveis. Agrupamento e limite de rótulos controlam o número de elementos na tela. A seleção da unidade permite abrir a fábrica ou a planta local conforme o cadastro e as permissões. A lista continua disponível se WebGL falhar.

A viagem pertence à base selecionada. Só uma amostra estimada do grafo simulado com trecho conhecido produz o marcador. Durante o trânsito a leitura da viagem é renovada a cada 15 segundos. A amostra contém o horário da estimativa. A linha representa o plano, sem reconstrução de trajeto executado nem GPS. O teste [no clone atualizado](../evidence/wave-05/kit-network-9391b0f.txt) verifica a seleção pelo marcador e [o teste local](../evidence/wave-05/network-6f9ae53.txt) cobre a perda do contexto gráfico e a ausência de solicitações externas. O teste funcional não estabelece um limite de desempenho.

## Pedido dentro de uma viagem

A camada de pedido usa o manifesto preservado da carga. Agrupa volumes pela visita, verifica um único pedido e destino por visita e confere cada parada contra a sequência, o local, o tipo e a remessa da proposta. Um volume duplicado, uma coleta ausente ou um destino divergente interrompem a apresentação da viagem. O intervalo de trechos começa após a coleta e inclui o trecho de chegada à entrega. A distância de bordo exclui deslocamentos anteriores e o retorno vazio. A posição estimada é sempre do veículo. [Leitura e teste de seleção](../evidence/wave-05/kit-order-c95b689.txt) e [imagem da remessa](../evidence/wave-05/network-order-c95b689.png).

## Símbolo de armazém em 3D

Para uma fábrica ou CD selecionado, a leitura é sob demanda e compartilha o contrato de cena validado com a planta do armazém. A revisão identifica a geometria local. O mapa converte as medidas inteiras de milímetros para metros. Projeta os meios comprimentos na latitude da unidade usando o raio terrestre médio de 6.371.008,8 m e corrige a longitude pelo cosseno da latitude. O modelo é um símbolo esquemático orientado ao norte, com o centro no ponto cadastrado. Não há dados cadastrais de polígono do terreno ou orientação real do edifício.

A visualização recusa uma planta de outra unidade, dimensões fora dos limites da ADR 028 ou um retângulo que cruza os limites da projeção. A ausência de planta não produz edifício. [Teste da camada renderizada](../evidence/wave-05/kit-shape-4573075.txt) e [imagem](../evidence/wave-05/network-warehouse-4573075.png). A consulta captura as propriedades da camada realmente desenhada por MapLibre e compara com a planta da API. As medidas físicas da base e o fechamento dos vértices também têm testes unitários.
