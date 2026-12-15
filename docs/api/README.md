# API local

Contrato [OpenAPI](../../packages/contracts/openapi/core.json) e [eventos](../../packages/contracts/events/). Gerar de novo com make contracts após atualizar o serviço. make test-contract compara o OpenAPI ao core ativo, recompila os tipos da SPA e verifica os schemas Pydantic.

A sessão da SPA fornece o bearer token. GET /api/v1/memberships retorna vínculos da identidade. Usar um tenantId autorizado como X-Tenant-ID em consultas e comandos. POST /api/v1/jobs/smoke requer também Idempotency-Key UUID e Content-Type application/json.

```json
{"massesG":[1200,99,1001]}
```

HTTP 202 fornece o ID. GET /api/v1/jobs/{id} consulta a execução. GET /api/v1/jobs?page=0 retorna os 20 últimos registros da organização por página. Estados do diagnóstico QUEUED, SUCCEEDED ou FAILED. O campo totalG só tem valor após sucesso. Um comando repetido com outra carga recebe 409. Sem bearer, testar com `curl -i http://localhost:8180/api/v1/memberships` e esperar 401.
