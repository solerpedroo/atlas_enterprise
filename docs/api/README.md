# API local

Contrato [OpenAPI](../../packages/contracts/openapi/core.json) e [eventos](../../packages/contracts/events/). Gerar de novo com make contracts após atualizar o serviço. make test-contract compara o OpenAPI ao core ativo, recompila os tipos da SPA e verifica os schemas Pydantic.

A sessão da SPA fornece o bearer token. GET /api/v1/memberships retorna vínculos da identidade. Usar um tenantId autorizado como X-Tenant-ID em consultas e comandos. POST /api/v1/jobs/smoke requer também Idempotency-Key UUID e Content-Type application/json.

```json
{"massesG":[1200,99,1001]}
```

HTTP 202 fornece o ID. GET /api/v1/jobs/{id} consulta a execução. GET /api/v1/jobs?page=0 retorna os 20 últimos registros da organização por página. Estados do diagnóstico QUEUED, SUCCEEDED ou FAILED. O campo totalG só tem valor após sucesso. Um comando repetido com outra carga recebe 409. Sem bearer, testar com `curl -i http://localhost:8180/api/v1/memberships` e esperar 401.

## Dados mestres e estoque

Todas as rotas abaixo usam /api/v1, bearer e X-Tenant-ID. Incluir Idempotency-Key UUID em cada POST, inclusive na prévia. Repetir o mesmo corpo sob a mesma chave quando a resposta de um comando se perder. Uma página de catálogo ou estoque tem 50 registros. O histórico de contagens tem 20.

- GET e POST /sites e /products. O cadastro de unidade cria a posição MAIN e concede acesso ao autor. Modelo de produtos em [produtos.csv](../../apps/web/public/produtos.csv).
- POST /products/import?dryRun=true aceita um JSON com o texto no campo csv. Limite UTF-8 de 128 KiB e 500 registros. Prévia retorna issues por registro lógico, incluindo cabeçalho no índice. Aplicar com dryRun=false e verificar applied. Se um SKU já existir no momento do commit, o conflito aborta o lote. GET /products/export?page=0 exporta a página com proteção de fórmulas.
- GET /inventory/balances?siteId=UUID e /inventory/movements?siteId=UUID&stockId=UUID. GET /inventory/stream?siteId=UUID exige os mesmos cabeçalhos. Não colocar tokens na URL. A conexão é renovada a cada 55 segundos, ou antes se o JWT expirar. Acesso revalidado durante a leitura.
- POST /inventory/receipts cria novo lote, /inventory/inspections bloqueia ou libera, /reservations reserva por SKU, /reservations/{id}/release libera com motivo, /inventory/transfers registra saída e /inventory/transfers/{id}/arrive registra uma parcela recebida. Inspeção e saída exigem version atual.
- POST /inventory/counts congela saldo e versão, /inventory/counts/{id}/observe registra medição e /inventory/counts/{id}/reconcile decide a reconciliação. GET /audit lista os eventos administrativos por organização.

## Operação comercial

A mesma autenticação e chave de comando se aplicam. Ações sobre um documento recebem a versão lida no detalhe e o motivo. Listas paginadas começam em page=0 e devolvem até 50 itens.

- GET e POST /orders consultam e criam rascunhos. GET /orders/{id} devolve order, lines e timeline em uma leitura. POST nos sufixos /confirm, /allocate e /cancel confirma, tenta alocar uma falta e cancela antes do despacho. O portal recebe campos internos nulos.
- GET /offers permite filtros productId, price, lead e quality. Os três pesos são inteiros de 0 a 100 e precisam somar mais de zero. POST /offers acrescenta uma revisão a partir de previousRevision. GET /offers/history exige supplierId e productId.
- POST /purchases solicita a compra. GET /purchases e /purchases/{id} mostram situação, documentos e risco. POST nos sufixos /approve, /order e /cancel indica a transição. /receipts exige documento, quantidade, lote, local e validade quando aplicável. /returns referencia entryId e informa se a origem está bloqueada. /delays informa expectedOn posterior. GET /orders e /purchases aceitam id opcional.
- GET /demand exige siteId e productId. Janela, histórico e horizonte em dias usam window, history e horizon. POST /demand acrescenta uma medição OBSERVED ou um plano PLAN com day, quantity, reason, version e os mesmos identificadores. Primeira versão enviada igual a zero. Um WAPE de 0,75 equivale a 75%.

