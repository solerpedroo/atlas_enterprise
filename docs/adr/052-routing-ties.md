# 052 · Desempate entre veículos elegíveis

## Problema reproduzido

A versão 1 escolhia o código lexicograficamente menor ao empatar atraso e custo incremental. No ensaio 12deec3, a visita de prioridade comercial 1 e massa de 9 kg admitia ambas as vans. O código favoreceu a de 13 kg. A visita de prioridade 2, com 13 kg, ficou sem veículo elegível dentro da janela restante. A referência indicou NOT_SELECTED e o OR-Tools conseguiu atender ambas. O estado da execução correspondia ao plano escolhido e ocultaria a regressão se o teste conferisse somente SUCCEEDED.

## Decisão

Na versão 2 do ALG-04, manter a prioridade de inserção e comparar atraso incremental, custo incremental em centavos, capacidade em gramas, volume útil em mm³ e identificador, nessa ordem. Entre opções com mesmo atraso e custo, preferimos a menor capacidade suficiente para conservar alternativas para pedidos maiores. A comparação é determinística e não aumenta a ordem de complexidade. Essa heurística ainda pode deixar pedidos de fora, por exemplo se uma frota tiver capacidades cruzadas ou janelas muito restritas.

A proposta identifica a versão 2. Consumidores e verificador do Core aceitam explicitamente as versões 1 e 2 e rejeitam versões desconhecidas. Primeiro atualizar os leitores, depois o produtor. Permanecem o envelope de evento v1, os resultados históricos e a validação das duas alternativas. O hash identifica os dados de entrada. Ao comparar execuções iniciadas em instantes diferentes, somar os segundos relativos ao instante de origem de cada uma para conferir turnos e janelas em UTC.

[Repetição sobre os mesmos pedidos](../evidence/wave-05/kit-replay-6cfac62.txt). Na versão 2 as duas alternativas usaram dois motoristas diferentes. Cada veículo percorre 53,2 km com retorno de 26,6 km vazio. Para cada um, 2.000 centavos fixos, 9.576 de distância e 878 de tempo totalizam 12.454 centavos. O trajeto é sintético. O teste recalcula a partir dos instantes efetivos do plano e arredonda os componentes variáveis individualmente para cima.
