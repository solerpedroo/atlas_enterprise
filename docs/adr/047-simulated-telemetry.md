# 047 · Amostras de telemetria simulada

## Objetivo

A equipe de transporte precisa examinar o avanço estimado no grafo mesmo sem um dispositivo GPS. Uma amostra é uma estimativa de laboratório que o operador solicita para uma viagem real da base sintética. A interface marca a fonte como simulação. A tabela separada não altera viagem, posição cadastral, estoque, relógio, métricas operacionais nem eventos de entrega. O serviço de simulação de cenários da Onda 8 continua independente.

## Origem e relógio

O Core identifica a saída efetiva de um trecho por TripDeparted ou DeliveryCompleted. Entrega parcial não inicia outro trecho. Usa a duração da aresta ou sequência de arestas da proposta congelada, com o tempo de serviço separado. O trecho de retorno só existe quando tem duração positiva. A amostra requer a sequência de destino e o número de segundos desde a saída, entre zero e o menor limite entre a duração, a hora atual e o instante de pane.

O Core relê e verifica a proposta, procura o caminho direcionado exato e localiza a posição pelo tempo de cada aresta. Entre dois vértices consecutivos, interpola longitude e latitude pela fração dos segundos daquela aresta. É uma aproximação para as redes locais sintéticas. Ausência de trecho ou divergência de tempo impede gravar a posição. O cliente não envia coordenadas nem horário de captura.

## Persistência e ordenação

A sequência é o segundo de saída do trecho no plano relativo ao começo da viagem, somado ao deslocamento da amostra. O índice único limita a uma amostra por segundo de percurso para cada viagem. Os intervalos de serviço deixam lacunas intencionais. O horário da amostra parte da saída efetiva. O horário de recebimento vem do banco. Atraso acima de 30 s é destacado. Receber uma sequência menor que outra já registrada mantém a amostra como histórica e marca a inversão. A leitura ordena pela sequência decrescente e mantém a amostra mais avançada no topo mesmo depois da chegada tardia.

A transação exige escopo da base e escrita de transporte. Bloqueia a viagem, grava a estimativa, o diário e o evento TelemetrySampled. A repetição da chave e do corpo recupera o ID. O histórico tem 50 amostras por página. A leitura do mapa segue a alternativa e o veículo da viagem. O ponto amarelo identifica a estimativa selecionada e a linha turquesa continua representando a proposta.