Ver os [perfis de acesso](../architecture/security.md), as [regras de compras](../adr/015-procurement.md) e a [política de previsão](../adr/016-demand.md).

## Produção

GET /api/v1/manufacturing/boms recebe siteId, productId e page a partir de zero. Devolve hoje no fuso da fábrica, última versão e linhas de até dez versões em ordem decrescente. O campo currentVersion identifica a revisão vigente, que pode diferir da última. ADMIN, PLANNER e AUDITOR precisam de escopo na fábrica.

POST na mesma rota exige ADMIN, X-Tenant-ID e Idempotency-Key. Enviar siteId, productId, uom, version observada (zero na criação), effectiveFrom, yieldBps, reason e lines com componentId, quantity e uom. Resposta com o id da versão. Tipos inválidos retornam 400, escopo ausente 404, versão obsoleta 409 e ciclo ou unidade divergente 422. [Política de vigência](../adr/017-materials.md).

## MRP e suprimentos

POST /api/v1/manufacturing/runs recebe siteId, productId, horizon e reason. Retorna 202 com o identificador e o hash do cálculo. GET na mesma rota filtra por siteId e productId com paginação a partir de zero. GET /api/v1/manufacturing/runs/{id} devolve o estado e, ao concluir, a projeção detalhada por período. Só o solicitante autorizado acessa a execução. Ver [ADR 018](../adr/018-mrp.md).

POST /api/v1/manufacturing/runs/{id}/needs recebe sku, day contado a partir de zero e reason. GET na mesma rota recupera os itens encaminhados. GET /api/v1/purchases/needs?page=0 retorna até 20 necessidades com permissão na fábrica e indicador stale. POST /api/v1/purchases/from-need recebe needId, offerId, dueOn e reason. A resposta traz o ID da compra em DRAFT. GET /api/v1/purchases/{id} apresenta runId e needId na compra vinculada.

Todos os comandos exigem X-Tenant-ID, autenticação e Idempotency-Key. O Core recusa projeção obsoleta com 409, data posterior ao limite ou produto divergente com 422, item já retirado da fila ou fora do escopo com 404 e papel sem autorização com 403. A repetição da chave original com o mesmo conteúdo pelo mesmo usuário retorna a compra criada. Ver [ADR 019](../adr/019-material-purchasing.md).

## Armazém

Todas as rotas abaixo são relativas a `/api/v1/warehouse/` e exigem autenticação, `X-Tenant-ID` e acesso à unidade. Informe `siteId` na consulta de leitura ou no corpo do comando. Envie `Idempotency-Key` como UUID por intenção e reutilize o valor ao repetir a mesma requisição. Confira os campos e limites do [OpenAPI](../../packages/contracts/openapi/core.json).

| Etapa | Leitura GET | Comando POST |
|---|---|---|
| Planta e lotes | `layout`, `places/{id}` | `floor`, `places` |
| Endereçamento | `putaway`, `putaway/{id}` | `putaway/{id}` com versão do saldo e da proposta e revisão da planta |
| Separação | `picking/sources`, `picking`, `picking/{id}`, `picking/{run}/tasks` | `picking` responde 202. Após o cálculo, `picking/{run}/start` usa o hash da entrada. Confirme por `picking/{run}/tasks/{id}` |
| Embalagem | `packages/sources`, `packages`, `packages/{id}` | `packages`, `packages/{id}/reopen` |
| Docas | `docks/orders`, `docks/slots`, `docks/visits`, `docks/visits/{id}` | `docks/slots`, `docks/visits`, `docks/visits/{id}/verify` e sufixo `/{id}/cancel` em slots ou visits |

O GET de `report` aceita `hours` de 1 a 744 (padrão 24) e `differencesPage` e `overduePage` de 0 a 10.000 (padrão 0). Cada lista retorna até 50 linhas. O instante `totals.asOf` identifica a referência do relatório. Calcule as razões conforme a [ADR 035](../adr/035-warehouse-report.md).

