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
