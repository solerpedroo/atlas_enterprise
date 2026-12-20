# 061 · Execução de entregas pelo substituto

20/12/2026 · V48 · TMS-07 em andamento · depende do [plano aprovado](060-recovery-route.md)

## Contexto

A viagem original já consumiu o estoque e ficou em FAILED com as paradas não atendidas e a relação de volumes retidos no momento da pane. Reabri-la mudaria a responsabilidade sobre os atos históricos. Um segundo despacho consumiria a mesma mercadoria duas vezes. O plano aprovado identifica quem pode executar a continuação e em qual ordem.

## Decisão

Cada passo fica em recovery_execution sob a decisão APPROVE, com versão própria, ator, motivo e horário do banco. A versão começa em zero antes de qualquer ato. Uma viagem com 64 paradas exige no máximo 194 registros. A partida do encontro exige a hora planejada. A chegada depende da partida ou entrega anterior mais o tempo dirigido da via. O início do atendimento exige chegada e hora de serviço. A entrega exige a duração mínima contada a partir do início real. A conclusão exige todos os volumes entregues e o tempo de retorno se previsto. A confirmação continua declaratória em rede sintética.

O Core limita a escrita ao substituto da missão no tenant ativo. Journal protege reenvios pela chave e pelo corpo. A transação trava a viagem, os recursos, as unidades de destino e o pedido afetado. Antes de aceitar um passo, o banco revalida a sequência, o intervalo da equipe e as interrupções. Recalcula a conclusão mais cedo possível das etapas restantes com as esperas já previstas. Exige as coordenadas da rede congelada, as janelas originais, o expediente vigente e tempo disponível para o retorno. Atraso que torne o restante inviável exige tratamento operacional. O operador pode consultar a execução na ocorrência. A autorização da viagem original não concede acesso ao substituto.

## Volume, comprovante e pedido

O motorista entrega o conjunto retido da parada. A lista contém as etiquetas da doca, sem repetições e com a versão original. O caminho doméstico continua aceitando entregas parciais de acordo com o pedido. A rota de socorro não fraciona novamente o conjunto de uma parada. Os dois caminhos usam a mesma chave primária em delivery_unit. Exatamente uma das referências execution_id ou recovery_id precisa existir. delivery_proof unifica a unicidade do código sintético por organização, inclusive para documentos históricos. O gatilho de inserção é o único escritor comum do índice e não concede edição à aplicação.

O saldo da linha é derivado dos volumes, da separação e das reservas originais por delivered_line. O serviço de conclusão do pedido é compartilhado, preserva o limite solicitado e publica o novo estado do pedido na mesma transação. Cada etapa gera RecoveryExecuted. O evento não leva código de comprovante, etiquetas ou motivo. Não se lança outro SHIP. A consulta distingue a retenção histórica do total ainda pendente.

## Consequências

A versão e os atos da viagem FAILED permanecem congelados. Após a última entrega a dupla substituta deixa de custodiar volumes e fica em recuperação. O tempo de retorno limita a conclusão e a pane original continua aberta. Nenhuma dessas etapas certifica reparo ou libera automaticamente a frota. A extensão de uma janela vencida, o tratamento de entrega frustrada no socorro e a liberação operacional são incrementos posteriores.
