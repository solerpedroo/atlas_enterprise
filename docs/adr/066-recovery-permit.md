# 066 · Tentativa frustrada e prorrogação da equipe

20/12/2026 · V53 · Onda 5 · TMS-07

## Decisão

O substituto só registra REFUSED após chegada, início do atendimento e duração mínima do serviço. A razão é obrigatória. A recusa é um fato mesmo se o prazo já venceu. Não recebe etiquetas nem comprovante e não gera recebimento de volumes, crédito de estoque ou liberação dos recursos. A parada continua a mesma, com a quantidade pendente original. A versão do evento impede que uma requisição anterior de entrega seja aplicada mais tarde.

Um operador de transporte da base pode autorizar a repetição do atendimento no destino atual. RETRY consome a versão exata da tentativa frustrada. O motorista precisa iniciar o serviço de novo e esperar de novo a duração mínima. Os registros anteriores permanecem no histórico. A leitura dos dois portais usa a mesma projeção do Core.

EXTEND aumenta o fim da reserva da missão com plano aprovado, inclusive após vencimento, dentro do limite original de 24 h desde o início da reserva. Exige turno contínuo, sem pausas sobrepostas, e recursos disponíveis. O prazo efetivo deriva das autorizações imutáveis. A revisão de reserva mantém o valor histórico. A autorização não altera a janela de recebimento, o calendário do cliente ou o grafo. A execução revalida essas restrições e o tempo necessário para a volta. Quando o cliente já fechou, os volumes permanecem em custódia. Renegociar a janela do pedido ou devolver volumes ao estoque constitui uma decisão diferente.

As duas autorizações são serializadas na viagem, têm revisão própria, versão da execução e chave idempotente. Cada uma publica RecoveryAuthorized sem texto livre. Os motivos ficam no Core. Uma prorrogação não libera uma nova tentativa. O limite por plano é de 128 recusas e 256 autorizações. Com até 64 paradas, a sequência normal tem no máximo 194 atos. Cada recusa acrescenta dois, incluindo o novo serviço. Assim o histórico de 450 atos comporta todas as tentativas e a conclusão. Os limites impedem sequências ilimitadas e não apagam o histórico.

## Conferência

O ensaio ATLAS_RETRY_GATE aguarda o prazo do laboratório, recusa a partida, testa uma prorrogação incompatível com o turno e autoriza uma extensão válida. Verifica a recusa, o bloqueio de entrega, a revisão pelo transporte, a nova tentativa e a reconciliação pós-reinício. O resultado de cada execução é registrado separadamente.
