# 044 · Confirmação física de despacho doméstico

A expedição é uma decisão explícita do operador de transporte ou administrador da base. Aprovação da viagem, agendamento de doca, cálculo geométrico e conferência de QR não alteram a quantidade física disponível para o cliente. A baixa ocorre quando a responsabilidade pelos volumes preparados passa à viagem, durante a janela de coleta. O horário do banco é a autoridade. Não se aceita um horário fornecido pelo navegador.

## Condições

O comando exige viagem APPROVED com a versão lida pelo operador. Somente pedidos domésticos integralmente alocados entram nesta operação. A janela começa no início da viagem, com todas as docas de coleta abertas, e termina antes do fim da última coleta planejada ou do fechamento de qualquer uma das docas, o que vier primeiro. Todos os volumes saem juntos. Visitas com janelas sem interseção exigem cargas separadas. A V34 não registra despachos parciais em várias docas. A entrega parcial será uma operação posterior.

O Core bloqueia pedidos, volumes e visitas. Sob o bloqueio da carga, repete as verificações da [ADR 043](043-trip-approval.md). Confere os nós geográficos e o horário de atendimento local do destino no cadastro vigente. A versão do motorista, o turno, o veículo e a ausência de outra viagem já despachada com qualquer um dos recursos são conferidos novamente no banco. A frota tem uma reserva planejada no intervalo da viagem. Enquanto a saída anterior continuar em DISPATCHED, o banco impede outra saída pelos mesmos recursos mesmo depois do fim previsto.

## Transação

O estoque exige que a soma embalada de cada tarefa corresponda à separação completa no staging. Bloqueia as reservas e os saldos e reconcilia cada parcela com a reserva no ledger. Exige lote válido. A tarefa passa de STAGED a SHIPPED antes da liberação. Assim o encerramento da reserva consumida preserva a tarefa, as etiquetas e a genealogia. As demais liberações mantêm a invalidação anterior.

Na mesma transação são registrados RELEASE das reservas e SHIP de cada tarefa, com referência única por organização e ligação imutável entre tarefa, movimento e viagem em trip_shipment. A carga fecha antes das visitas para evitar a invalidação automática de um rascunho. Caixas, visitas e carga passam a SHIPPED. Pedido passa a FULFILLING, sem reserva pendente. A viagem recebe DISPATCHED e horário real. Diário, outbox e saldos compartilham o commit. Uma falha reverte o conjunto. Repetir a mesma chave com o mesmo corpo recupera o recibo. Versão antiga e nova chave após despacho são recusadas.

A confirmação registra saída de estoque. Não prova entrega, deslocamento ou chegada. A viagem pendente preserva os volumes e suas quantidades para execução e rastreabilidade. Não há reversão por cancelamento de pedido ou de viagem.
