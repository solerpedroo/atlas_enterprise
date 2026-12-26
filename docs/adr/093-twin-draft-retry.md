# ADR 093 · Repetição de salvamento do Scene Studio

Em 26/12/2026, duas requisições PUT concorrentes com a mesma chave retornaram 200 e 409. Interromper o caminho de volta do POST depois da gravação no banco deixou a tela sem confirmação. Uma nova tentativa de criação gerava outra chave.

## Decisão

O Core aceita Idempotency-Key também em PUT e utiliza o Journal existente. A autorização e o bloqueio do layout antecedem a consulta ao diário. A ação, organização, chave, ator, ID do layout e comando determinam se a resposta pode ser recuperada. A mutação de revisão, os vínculos, o evento e o registro de auditoria compartilham uma transação de até dez segundos. Se outra edição ou transição mudou o resultado, o cliente recebe 409. Clientes anteriores sem chave conservam o controle de revisão otimista.

O editor mantém em memória a chave da última tentativa sem confirmação, associada à organização, rota e carga exata. Reenviar sem modificar os dados recupera a resposta do Core. A interface suspende a edição durante o envio. O histórico separa gestos posteriores ao salvamento da revisão salva para que desfazer possa recuperá-la.

## Limites

A garantia de reenvio no navegador vale enquanto o editor continua montado e o comando permanece igual. Não persistimos a cena em armazenamento do navegador. Depois de recarregar, conferir a lista de layouts antes de criar novamente. O diário armazena a requisição de edição e aumenta o volume por comando. Medir custo e limites com layouts grandes. Aplicar e testar a estratégia nas demais transições e na criação de cenários antes do aceite INT-03.
