# 059 · Transferência dos volumes retidos

19/12/2026 · TMS-07 parcial · V46 · depende de [chegada registrada](058-rescue-travel.md)

## Decisão

O manifesto da missão deriva das unidades retidas no encerramento da viagem. Exige despacho efetivo, versão de saída igual à versão conferida na doca mais um, ausência de comprovante e posição no arranjo aprovado. A etiqueta física conserva o número da versão que foi lida na doca. Não há reimpressão com a versão interna de saída.

Usamos a mesma rotação, ordem, altura e profundidade do arranjo aprovado. Deslocamos o conjunto no eixo X pela metade inteira da diferença de larguras para centralizar a carga. O veículo substituto deve comportar o compartimento original, a capacidade de peso e a faixa térmica. O conjunto precisa preservar todos os apoios. Se faltar uma posição ou apoio, a transferência é recusada. Um rearranjo arbitrário exigirá nova validação física.

Na janela aprovada, o motorista original registra a oferta e o substituto aceita. Cada um informa todas as etiquetas e um motivo. O Core recusa repetições e ordena os códigos. O banco serializa os atos pela viagem, verifica a atribuição do usuário, os tempos, os dois conjuntos de etiquetas e exige atores distintos. Cada ato tem auditoria, idempotência, registro em rescue_handover e evento RescueHandoverRecorded sem a lista de códigos.

## Consequências

A oferta preserva o titular. O aceite muda a projeção rescue_custody dos volumes para a dupla substituta. A equipe original fica em recuperação e a substituta fica responsável pela carga. Preservamos o histórico da viagem, o saldo, a baixa SHIP e os comprovantes anteriores. A conferência é declarada pelos usuários. A entrega, o retorno e a liberação da frota dependem de etapas adicionais. A ocorrência continua visível.
