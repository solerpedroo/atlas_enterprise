# 046 · Execução doméstica e comprovantes

## Quantidades

O destinatário aceita volumes lacrados. Cada recebimento liga os IDs dos volumes a um comprovante fictício único na organização. A chave de delivery_unit impede que o mesmo volume seja entregue duas vezes, inclusive com nova chave de idempotência ou em outra viagem. A confirmação exige volumes da visita atual, expedidos na carga desta viagem, com itens. Uma parte da caixa não pode ser aceita isoladamente.

O Core bloqueia a viagem atribuída, depois a parada e o pedido. A quantidade entregue por linha é a soma das linhas embaladas nos volumes recebidos, através da tarefa e da reserva de origem. O total é confrontado com cada linha do pedido. O pedido só aceita um subconjunto se permitir atendimento parcial. Enquanto houver saldo a parada permanece em serviço e o pedido fica em PARTIALLY_DELIVERED. A etapa seguinte exibe apenas os volumes restantes. O despacho já realizou a baixa. Não há novo movimento de estoque nem nova reserva. A entrega final de todas as linhas grava DELIVERED, preservando os comprovantes anteriores.

## Relógio e sequência

A informação de execução vem do motorista vinculado. O banco fornece os instantes e o Core preserva o plano original. A saída exige custódia prévia, ausência de falha e fim previsto das coletas. Todas as coletas da base são confirmadas juntas na partida. A viagem entra em IN_TRANSIT. Apenas a primeira parada de entrega incompleta pode avançar. A chegada exige o tempo do trecho no grafo a partir da saída efetiva ou da entrega anterior. É um limite conservador do laboratório. O atendimento aguarda o horário planejado. Serviço e entrega revalidam endereço, dia e horário local. Exige-se a duração prevista do serviço uma vez por tentativa. A falha de atendimento conserva o motivo e os volumes recebidos. Uma nova tentativa no mesmo local exige nova chegada e novo serviço. Uma troca de destino exige outro fluxo.

O motorista confirma o fim do trajeto depois da última entrega e do tempo de retorno à base, se previsto. A agenda e a exclusividade de despacho se estendem à viagem em trânsito. Cada etapa confere o turno, a pausa e impedimentos do calendário. Se o turno expirar, a execução fica bloqueada até tratamento operacional. Uma ocorrência de falha do veículo impede avanço. Não há encerramento automático por atraso.

Cada etapa exige a versão atual e recebe uma versão consecutiva. Diário, etapa, pedido, comprovante e eventos compartilham a transação. A mesma chave com o mesmo corpo devolve o recibo original. Repetir um comprovante ou um volume com outra chave é conflito. O painel diferencia tempo previsto de fatos registrados. A leitura mostra as 100 etapas mais recentes.

## Circuito de aceitação

A rede regional micro continua como padrão. A opção CAMPUS usa a rede sintética campus-1, com portaria intermediária, 120 m de ida em 24 s e 120 m de volta em 28 s. A escolha explícita continua sujeita à conferência de coordenadas, grafo, capacidade, turno, janelas e solução. O ensaio em clone próprio reposiciona o destino fictício pelo cadastro antes da proposta. Aguarda o relógio real e usa uma rota sem retorno obrigatório. O cenário de pane roda em outra base, pois impede a partida.