Uma versão vencida ou disputa de recurso pode produzir 409. Releia o agregado e revise a intenção antes de emitir novo comando. O [ensaio integrado](../../apps/web/e2e/warehouse-gate.spec.ts) exemplifica coleta, repetição idempotente, genealogia, agenda e conferência de dois volumes.

## Transporte e arranjo de volumes

No prefixo `/api/v1/transport`, consulte `fleet` e a agenda conforme a [ADR 036](../adr/036-fleet.md). Acesse `GET loads/candidates?siteId=…` para as visitas conferidas. Envie `siteId`, `vehicleId`, `vehicleVersion`, `visitIds` e `reason` para `POST loads/check` (consulta) e `POST loads` (reserva exclusiva). O histórico fica em `GET loads?siteId=…`, com detalhe por ID. Para cancelar, envie base, versão e motivo para `POST loads/{id}/cancel`.

Com `X-Tenant-ID` e autenticação, envie `POST loads/{id}/packing` com `siteId`, `version`, `destinations` na ordem de descarga e `reason`. Os opcionais `doorWidthMm`, `doorHeightMm` e `zoneLimitG` reduzem os limites do ensaio. Todos os comandos que gravam exigem `Idempotency-Key` UUID. HTTP 200 devolve o identificador da execução. Uma repetição com o mesmo conteúdo recupera o mesmo ID. Reutilização da chave com parâmetros diferentes ou revisão obsoleta retorna 409. Parâmetros físicos além do veículo ou destinos inconsistentes retornam 422. O teto de oito pendências por organização retorna 429.

Use GET no mesmo caminho com `siteId` e `page` (a partir de zero, até 50 por página). Acrescente `/{runId}` ao caminho antes da consulta para ler o modelo congelado, a sequência de destinos, o estado e as alternativas. `QUEUED` ainda não contém um plano. `PARTIAL` traz as omissões. `TIMED_OUT` não autoriza aplicação. `SUCCEEDED` confirma validação geométrica do conjunto. `current=false` identifica perda de vigência da carga. Veja [ADR 040](../adr/040-cargo-jobs.md) e [amostras sintéticas verificadas](../evidence/wave-05/kit-b27004f.json).

## Propostas de rota

Use `POST /api/v1/transport/routes` com autorização ADMIN ou TRANSPORT da base, organização e chave de idempotência. O corpo RouteCommand contém siteId, pairs (veículo e motorista com versões, shiftId e returnToDepot), deliveries (visitId, version, deliveryDay local, loadingS e unloadingS), closed (pares dirigidos source e target), timeLimitMs entre 100 e 30000 e reason. A lista de bloqueios pode ser vazia. A resposta 200 identifica a execução assíncrona. Recurso obsoleto ou chave divergente gera 409, seleção inválida 422, excesso de pendências 429.

A V41 aceita `depotId` opcional em cada item de `pairs` e `deliveries`. Sem o campo, a origem é `siteId`. As duas listas devem cobrir as mesmas origens, incluindo a inicial. Uma dupla ou visita associada à unidade errada gera 409. O grafo MICRO admite FAB-01 e CD-01. O grafo CAMPUS não inclui CD-01.

Leitura também para PLANNER e AUDITOR. A [ADR 054](../adr/054-regional-routes.md) exige acesso a todas as origens. Uma concessão parcial exclui o cálculo do histórico e resulta em 404 no detalhe. A consulta pode partir de qualquer unidade participante. `GET /api/v1/transport/routes?siteId=…&page=0` lista até 50 por página. `GET /api/v1/transport/routes/{id}?siteId=…` retorna run, input e result. Consulte enquanto QUEUED. Converta os segundos relativos em horários somando a run.origin. Resultados PARTIAL e TIMED_OUT exigem revisão das omissões. Veja [ADR 042](../adr/042-route-runs.md) e [exemplos com e sem bloqueio](../evidence/wave-05/routes-85cecbf.json).

## Viagens

