# 076 · Chegada física, fila por faixa e check-in no portão

25/12/2026 · Onda 6 · PRT-02 e PRT-06 · V61

## Decisão

A expedição terrestre coloca o contêiner em `INLAND`, mas a passagem pelo portão exige observações físicas explícitas registradas por `ADMIN` ou `PORT_OPERATOR` com acesso ao terminal ativo. Nenhum horário do navegador é aceito: o banco registra `clock_timestamp()` em `gate_event`.

A visão `gate_transit` substitui a projeção simples de `inland_container` (mantida como subconjunto `WHERE position='INLAND'`). Cada agendamento expedido passa por:

1. `ARRIVE` (`TruckArrived`): exige viagem `IN_TRANSIT`, ausência de ocorrência bloqueante (`BREAKDOWN`, `ROAD_CLOSED`), conferência de veículo e contêiner, e instante pelo menos igual à partida efetiva somada ao tempo rodoviário planejado. O contêiner passa a `AT_GATE` e recebe posição ordenada `queue_number` na fila da combinação `(gate_id, channel)`.
2. `CHECK_IN` (`GateCheckedIn`): exige fila `queue_number = 1`, janela aberta com tempo de serviço restante (`occurred_at >= starts_at` e `occurred_at + service <= ends_at`) e nenhum outro caminhão simultaneamente em check-in na mesma faixa, serializado por `pg_advisory_xact_lock`.

As projeções de agenda (`GateSchedule`), histórico de exportação (`ExportAppointments`) e previsão de cais (`QuayForecast`) lêem `gate_transit` para manter o vínculo válido após a chegada ao portão.

## Rede de ensaio

A rede regional `MICRO` (15.000 s entre `FAB-01` e `PORT-01`) continua como padrão em `GateRouting`. Para validação em tempo real de chegada, fila, check-in e etapas portuárias subsequentes sem adulteração de relógio, a rede sintética `campus-3` acrescenta o vértice `PORT-01` conectado a `PORTARIA` (60 m e 12 s em cada sentido, totalizando 110 m e 21 s desde `FAB-01`), selecionável explicitamente no campo opcional `network` de `GateRouteCommand`.
