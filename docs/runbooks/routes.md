# Planejar uma entrega na rede sintética

1. Em Transporte, escolha a base de expedição e cadastre um turno do motorista compatível com a janela de coleta, serviço, deslocamento e eventual retorno. Use o dia útil do destino.
2. Antes de reservar a carga, abra Rotas e selecione visitas conferidas. Informe veículo, motorista e turno e clique em Incluir dupla. Configure o retorno. Repita para mais veículos.
3. Informe a data local, tempos de coleta e entrega em segundos e limite do solver. A tela aplica esses valores a todas as visitas. A API permite parâmetros individuais e bloqueios de vias.
4. Registre o motivo e clique em Calcular rotas. Confira as omissões e alterne entre Referência e OR-Tools. Selecione um trajeto e confira as paradas, tempos previstos, carga e custos. Os horários da tabela usam o fuso da base.
5. Selecione um marcador para consultar longitude e latitude. Sem mapa, use a tabela. As vias são sintéticas e não servem para navegação. Consulte execuções antigas pelo seletor do histórico.

Para reproduzir em clone limpo, sem .env nem .local, use `ATLAS_ROUTE_GATE=1 ATLAS_CARGO_GATE=1 timeout 1200 scripts/accept-warehouse` com a porta 38180 disponível. O teste usa apenas dados sintéticos. [Mapa verificado](../evidence/wave-05/map-dee4995.png).

## Revisar e reservar a frota

1. Após calcular a rota, anote a execução, a alternativa, o veículo, as visitas e a sequência de destinos. Em Cargas, consolide as visitas daquele veículo e calcule o arranjo na mesma sequência de descarga.
2. Retorne a Rotas e abra a execução, alternativa e trajeto escolhidos. Em Vincular carga, selecione a carga e o arranjo completo. Informe o motivo e clique em Planejar viagem.
3. Em Viagens da base, selecione o ID informado. Verifique recursos, paradas e horários. Informe o motivo e clique em Aprovar viagem. Consulte a disponibilidade nesse intervalo em Veículos e Motoristas.
4. Se precisar liberar a agenda, use Cancelar viagem. Para liberar também as visitas antes de propor outra rota, cancele a carga em Cargas. O histórico permanece consultável. O pedido continua alocado nesta etapa.

Para o ensaio de viagem use `ATLAS_TRIP_GATE=1 timeout 1200 scripts/accept-warehouse` em clone novo. O script ativa também as verificações de carga e rota.

## Expedir os volumes do pedido doméstico

Abra Transporte, selecione a base e abra Rotas. Em Viagens da base, escolha a viagem aprovada e confira a carga, os volumes, as visitas e as janelas de coleta. No momento da entrega física dos volumes à viagem, registre o motivo, marque a confirmação de baixa e clique em Confirmar despacho. A operação só é aceita dentro da [janela da ADR 044](../adr/044-domestic-dispatch.md). Após a confirmação, consulte o horário da saída, o histórico do pedido e os movimentos de estoque. A entrega ao destinatário ainda está pendente.

Em clone limpo execute `ATLAS_DISPATCH_GATE=1 timeout 1200 scripts/accept-warehouse`. O ensaio usa a porta 38180 e configura pelo Core o expediente do cliente sintético para aceitar a entrega do laboratório no dia do teste. Reagenda as caixas para uma janela próxima do relógio real e aguarda o início do turno. Requer disponibilidade do grafo micro e das credenciais de teste criadas pelo bootstrap. Pode ser combinado com ATLAS_TRIP_GATE=1 para incluir a disputa de motorista antes de reagendar a visita.