No mesmo escopo de autorização de rotas, `POST /api/v1/transport/trips` recebe siteId, runId de rota, alternative (BASELINE ou OR_TOOLS), loadId, cargoId do arranjo e reason. Cada comando usa Idempotency-Key UUID. O Core escolhe o trajeto do veículo da carga dentro da alternativa informada. Retorna o ID da viagem PLANNED na versão 1. Para consultar use `GET /api/v1/transport/trips?siteId=…&page=0` ou `GET /api/v1/transport/trips/{id}?siteId=…` para incluir as paradas na sequência.

Use `POST /api/v1/transport/trips/{id}/approve` ou `POST /api/v1/transport/trips/{id}/cancel` com siteId, version e reason. A aprovação reserva os dois recursos. Consultas de disponibilidade da frota retornam ASSIGNED para sobreposição. Uma decisão obsoleta, um arranjo parcial, uma visita incompatível ou uma reserva conflitante gera 409. Leia a [ADR 043](../adr/043-trip-approval.md) antes de cancelar a carga associada.

## Confirmar despacho doméstico

Use `POST /api/v1/transport/trips/{id}/dispatch` com a mesma autorização de escrita, organização e chave de idempotência das decisões. Informe siteId, version da viagem APPROVED e reason. O Core rejeita a coleta antecipada, fora da janela, com cadastro incompatível, saldo divergente ou recurso indisponível (409). A resposta 200 identifica a viagem. Consulte o detalhe para ler o estado DISPATCHED e dispatchedAt. O pedido em FULFILLING e a carga SHIPPED não admitem cancelamento simples. [ADR 044](../adr/044-domestic-dispatch.md).

## Motorista

Somente DRIVER com organização ativa. `GET /api/v1/driver/trips?page=0` lista até 20 viagens atribuídas por página (0 a 10000). `GET /api/v1/driver/trips/{id}` retorna roteiro e até 50 registros recentes. Acesso de outra função ou organização sem vínculo retorna 403. Viagem desconhecida ou de outro motorista retorna 404.

Após despacho, `POST /api/v1/driver/trips/{id}/reports` exige Idempotency-Key UUID, version da viagem, kind (CUSTODY, DELAY, ROAD_CLOSED ou BREAKDOWN) e reason de 1 a 200 caracteres. Retorna o ID do registro. Versão divergente, repetição da custódia por nova chave ou mudança de conteúdo com chave usada retornam 409. [ADR 045](../adr/045-driver-portal.md).

## Etapas e entrega

Em `POST /api/v1/transport/routes`, network aceita MICRO (padrão) ou CAMPUS. Destinos e base devem corresponder aos nós da rede. Consulte o grafo gravado na entrada da proposta.

`POST /api/v1/driver/trips/{id}/execution` exige o motorista titular, X-Tenant-ID e Idempotency-Key UUID. Envie version, reason, action e units. Use seq da próxima entrega em ARRIVE, SERVICE, FAIL e DELIVER. Omita seq em DEPART e COMPLETE. Use units vazio fora de DELIVER. Na entrega, envie IDs distintos de volumes recebidos e proof fictício iniciado por POD- seguido de 4 a 60 letras maiúsculas, números ou hífens. Exemplo de corpo para uma entrega parcial com volume sintético

```json
{"version":8,"action":"DELIVER","seq":2,"reason":"Primeiro volume conferido","proof":"POD-0001","units":["00000000-0000-4000-8000-000000000001"]}
```

O retorno identifica a etapa. Formato inválido retorna 400. Uma versão desatualizada, janela inválida, quantidade indevida ou conflito de sequência retorna 409. Consulte execution.history e execution.parcels no detalhe da viagem. A linha do pedido inclui delivered. [ADR 046](../adr/046-trip-execution.md).

## Telemetria simulada de uma viagem

`GET /api/v1/transport/trips/{id}/telemetry?siteId={base}&page=0` traz segmentos iniciados, availableS e 50 posições por página em ordem de sequência decrescente. Leitura para ADMIN, TRANSPORT, PLANNER e AUDITOR autorizados na base.

