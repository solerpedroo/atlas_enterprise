# ADR 092 · Observações do Core no teatro de simulação

Em 26/12/2026 retiramos a comparação entre duas cópias da mesma constante no replay. O código anterior não observava o banco.

O teatro identifica a simulação local e separa seus indicadores das leituras do Core. O endpoint GET `/api/v1/simulation/operational-fingerprint` reutiliza a autorização de leitura de simulações e o cálculo do módulo Java. A consulta é limitada a oito segundos, somente leitura e com isolamento REPEATABLE READ. A resposta é privada à organização, não pode ser armazenada em cache HTTP e inclui instante e escopo.

A primeira leitura é feita na abertura do teatro. A segunda depende do comando de comparação. A exportação JSON informa as duas leituras e a igualdade, ou campos nulos quando não há observações suficientes. Falha de rede e acesso insuficiente impedem conclusão positiva.

O escopo `simulation-inputs-v1` considera saldos e versões de estoque, pedidos abertos, rotas, capacidade de máquinas e ofertas. Igualdade em dois instantes não exclui alterações transitórias ou fora dessas tabelas. Uma diferença não identifica a causa. Ainda é necessário validar ausência de escritas pelo simulador com trilha independente e cenários persistidos.
