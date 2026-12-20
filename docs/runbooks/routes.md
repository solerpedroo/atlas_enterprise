# Planejar uma entrega na rede sintética

1. Em Transporte, escolha a base de expedição e cadastre um turno do motorista compatível com a janela de coleta, serviço, deslocamento e eventual retorno. Use o dia útil do destino.
2. Antes de reservar a carga, abra Rotas e selecione visitas conferidas. Informe veículo, motorista e turno e clique em Incluir dupla. Configure o retorno. Repita para mais veículos.
3. Informe a data local, tempos de coleta e entrega em segundos e limite do solver. A tela aplica esses valores a todas as visitas. A API permite parâmetros individuais e bloqueios de vias.
4. Registre o motivo e clique em Calcular rotas. Confira as omissões e alterne entre Referência e OR-Tools. Selecione um trajeto e confira as paradas, tempos previstos, carga e custos. Os horários da tabela usam o fuso da base.
5. Selecione um marcador para consultar longitude e latitude. Sem mapa, use a tabela. As vias são sintéticas e não servem para navegação. Consulte execuções antigas pelo seletor do histórico.

Para reproduzir em clone limpo, sem .env nem .local, use `ATLAS_ROUTE_GATE=1 ATLAS_CARGO_GATE=1 timeout 1200 scripts/accept-warehouse` com a porta 38180 disponível. O teste usa apenas dados sintéticos. [Mapa verificado](../evidence/wave-05/map-dee4995.png).

## Planejar a partir da fábrica e do CD

Escolha FAB-01 na base da frota e marque Incluir CD-01 em Rotas. Selecione pelo menos uma visita e uma dupla por unidade, do mesmo serviço. A lista de motoristas acompanha a base e a classe do veículo. Confira o depósito de cada trajeto no seletor e os trechos de retorno. Para vincular a carga do CD, abra a proposta na base CD-01. A proposta conjunta só aparece para quem pode consultar ambas as unidades.

Execute `timeout 900 scripts/accept-depots` em clone limpo com a porta 38184 livre. O ensaio usa pedidos próprios, duas docas, um auditor com acesso parcial e uma reinicialização. O banco isolado é preservado.

## Revisar e reservar a frota

1. Após calcular a rota, anote a execução, a alternativa, o veículo, as visitas e a sequência de destinos. Em Cargas, consolide as visitas daquele veículo e calcule o arranjo na mesma sequência de descarga.
2. Retorne a Rotas e abra a execução, alternativa e trajeto escolhidos. Em Vincular carga, selecione a carga e o arranjo completo. Informe o motivo e clique em Planejar viagem.
3. Em Viagens da base, selecione o ID informado. Verifique recursos, paradas e horários. Informe o motivo e clique em Aprovar viagem. Consulte a disponibilidade nesse intervalo em Veículos e Motoristas.
4. Se precisar liberar a agenda, use Cancelar viagem. Para liberar também as visitas antes de propor outra rota, cancele a carga em Cargas. O histórico permanece consultável. O pedido continua alocado nesta etapa.

Para o ensaio de viagem use `ATLAS_TRIP_GATE=1 timeout 1200 scripts/accept-warehouse` em clone novo. O script ativa também as verificações de carga e rota.

## Expedir os volumes do pedido doméstico

Abra Transporte, selecione a base e abra Rotas. Em Viagens da base, escolha a viagem aprovada e confira a carga, os volumes, as visitas e as janelas de coleta. No momento da entrega física dos volumes à viagem, registre o motivo, marque a confirmação de baixa e clique em Confirmar despacho. A operação só é aceita dentro da [janela da ADR 044](../adr/044-domestic-dispatch.md). Após a confirmação, consulte o horário da saída, o histórico do pedido e os movimentos de estoque. A entrega ao destinatário ainda está pendente.

Em clone limpo execute `ATLAS_DISPATCH_GATE=1 timeout 1200 scripts/accept-warehouse`. O ensaio usa a porta 38180 e configura pelo Core o expediente do cliente sintético para aceitar a entrega do laboratório no dia do teste. Reagenda as caixas para uma janela próxima do relógio real e aguarda o início do turno. Requer disponibilidade do grafo micro e das credenciais de teste criadas pelo bootstrap. Pode ser combinado com ATLAS_TRIP_GATE=1 para incluir a disputa de motorista antes de reagendar a visita.

