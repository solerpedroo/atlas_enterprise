# Planejar uma entrega na rede sintética

1. Em Transporte, escolha a base de expedição e cadastre um turno do motorista compatível com a janela de coleta, serviço, deslocamento e eventual retorno. Use o dia útil do destino.
2. Antes de reservar a carga, abra Rotas e selecione visitas conferidas. Informe veículo, motorista e turno e clique em Incluir dupla. Configure o retorno. Repita para mais veículos.
3. Informe a data local, tempos de coleta e entrega em segundos e limite do solver. A tela aplica esses valores a todas as visitas. A API permite parâmetros individuais e bloqueios de vias.
4. Registre o motivo e clique em Calcular rotas. Confira as omissões e alterne entre Referência e OR-Tools. Selecione um trajeto e confira as paradas, tempos previstos, carga e custos. Os horários da tabela usam o fuso da base.
5. Selecione um marcador para consultar longitude e latitude. Sem mapa, use a tabela. As vias são sintéticas e não servem para navegação. Consulte execuções antigas pelo seletor do histórico.

Para reproduzir em clone limpo, sem .env nem .local, use `ATLAS_ROUTE_GATE=1 ATLAS_CARGO_GATE=1 timeout 1200 scripts/accept-warehouse` com a porta 38180 disponível. O teste usa apenas dados sintéticos. [Mapa verificado](../evidence/wave-05/map-dee4995.png).
