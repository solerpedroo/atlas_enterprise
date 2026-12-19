# 054 · Propostas com múltiplas origens

19/12/2026 · TMS-03 · V41

## Decisão

A execução preserva a unidade que iniciou o cálculo. A relação route_depot registra todas as origens que participam. A V41 preenche a relação para o histórico anterior e exige a presença da base inicial por chave estrangeira diferida. As duplas e as visitas conservam suas chaves por organização e unidade. Uma viagem continua vinculada a uma carga de uma única origem.

O comando admite depotId em cada dupla e em cada entrega. Ausência equivale à unidade inicial e mantém o formato original do diário para repetição idempotente. Cada origem deve fornecer visitas e recursos. O Core verifica concessões em todas as bases antes de consultar recibos anteriores. O histórico paginado e o detalhe exigem acesso atual a todas elas. A consulta por uma origem participante devolve siteId da unidade consultada e o mesmo identificador, entrada e resultado.

## Cálculo e execução

O Core bloqueia os cadastros das origens em ordem de identificador e verifica a posição de cada base no grafo. O instante de referência é comum. Veículo, condutor e turno pertencem à mesma origem. A elegibilidade de uma coleta considera somente veículos daquela unidade e ainda exige compatibilidade física e térmica. A matriz permanece dirigida e o retorno de cada veículo usa seu próprio depósito. Não há transferência entre bases. O plano não cria reservas. A aprovação confere novamente a origem da dupla e do manifesto.

Na interface regional, a lista de origens cruza a rede micro com os locais ativos autorizados. O modo campus permanece restrito à fábrica. A visualização da proposta distingue a origem de cada trajeto. O vínculo da carga e a aprovação ocorrem na base da viagem. As duas bases do laboratório usam o mesmo fuso. O suporte a novos nós depende da existência de vias e coordenadas correspondentes.