## Conferir a carga como motorista

Em dev anterior à V35, após migração, use `scripts/upgrade-realm` e `make seed` para incluir as contas sintéticas. Em banco novo o bootstrap instala o realm e a carga inicial vincula motorista.demo ao DRV-01 e motorista2.demo ao DRV-02. Entre pelo navegador, selecione a viagem e confira o veículo, volumes e paradas. Após o despacho, confira os volumes físicos, digite uma observação fictícia e confirme o recebimento. Para relatar uma falha, atraso ou via bloqueada escolha a ocorrência e descreva o que aconteceu. A falha impede novo uso do veículo. Consulte o histórico em Transporte → Rotas → Viagens da base.

Em clone limpo, `ATLAS_TRIP_GATE=1 ATLAS_DRIVER_GATE=1 timeout 1200 scripts/accept-warehouse` inclui despacho, portal móvel, autorização cruzada, custódia e falha com reinício dos serviços. Os testes operam na porta 38180.

## Entregar os volumes

Em Minhas viagens, confira a carga e registre sua custódia. Depois do período das coletas, preencha Nota da etapa e confirme a partida. Ao chegar, registre a chegada. Inicie o atendimento na janela do cliente. Se a tentativa falhar, registre o motivo e use Registrar tentativa sem sucesso. Ao tentar novamente, informe chegada e início do atendimento.

Confira os IDs nas etiquetas. Para pedidos com entrega parcial selecione só os volumes aceitos. Para atendimento integral confirme todos de uma vez. Preencha um comprovante fictício exclusivo como POD-0001 e uma nota. Confirme a entrega após o tempo de serviço. Confira o saldo com o cliente em Pedidos. Para entregar o restante, use outro comprovante. Conclua após a última entrega e o retorno, quando aplicável. Na base, consulte horários e comprovantes em Transporte → Rotas → Viagens da base.

Para reproduzir em clone limpo use `ATLAS_DELIVERY_GATE=1 timeout 1200 scripts/accept-warehouse` na porta 38181. Mantenha ATLAS_DRIVER_GATE desligado nesse clone, pois o ensaio de incidente registra uma pane que bloqueia o veículo. O circuito de campus e as limitações constam da [ADR 046](../adr/046-trip-execution.md).

## Consultar a posição estimada

Em Transporte → Rotas → Viagens da base, selecione uma viagem em trânsito ou concluída. Abra Ver telemetria simulada. Escolha o trecho e um segundo já transcorrido. Gere a amostra. A posição amarela é uma estimativa na rede sintética. A tabela identifica amostras atrasadas e recebidas fora de ordem. Clique na sequência para consultar uma posição histórica. A estimativa não autoriza a confirmação da chegada. O motorista precisa registrar cada etapa.

## Indicadores e despesas

Em Transporte, escolha a base e abra Indicadores. Confira período, hora e zona local. Atualizar busca outra leitura do Core. A tabela de despesas fica em Rotas na viagem concluída. Registre o valor em centavos e um código interno exclusivo. Confira a categoria, o código e a justificativa antes de gravar. O lançamento é permanente. Em caso de interrupção consulte a lista antes de reenviar com o mesmo código. Nunca gere outro código para repetir uma despesa já registrada.

A cobertura informa quantas viagens concluídas têm lançamento. A ausência de documentos deixa o custo por entrega indisponível. Confira a [origem das medidas](../adr/048-transport-indicators.md) antes de comparar períodos. Para a jornada de laboratório use um clone limpo e ATLAS_DELIVERY_GATE=1 timeout 1200 scripts/accept-warehouse.

Em Indicadores, use a aba Simulações e escolha a execução pelo horário da base e pelo identificador. Confira primeiro as remessas sem rota e depois as tarifas previstas. A [ADR 053](../adr/053-route-indicators.md) descreve como comparar os picos de ocupação. Se o solver não produziu alternativa, aparece apenas a referência. Volte à aba Operação para consultar os lançamentos do período. As teclas de seta alternam entre abas. O ensaio de entrega acima verifica também a comparação após reinício.

## Tratar pane antes da partida

Em Transporte, abra Ocorrências na base da viagem. A fila mostra falhas, atrasos e vias bloqueadas. Confirme placa interna, motorista e ID da viagem. Após o reparo físico no laboratório, informe uma ordem de serviço exclusiva como OS-0123 e a justificativa. Proponha a liberação. Outro usuário autorizado confere o documento e o relato e registra uma decisão fundamentada. Uma recusa preserva o bloqueio. Em caso de conflito atualize a fila e confira a revisão antes de tentar novamente.

