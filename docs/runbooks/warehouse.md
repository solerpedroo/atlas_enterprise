# Operação do armazém

Use dados sintéticos. Selecione a organização e a fábrica ou CD em Estoque. O operador precisa de vínculo com a unidade. Use janelas privadas distintas para estoque.demo e admin.demo.

1. Abra **Planta do armazém**. Procure o SKU e alterne entre planta, tabela e 3D. Selecione um endereço. Compare lote, quantidades, IDs e capacidade no inspetor. A planta mostra o nível escolhido. A tabela continua operável quando WebGL está indisponível.
2. Em **Endereçar recebimentos · MAIN**, escolha um lote liberado com saldo disponível. Confira a quantidade proposta e a compatibilidade de cada endereço. Informe a justificativa antes de aceitar ou recusar. Atualize a proposta se outra operação tiver alterado o saldo ou a planta.
3. Reserve o produto no rack. Em **Planejar separação por reserva**, selecione a reserva, o destino de pré-expedição e os limites da coleta. Examine percurso, distância e omissões antes de iniciar. A prévia da empilhadeira pode ser pausada e percorrida manualmente. A movimentação requer a conferência da tarefa.
4. Leia SKU, lote e quantidade na ordem das tarefas. Se faltar material, estoque.demo registra a quantidade encontrada e a contagem física de todo o lote na posição. Antes de aprovar o ajuste como admin.demo, confira a reserva a liberar e a diferença. Uma mudança interveniente invalida a contagem. Conte de novo antes de prosseguir.
5. Em **Embalagem e etiquetas**, informe quantidades, dimensões externas, orientação, fragilidade e limites do volume. Confira o peso com a tara. Lacre e consulte a rastreabilidade e o QR. A reabertura exige motivo e invalida a preparação associada.
6. Em **Docas e fila de carregamento**, abra uma janela com capacidade suficiente. Confira o fuso. Agende um pedido integralmente embalado e leia cada código uma vez. A última conferência deixa a preparação pronta. As unidades permanecem reservadas em pré-expedição. Retire uma preparação vencida da fila antes de reagendar.
7. Em **Indicadores do armazém**, escolha o período. Compare faltas aprovadas, contagens pendentes e invalidadas. A ocupação por zona e os atrasos mostram a situação atual. Consulte os [critérios de cálculo](../adr/035-warehouse-report.md).

## Diagnóstico local

Com a pilha ativa, execute `make doctor smoke` e `scripts/integration`. A reconciliação deve apresentar zero nas três colunas de diferença. Compare eventos publicados e recebidos. Se houver divergência, preserve os volumes e registre a revisão, unidade, lote e identificador de correlação. Evite editar saldos diretamente. Use o histórico de tarefas e a auditoria para localizar o comando.

O aceite com `scripts/accept-warehouse` recria os serviços com o mesmo banco e verifica o estado pela API antes de executar os demais casos do armazém. Os arquivos de estado em `.local` são exclusivos da execução. Não copie sessões, traces ou credenciais para as evidências.
