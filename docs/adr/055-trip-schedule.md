# 055 · Revisões de horários após a partida

19/12/2026 · TMS-04 · V42

## Decisão

Uma viagem em trânsito admite espera adicional na próxima entrega pendente. O operador confere o novo atendimento e o retorno, informa o motivo e aprova a mudança. Cada aprovação acrescenta uma revisão a trip_retime com sua própria identidade, autor e evento TripScheduleApproved. O número da revisão é independente da versão dos atos do motorista. O comando exige ambos. Reenviar a mesma chave e o mesmo conteúdo recupera o recibo.

O Core trava a viagem. O banco confere o acesso à base, a ordem das paradas, os recursos, o turno e a pausa, a manutenção, os afastamentos e as outras reservas. A espera é inteira, positiva, limitada a um dia e sujeita à duração total de 24 h e ao máximo de 100 revisões. O atendimento precisa continuar dentro da janela congelada e do expediente atual da unidade de destino. Uma pane ou via bloqueada em aberto impede a mudança.

## Efeito operacional

A chegada à próxima parada permanece fixa. O serviço e o fim dessa parada avançam pela espera aprovada. Nas seguintes, chegada, serviço e fim avançam juntos. O fim da viagem e as reservas da frota acompanham a soma das esperas. A execução consulta scheduled_stop inclusive para recusar início antecipado de serviço. As coletas, atos já registrados e documentos anteriores permanecem imutáveis.

A proposta original continua disponível para comparar tempos, distâncias e custos. Essa revisão não altera sequência, traçado, veículo ou motorista, nem lança despesa. A posição simulada e o traçado da proposta permanecem identificados separadamente. Reatribuição após incidente tem regras próprias em TMS-07.