Confira a ocorrência em Resolvidas. O veículo permanece em viagem. O motorista deve conferir a custódia e o turno antes de confirmar a partida. Se houver nova pane, registre outro relato. Não reutilize a ordem aprovada. Para o ensaio completo de pane use ATLAS_DRIVER_GATE=1 timeout 1200 scripts/accept-warehouse em clone separado do ensaio de entrega.

## Conferir rede e caminho do pedido

Em Transporte escolha a base e abra Mapa da rede. Filtre as ligações por operação e disponibilidade. Selecione uma unidade para conferir a planta local. Para inspecionar o transporte, escolha a viagem da base e, no painel Viagem, o pedido e a visita. O mapa destaca o percurso planejado com a remessa a bordo. Escolha Viagem completa para recuperar todos os trechos. Um marcador com a indicação Simulação representa a última amostra disponível do veículo. Confira o horário da estimativa. Ao perder o mapa, mantenha a consulta pela lista e use Reabrir mapa após recuperar o contexto gráfico.

## Consolidar docas

Use slots distintos com período comum, da mesma base e serviço. Na prévia, WINDOW exige rever a agenda. A aprovação ainda depende do arranjo, do turno e da rota. Em Viagens da base confira o fuso e o intervalo mostrado. A saída requer todas as docas abertas e deve ocorrer antes do fim da última coleta. O horário do servidor decide o aceite. Se o período expirar, consulte o estado da carga e da viagem antes de reprogramar.

## Retorno e armazém no mapa

Na Central da rede, selecione uma fábrica ou um CD com planta. Abra Ver armazém em 3D. O painel mostra a revisão, largura, profundidade e altura. Use Voltar à rede para recuperar a escala geral. Para endereços, itens ou movimentos, consulte Planta do armazém. O símbolo geográfico está centrado na unidade e orientado ao norte.

Na execução com retorno obrigatório, a última entrega permite iniciar a volta. Aguarde o tempo do percurso desde o último recebimento para concluir. Na consulta de indicadores, o retorno soma distância total e vazia. O recorte de caminho do pedido encerra no destino. Ver [circuito com retorno](../evidence/wave-05/kit-return-1bc8e08.txt).

## Revisar a viagem após a partida

Em Transporte, selecione a base, Rotas e a viagem registrada. Em Horários da viagem, confira a próxima entrega pendente e o horário local. Informe a espera adicional em segundos e o motivo. Confira a previsão e aprove o novo horário. Expanda o histórico e confira a revisão. No portal, o início do serviço deve respeitar o novo horário. Em conflito, atualize a viagem e verifique se já houve chegada, outra aprovação ou mudança na agenda. Reproduza em clone limpo com `ATLAS_RETIME_GATE=1 timeout 1200 scripts/accept-warehouse` na porta 38183.

## Encerrar com custódia

O motorista relata a pane em trânsito. Se já houve chegada ou início de serviço, registre o resultado da tentativa antes de encerrar. Em Rotas, confira a viagem, o motivo, as sequências sem atendimento e a identificação de cada volume ainda sem comprovante. Se a decisão for definitiva, informe a justificativa, marque a autorização e encerre. O portal deve mostrar Custódia mantida. Verifique a pendência em Ocorrências e a indisponibilidade do veículo e do motorista em Frota. Não registre nova saída nem devolução para simular a recuperação. Use outro clone limpo com `ATLAS_FAILURE_GATE=1 timeout 1200 scripts/accept-warehouse` na porta 38185.

## Reservar socorro para pane em trânsito

Após o encerramento por falha com custódia, abra Ocorrências na base da viagem e expanda Equipe de socorro. Indique início e fim futuros no fuso mostrado nos campos. Confira a classe, a capacidade, a temperatura e o turno de outro motorista. Selecione a dupla, justifique e proponha. Outro operador verifica a janela no fuso da base e decide. A aprovação repete as verificações de disponibilidade. Se houver conflito, verifique a agenda. Recuse a proposta inviável antes de apresentar outra.