`POST /api/v1/transport/trips/{id}/telemetry` exige ADMIN ou TRANSPORT com acesso à base e Idempotency-Key. Envie siteId, leg, elapsedS e reason. Use a sequência de destino do trecho e um deslocamento inteiro entre zero e availableS. A chave identifica o comando e a combinação viagem e sequência identifica a posição. O Core calcula longitude, latitude, sampledAt, receivedAt, delayed e outOfOrder. Referência na [ADR 047](../adr/047-simulated-telemetry.md).

### Desempenho de transporte

- GET `/api/v1/transport/performance?siteId=UUID&days=7` fornece janela, viagens e serviço segundo a [ADR 048](../adr/048-transport-indicators.md). Intervalos entre 1 e 90 dias. Acesso da base para administração, transporte, planejamento e auditoria.
- GET `/api/v1/transport/trips/{id}/expenses?siteId=UUID&page=0` lista até 50 lançamentos em ordem decrescente.
- POST `/api/v1/transport/trips/{id}/expenses` exige transporte ou administração, organização, chave idempotente e corpo com siteId, category, document, amountCents e reason. Categorias FREIGHT, FUEL, TOLL, PARKING e OTHER. Use um documento como EXP-0001 por lançamento. Repetir a mesma chave e o mesmo corpo recupera o recibo. Outra chave para o mesmo documento resulta em 409.

### Ocorrências de transporte

GET `/api/v1/transport/incidents?siteId=UUID&resolved=false&page=0` consulta a fila da base ou as ocorrências resolvidas. O detalhe traz a última decisão, a revisão e a indicação de autoria. POST `/api/v1/transport/incidents/{id}/reviews` exige chave idempotente, organização, siteId, revision atual, decision, evidence e reason. Use PROPOSE para propor a liberação, APPROVE ou REJECT para decidir com outra conta autorizada. Consultar a [ADR 049](../adr/049-incident-review.md).

### Janela e mapa de viagem

Em `GET /api/v1/transport/trips/{id}?siteId=…` o Core retorna `dispatchWindow.startsAt` e `dispatchWindow.endsAt` em instantes ISO. Aplicar início inclusivo e fim exclusivo. Início igual ou posterior ao fim indica ausência de horário comum. A formação de carga informa `WINDOW` na prévia e recusa com 422 períodos sem interseção. O planejamento rejeita com 409 uma combinação sem intervalo efetivo. O despacho antecipado ou tardio continua retornando 409. Ver [ADR 051](../adr/051-dispatch-window.md).

A Central da rede lê o detalhe da viagem, a proposta identificada por `runId`, a carga identificada por `loadId` e a telemetria da mesma base. Para destacar uma remessa, cruzar `units[].visitId` e `units[].orderId` da carga com `stops[].visitId` da viagem e `shipmentId` da alternativa escolhida. A linha do pedido termina na entrega, mesmo quando o veículo retorna à base. Ver [ADR 050](../adr/050-network-center.md).

### Horários e falha de viagem

Em `/api/v1/transport/trips/{id}`, os comandos abaixo exigem X-Tenant-ID, Idempotency-Key e perfil TRANSPORT ou ADMIN habilitado na base. Repetir o corpo original e a chave após interrupção. Em conflito, consultar a viagem antes de emitir outra decisão.

- `GET /schedule?siteId=…` lista revisões em ordem decrescente, com o fim acumulado da viagem. A lista vazia indica revisão zero.
- `POST /schedule` recebe siteId, tripVersion, revision atual, seq da próxima entrega, waitS de 1 a 86400 e reason de até 200 caracteres. O recibo identifica a revisão. Consultar o detalhe da viagem para ler os horários vigentes. A versão de execução permanece a mesma.
- `GET /failure/roads?siteId=…` lista source e target do trecho iniciado. O sentido distingue ida e volta.
- `POST /failure` recebe siteId, version da viagem, reason, skipped com sequências inteiras e retained com UUIDs dos volumes sem comprovante. Listas exatas e sem duplicações. Para a reatribuição, envie reportId do relato em aberto. ROAD_CLOSED exige também blockedFrom e blockedTo do trecho iniciado. Em BREAKDOWN e DELAY omita os dois pontos. O recibo identifica a viagem. O detalhe traz execution.failure com motivo, instante e contagens, além de execution.parcels com as identidades. A autorização não altera o saldo de estoque.

