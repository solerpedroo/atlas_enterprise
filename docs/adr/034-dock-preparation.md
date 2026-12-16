# 034 · Preparação e despacho

A janela usa instantes UTC em intervalo fechado no início e aberto no fim. A interface indica o fuso de entrada e exibe a agenda no fuso da unidade. Janelas duram até 24 horas e terminam em até 366 dias. O banco serializa alterações pela doca e recusa sobreposição. Uma doca com janela vigente ou futura exige cancelamento ou término da janela antes da edição.

Uma janela atende um pedido comercial integralmente reservado e embalado em até 200 volumes. O operador define os limites da operação em gramas e volume externo. O Core soma pesos brutos e volumes externos dos lacres, confere quantidades por reserva e validade até o final da janela. O agendamento cria tarefas de conferência em pré-expedição. É permitido conferi-las antes do início do horário. Os índices únicos impedem duplicidade ativa de pedido e janela. A versão impede conferências concorrentes sobre o mesmo estado.

Cada etiqueta só confirma um volume daquele carregamento. A última leitura torna a preparação READY. A reabertura ou invalidação de um lacre invalida o carregamento, liberando a janela para nova reserva. Uma preparação vencida precisa ser retirada da fila antes do reagendamento.

A única transição autorizada a baixar estoque de expedição será a confirmação do despacho da viagem aprovada, após a verificação física da carga e das janelas, em transação com os movimentos SHIP por saldo reservado. Essa transição depende do TMS e do ALG-05 da Onda 5. Na Onda 4, READY mantém os vínculos e o estoque em pré-expedição. A entrega exige confirmação posterior.