Confira a reserva na consulta de frota para o intervalo. A pane deve continuar aberta e os volumes permanecem com o responsável original. A aprovação isolada não registra partida ou transferência. A opção de teste em clone novo é `ATLAS_RESCUE_GATE=1 timeout 1200 scripts/accept-warehouse` na porta 38185, exclusiva com a variante de falha.

### Encontrar e conferir a carga retida

1. No portal do motorista original, selecione o ponto de encontro real entre os vértices disponíveis do último trecho. Registre uma nota e confirme. Se não houver ponto correto, mantenha a custódia e informe o transporte.
2. No portal do motorista substituto, atualize as viagens e confira a rota, o fuso e a janela. Registre a saída na hora da partida. Confirme a chegada efetiva apenas no local. A tela informa o horário mínimo. Consulte o progresso em Ocorrências da base → Equipe de socorro.
3. Confira lacres e arranjo. O titular digita ou lê uma etiqueta por linha, informa o motivo, confirma e registra a conferência. O substituto confere a posição de cada volume no veículo, lê o conjunto de novo e aceita a custódia. Use os códigos originais da doca.
4. Se a reserva vencer ou houver divergência, interrompa a transferência e mantenha a ocorrência aberta. Em caso de falha de comunicação, atualize a missão e verifique o horário do último ato antes de reenviar.
5. Confira a frota. Antes do aceite, os recursos originais mantêm a carga. Depois do aceite, a equipe substituta fica em custódia e a original em recuperação. Não repita o despacho, a baixa de estoque ou a emissão de comprovante.

Em clones novos separados, execute `ATLAS_TRAVEL_GATE=1 timeout 1200 scripts/accept-warehouse` na porta 38185 ou `ATLAS_HANDOVER_GATE=1 timeout 1200 scripts/accept-warehouse` na porta 38186. A segunda opção já inclui a primeira.

### Replanejar após o aceite

Em Transporte → Ocorrências → Equipe de socorro, consulte Entregas restantes. Identifique o fuso exibido no campo de partida. Indique uma saída futura com tempo para a segunda revisão, o atendimento e eventual retorno antes do fim da reserva. Informe uma justificativa e escolha Propor plano de entrega.

Outro operador deve conferir horários no fuso da base, volumes, caminhos, distância e custo da missão antes de aprovar. Recuse a proposta se a saída já passou ou se a programação se tornou inviável. Registre a razão para permitir nova proposta. A revisão aprovada é consultável no portal do substituto. Confira também o histórico original e o saldo. Mantenha a pane aberta enquanto houver impedimentos.

O circuito em clone limpo usa `ATLAS_RECOVERY_GATE=1 timeout 1200 scripts/accept-warehouse` na porta 38187. A variante inclui a transferência e a persistência do plano. A execução pelo substituto tem um circuito separado na V48.

Após a aprovação, execute `scripts/check-recovery` no contexto da pilha de teste com a missão. A consulta é somente leitura e recalcula o custo da missão, vias, tempo por trecho, janelas, serviço, número de volumes, sequência e retorno previsto. A saída inclui a duração total desde a partida da equipe de socorro. A duração depende do tempo de espera observado. O script recusa uma base sem nenhum plano aprovado. O circuito com ATLAS_RECOVERY_GATE inclui a conferência após o reinício desde ad12519.

### Registrar a execução da entrega de socorro

1. Com o motorista substituto, consulte o plano aprovado. Verifique o ponto, a sequência e o horário de partida. Registre a saída no encontro. Se a janela já venceu, mantenha os volumes com o titular e contate a equipe de transporte.
2. Confirme a chegada ao destino efetivo e registre o início do atendimento. O relógio do banco limita cada etapa. No laboratório, a posição é declaratória.
3. Após o atendimento, confira os volumes da parada e leia as etiquetas originais. Informe um comprovante sintético único, uma nota e a confirmação do recebimento. Verifique o pedido e o total pendente. Não gere outro despacho.
4. Repita a operação nas demais visitas. Se houver retorno previsto, aguarde a chegada efetiva à base para concluir a rota. Confira os atos em Transporte → Ocorrências → Equipe de socorro. O encerramento da rota não libera a frota nem comprova o reparo.
5. Para reproduzir em clone limpo, use `ATLAS_RECOVERY_EXECUTION_GATE=1 timeout 1350 scripts/accept-warehouse` na porta 38188. Para verificar a regressão da entrega parcial em outro clone use `ATLAS_RETIME_GATE=1 timeout 1300 scripts/accept-warehouse`. Não reutilize um estoque já despachado para iniciar um novo teste.