Ver [horários](../adr/055-trip-schedule.md) e [custódia](../adr/056-trip-failure.md).

### Equipe de socorro

Em `GET /api/v1/transport/incidents/{id}/rescue?siteId=…`, use o identificador do relato com recoveryCause verdadeiro para consultar as decisões mais recentes primeiro. O campo ownReview identifica o autor da revisão consultada. A lista vazia equivale a revisão zero.

O `POST /api/v1/transport/incidents/{id}/rescue` requer X-Tenant-ID e Idempotency-Key. Envie siteId, revision atual, decision, vehicleId, driverId, startsAt, endsAt e reason. Os instantes são ISO com fuso, com precisão de até microssegundos. Use PROPOSE para propor. Outra pessoa autorizada envia APPROVE ou REJECT com os mesmos recursos e intervalo, a nova revisão e sua justificativa. Um conflito de agenda impede aprovação. Apenas APPROVE reserva o intervalo. A revisão, a ocorrência e a custódia têm históricos distintos. Consulte a [ADR 057](../adr/057-rescue-assignment.md).

### Deslocamento e custódia do socorro

Use X-Tenant-ID e, nos comandos, Idempotency-Key UUID. A chave identifica a requisição inteira. Reenvie o mesmo corpo para recuperar o recibo. Uma chave nova para uma etapa já concluída provoca conflito.

- `GET /api/v1/driver/rescues?page=0` lista até 20 missões próprias, com paginação a partir de zero. O motorista original recebe os pontos admissíveis antes da escolha. Após a chegada, custody contém o total de volumes, posições em milímetros e horários da conferência e do aceite.
- `GET /api/v1/transport/incidents/{id}/mission?siteId=…` consulta a missão por ocorrência na base autorizada.
- `POST /api/v1/driver/rescues/{reviewId}/steps` recebe action, point e reason. O motorista original informa LOCATE. O substituto usa DEPART e ARRIVE com o mesmo ponto. O banco registra os horários.
- `POST /api/v1/driver/rescues/{reviewId}/handover` recebe action, labels e reason. O titular envia OFFER e o substituto envia ACCEPT com as etiquetas físicas completas da doca. Cada lista admite de 1 a 200 códigos únicos no formato ATLAS-HU-uuid-Vn. A ordem de leitura pode diferir entre motoristas.

Use o reviewId da reserva aprovada nos dois comandos e informe um motivo não vazio de até 200 caracteres. Códigos repetidos ou malformados retornam 400. A troca de papéis retorna 403. Uma missão fora do escopo do motorista retorna 404. Ação fora de ordem, divergência de manifesto ou chegada antecipada retornam 409. Consulte as ADRs [058](../adr/058-rescue-travel.md) e [059](../adr/059-rescue-handover.md).

### Entregas restantes após o transbordo

- `GET /api/v1/transport/rescues/{reviewId}/plans?siteId=…&page=0` consulta as revisões mais recentes primeiro. Cada página contém até dez atos, do índice 0 ao 9. O identificador é o da reserva aprovada.
- `POST /api/v1/transport/rescues/{reviewId}/plans` exige X-Tenant-ID, Idempotency-Key e um corpo com siteId, revision, decision, departure e reason. A primeira proposta usa revision 0, PROPOSE e partida futura com fuso. A resposta é o recibo do comando. Consulte o histórico para obter o plano calculado. A outra pessoa envia APPROVE ou REJECT com a revisão atual e a mesma partida. A aprovação refaz o cálculo e exige igualdade.
- `GET /api/v1/driver/rescues/{reviewId}/plan` é exclusivo do substituto com custódia aceita. O campo approved contém o plano somente após aprovação. Uma consulta pelo motorista original retorna 404.

