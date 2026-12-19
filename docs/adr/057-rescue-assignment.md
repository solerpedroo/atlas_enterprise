# 057 · Reserva da equipe de socorro

19/12/2026 · TMS-07 parcial · V44

## Contexto

Após o encerramento por pane, o veículo e o motorista originais permanecem responsáveis pela carga. Uma reserva precisa impedir que outra viagem use a mesma equipe no intervalo. Uma decisão administrativa sozinha não demonstra deslocamento nem transferência de volumes.

## Decisão

Para pane aberta de viagem FAILED com registro de custódia, a equipe de transporte propõe outro veículo e outro motorista da mesma base. A reserva limita-se ao intervalo informado de até 24 horas. O Core exige uma segunda pessoa habilitada para aprovar ou recusar exatamente a proposta apresentada. O autor não pode revisar o próprio pedido. Uma recusa admite nova proposta. Uma aprovação impede nova reserva para a pane até o fim do intervalo.

O banco conserva as revisões em rescue_review por organização e ocorrência. A proposta e a aprovação conferem classe do motorista, conta habilitada, turno contínuo, pausa, impedimentos, retenção, agenda e outras viagens em curso. Usamos um critério conservador de compatibilidade. O veículo precisa ter a mesma faixa térmica, dimensões internas e capacidade de peso iguais ou superiores às do original. Um novo arranjo físico ainda precisa ser validado antes de qualquer transbordo.

A revisão trava a viagem e os recursos em ordem de identificador. O intervalo aprovado entra em fleet_assignment e passa a ser considerado pelo roteamento, aprovação, despacho e alteração de agenda. O evento RescueReviewed tem o identificador da revisão e preserva a sequência independente do relato inicial. O histórico expõe autor próprio, motivo e intervalo aos leitores autorizados.

## Limite

A reserva não dispara o veículo de socorro. A pane fica na fila e a custódia segue vinculada à viagem original. Ainda faltam ponto confirmado de encontro, itinerário de acesso, execução do deslocamento, conferência de transferência, novo plano de entregas, liberação controlada e tratamento de atraso e bloqueio de via. TMS-07 permanece aberto.