### Conferir o retorno do socorro

Em Transporte → Ocorrências, abra a pane do veículo original. Expanda Equipe de socorro e consulte a última revisão aprovada. Confira o registro de retorno do motorista, o veículo vazio na base e os recibos. Com o papel de transporte ou administração, preencha Registro da conferência e confirme a presença de ambos. Escolha Liberar equipe de socorro. Confira o horário da liberação no painel e no portal do motorista e volte à Frota para consultar a escala. Um intervalo fora do turno, uma pausa ou uma manutenção ainda podem impedir a disponibilidade.

Sem trecho de retorno à base, o formulário fica indisponível. Se a equipe não chegou, não confirme. Preserve a ocorrência, inclusive após a liberação dos substitutos. O veículo original ainda requer reparo e retorno. Na V49 o circuito ATLAS_RECOVERY_EXECUTION_GATE também executa a conferência e relê a agenda após outro reinício.

### Reparo no encontro e volta do veículo original

1. Confira a entrega dos volumes e a recepção da equipe de socorro. Se o veículo original foi reparado no encontro, abra a pane em Transporte → Ocorrências e informe a ordem sintética e o motivo. Escolha Propor reparo em campo. Outra pessoa com acesso de escrita à mesma unidade deve avaliar a evidência e aprovar ou recusar a proposta.
2. No portal do motorista original, confira veículo, ponto e base. Examine o percurso de volta. Verifique o estado do veículo antes de registrar a saída vazio. Se faltar caminho ou se a escala não permitir o deslocamento, mantenha o bloqueio e contate o transporte.
3. No destino, confirme a chegada à base. A duração mínima depende dos arcos do caminho de volta. Aguarde a conferência. No painel da unidade, expanda Equipe de socorro dentro da pane e confira o motorista e o veículo originais. Registre o recebimento.
4. Confira a ocorrência em Resolvidas, os horários no portal e a agenda dos dois recursos. A viagem permanece encerrada por falha. Preserve o histórico de entrega e o saldo do despacho.
5. Para executar desde a produção em um clone novo, use `ATLAS_FIELD_RETURN_GATE=1 timeout 1650 scripts/accept-warehouse`. O teste usa a porta 38189. Cada execução precisa de uma nova base sintética.

### Pane durante a inspeção de saída

1. Em Transporte → Rotas → Viagens da base, selecione a viagem planejada ou aprovada. Confira o veículo, a base e as outras viagens desse veículo. Use Registrar pane antes do despacho somente se o veículo estiver na base e a carga ainda não tiver saído. Após o despacho, registre a pane pelo portal do motorista.
2. Informe o motivo, confirme a presença física e bloqueie o veículo. A operação cancela também os outros vínculos de viagem em planejamento ou aprovados do veículo. Em caso de conflito, consulte a viagem e a fila antes de repetir. Preserve os lacres e a reserva.
3. Em Ocorrências → Em aberto, confira cada viagem cancelada e a quantidade de volumes. Para cada viagem, calcule uma rota com outro veículo disponível e as visitas originais. Faça o cálculo antes de vincular a carga. Em Cargas, vincule as visitas ao veículo escolhido e confira o arranjo completo. Volte a Rotas para planejar. Se não houver capacidade, turno ou janela, preserve a pendência. Se algum volume tiver sido reaberto, encaminhe a divergência à conferência do armazém.
4. Outra pessoa deve conferir a referência à viagem original em Viagens da base, o turno, o novo veículo e os volumes. A aprovação da viagem substituta mantém o veículo original bloqueado. A baixa só ocorre no despacho.
5. Para liberar o veículo após o reparo, registre a ordem sintética em Ocorrências e solicite a revisão por outra pessoa. Uma proposta recusada exige nova revisão. Confira a situação em Resolvidas após a aprovação do reparo e da viagem substituta. Se houver várias viagens, confira cada uma. Havendo pane também na substituta, prossiga na ocorrência indicada pela referência Nova pane. Cada ordem de serviço libera somente o veículo correspondente.
6. Em clone limpo, use `ATLAS_DEPOT_FAULT_GATE=1 timeout 1250 scripts/accept-warehouse` na porta 38190. Mantenha os demais seletores de cenário desativados. A [decisão de arquitetura](../adr/064-depot-fault.md) detalha os casos de bloqueio.