O plano usa instantes absolutos, distâncias em metros, durações em segundos e custo em centavos. O campo meters soma os trechos restantes, inclusive a volta à base em todo novo plano de socorro. A restrição de via é aplicada ao sentido declarado no encerramento. Ver [ADR 065](../adr/065-incident-detour.md). missionMeters inclui a ida do socorro. Em conflito de agenda, revisão, custódia ou itinerário, atualize o histórico. Uma divergência de coordenadas exige revisão do cadastro. Ver [ADR 060](../adr/060-recovery-route.md).

### Execução da entrega pela equipe de socorro

Use o reviewId da reserva aprovada e X-Tenant-ID. O campo planId retornado pela consulta é o identificador da aprovação da rota. A versão da execução é independente das revisões da proposta e da versão da viagem encerrada.

- `GET /api/v1/driver/rescues/{reviewId}/execution` consulta o próximo ato, o horário mínimo earliest, a parada seq, o total packages da próxima parada, os volumes pendentes outstanding e o histórico mais recente primeiro. Somente o motorista substituto atribuído tem acesso.
- `GET /api/v1/transport/rescues/{reviewId}/execution?siteId=…` consulta o mesmo histórico na base autorizada.
- `POST /api/v1/driver/rescues/{reviewId}/execution` exige Idempotency-Key UUID. Envie planId, version atual, action, reason e labels. O motivo deve conter de 1 a 200 caracteres.

| Ação | Campos adicionais | Condição |
| --- | --- | --- |
| DEPART | labels vazio, sem seq | Hora da partida aprovada e intervalo viável |
| ARRIVE | seq, labels vazio | Após a duração do trecho desde o último ato de partida ou entrega |
| SERVICE | seq, labels vazio | Após a chegada e a abertura do atendimento |
| REFUSED | seq, labels vazio, sem proof | Após a duração do serviço, sem entrega. Exige autorização para novo SERVICE na mesma parada |
| DELIVER | seq, labels e proof | Após a duração do serviço. Todas as etiquetas retidas da visita e comprovante fictício POD- seguido de 4 a 60 letras maiúsculas, dígitos ou hífens |
| COMPLETE | labels vazio, sem seq | Sem pendências e após o tempo mínimo de retorno, quando exigido |

Envie proof somente com DELIVER. Para repetir uma solicitação de resposta incerta, preserve corpo e chave. O recibo contém o identificador do ato. Após o sucesso, consulte a nova versão. Um corpo incompatível com a etapa ou etiquetas duplicadas retornam 400. Um papel sem permissão retorna 403. Uma missão de outro motorista retorna 404. Versão desatualizada, horários inválidos ou comprovante em conflito retornam 409. Ver [ADR 061](../adr/061-recovery-execution.md).

### Nova tentativa e prazo da equipe

As consultas de execução retornam o limite efetivo deadline, a necessidade de autorização retryRequired e permits em ordem decrescente. O transporte da base ou administrador envia `POST /api/v1/transport/rescues/{reviewId}/permits` com X-Tenant-ID e Idempotency-Key. Informe siteId, planId, version da execução, revision da última autorização ou zero, kind, endsAt em ISO com fuso e reason com até 200 caracteres.

- EXTEND exige prazo maior que o atual dentro do turno, sem pausa ou indisponibilidade. O limite total é de 24 horas desde o início da reserva. A janela do cliente permanece inalterada.
- RETRY exige o prazo atual sem alteração e uma tentativa frustrada pendente. Se necessário, prorrogue primeiro e releia a revisão. A autorização permite iniciar outro atendimento. O comprovante só é aceito após novo serviço.

Para autorizar o retorno do veículo original após o socorro de DELAY ou ROAD_CLOSED, envie a evidência sintética com prefixo RET- em vez de OS- nas revisões da ocorrência. O relato permanece aberto até a recepção. Ver [ADR 066](../adr/066-recovery-permit.md).

### Liberação do socorro na base

Após um COMPLETE com retorno previsto, o operador de transporte ou administrador da unidade pode enviar `POST /api/v1/transport/rescues/{reviewId}/release` com Idempotency-Key UUID. O corpo inclui siteId, completionId do ato COMPLETE e reason de 1 a 200 caracteres. O identificador de uma entrega não comprova o retorno. O banco rejeita divergências com 409. Uma chave nova não repete a liberação. Reutilize o mesmo corpo e chave em caso de resposta incerta.

