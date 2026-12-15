# 014 · Pedidos, alocação e entrega de eventos

Decisão adotada na Onda 2. Para confirmar, travar o pedido, conferir versão e travar posições elegíveis por SKU e FEFO até a data prometida, inclusiva no fuso da origem. O cancelamento libera apenas reservas daquelas linhas. Uma nova alocação só atende faltas. Sem entrega parcial autorizada a insuficiência de qualquer item deixa todo o saldo livre. A reserva expira em sete dias e a projeção de faltas acompanha a liberação. Requer reavaliação operacional para prazos longos.

Preferimos calcular a situação comercial a partir das reservas ativas a manter mais um contador mutável que poderia divergir ao expirar uma reserva. Origem e destino exigem vínculo. O portal usa a relação entre login e cliente, omite ATP interno e não expõe operações de estoque. Esta decisão cobre a fase anterior à expedição.

O mesmo commit persiste mudança, auditoria e evento. O publicador usa confirmação do RabbitMQ e retorno de rota, oito tentativas com espera exponencial e marca esgotamento no banco. O receptor confere o envelope com o original e deduplica por organização e evento. Falhas de consumo usam a fila morta. Um ACK seguido de rollback pode levar a reentrega. A caixa de entrada registra entrega, sem executar ações de planejamento. A alternativa de envio direto na transação perderia eventos ou notificaria mudanças revertidas. O cursor por local continua no PostgreSQL para reconexão de SSE. A V10 captura a versão antes de cada movimento para que duas mudanças do mesmo saldo no mesmo commit tenham versões distintas.

Evidência em [ordens e entrega](../evidence/wave-02/orders-c4aff06.txt). Ensaios de recuperação do broker e reprocessamento operacional ainda pendentes.