As duas consultas de execução expõem releasedAt quando a equipe foi liberada. O histórico conserva as etapas e os comprovantes. O evento RescueReleased contém os identificadores da base, viagem, missão e conclusão. A liberação não altera a ocorrência original. Consulte a [ADR 062](../adr/062-rescue-release.md).

### Retorno do veículo avariado

Após a conferência da equipe substituta, a ocorrência de pane pode conter fieldReviewId. A unidade usa as mesmas revisões em `POST /api/v1/transport/incidents/{reportId}/reviews` para registrar uma ordem em campo. O autor da proposta não pode aprová-la. A ordem aprovada permite iniciar a volta e a ocorrência continua na fila aberta até a recepção do veículo.

O operador consulta fieldReturn em `GET /api/v1/transport/incidents/{reportId}/mission?siteId=…`. O motorista original usa `GET /api/v1/driver/rescues`. O objeto traz o código do veículo original, o identificador da aprovação repairId e os horários efetivos quando disponíveis. A rota de retorno, se viável, usa os arcos dirigidos do encontro até a base. O motorista substituto não recebe esses comandos.

- `POST /api/v1/driver/rescues/{reviewId}/field-return` recebe repairId, action igual a DEPART ou ARRIVE e reason. A chegada depende da duração da rota gravada na partida.
- `POST /api/v1/transport/rescues/{reviewId}/field-return` recebe siteId, repairId e reason. Registra a recepção após a chegada, fecha a ocorrência e retira o bloqueio de recuperação.

Em ambos envie Idempotency-Key UUID, o tenant ativo e uma justificativa de até 200 caracteres. O mesmo comando com a mesma chave recupera o recibo. Etapa fora de ordem, aprovação incorreta ou retorno antecipado resultam em 409. A [ADR 063](../adr/063-field-repair.md) descreve a responsabilidade pela conferência.

### Pane na base antes do despacho

O serviço usa o tenant e a unidade do transporte. ADMIN e TRANSPORT registram decisões. AUDITOR e PLANNER também podem consultar com acesso à unidade. Cada POST exige Idempotency-Key UUID e reason de 1 a 200 caracteres. Uma repetição idêntica recupera o recibo. Chave reutilizada para outro conteúdo ou versão obsoleta resulta em 409.

- `POST /api/v1/transport/depot-faults` recebe siteId, tripId, version da viagem, atBase igual a true e reason. Retorna o id da ocorrência. O bloqueio cancela na mesma transação as viagens PLANNED ou APPROVED do veículo e os vínculos de carga correspondentes. Viagem despachada ou em trânsito, recuperação ou socorro ativo impedem a operação.
- `GET /api/v1/transport/depot-faults?siteId=UUID&resolved=false&page=0` lista até 50 viagens afetadas por página. Cada linha contém faultId, tripId, priorState, packages, revision, decision e, quando houver, replacementId, substitute, replacementState. A viagem permanece em aberto até o reparo aprovado e a aprovação da substituta. O cancelamento comum da proposta reabre a pendência. Se o cancelamento ocorrer por outra pane, successorFaultId indica onde prosseguir com a reatribuição. Nesse caso, após o reparo anterior a primeira linha fica em Resolvidas.
- `POST /api/v1/transport/depot-faults/{faultId}/reviews` recebe siteId, revision atual (zero na primeira proposta), decision, evidence e reason. PROPOSE informa uma ordem sintética compatível com `OS-[A-Z0-9-]{4,57}`. APPROVE ou REJECT exige outro operador e a mesma evidência. A aprovação libera o bloqueio por pane e mantém os cancelamentos.
- `GET /api/v1/transport/trips/{id}?siteId=UUID` inclui reassignment com originalId, faultId e ownProposal na nova viagem. Use o fluxo normal de rotas, carga, arranjo e criação da viagem. A aprovação requer outra pessoa, o mesmo conjunto de volumes e visitas, outra execução de rota e outro veículo. Consulte a [ADR 064](../adr/064-depot-fault.md).
