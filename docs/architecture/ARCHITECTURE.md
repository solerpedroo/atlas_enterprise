# Arquitetura Consolidada — Atlas Enterprise 1.0

## C4 Nível 1 — Contexto

Operadores fictícios do laboratório (Admin, Planejador, Comprador, Supervisor, Armazém, Transporte, Motorista, Operador Portuário, Cliente e Auditor) acessam a SPA React via Nginx em `localhost`. A autenticação usa Keycloak (OIDC PKCE S256). Não há integrações fiscais, bancárias, aduaneiras ou telemetria GPS externas reais.

## C4 Nível 2 — Contêineres

```mermaid
flowchart LR
  User["Operadores (Browser / Mobile 390px)"] -->|HTTP localhost| Web["Nginx + SPA React/Three.js/MapLibre"]
  Web -->|OIDC PKCE S256| Auth["Keycloak"]
  Web -->|REST Bearer + SSE| Core["Atlas Core (Java 21 / Spring Modulith)"]
  Core -->|JWKS| Auth
  Auth --> IdentityDB[("PostgreSQL: identity")]
  Core -->|atlas_app / migrator| OpsDB[("PostgreSQL/PostGIS: atlas.operations (V1-V66)")]
  Core -->|Outbox -> atlas.request| Broker["RabbitMQ (DLQ atlas.dead)"]
  Broker -->|Consume| Engine["Atlas Engine (Python 3.12 / OR-Tools / SimPy)"]
  Engine -->|engine role only| ResultsDB[("PostgreSQL: results.engine_inbox")]
  Engine -->|atlas.*.result| Broker
  Broker -->|Validate + Commit| Core
```

## C4 Nível 3 — Módulos Spring Modulith (`services/core`)

Todos os módulos são verificados em CI por `ArchitectureTest` (zero ciclos de dependência):

- `identity` / `administration` / `audit`: OIDC JWT, `membership`, `site_grant`, `Journal` idempotente, `audit_entry` append-only.
- `network` / `inventory`: sites PostGIS, produtos, lanes, `stock` ledger append-only com reservas e SSE (`inventory_cursor`).
- `orders` / `procurement` / `demand`: pedidos `DOMESTIC`/`EXPORT`, ofertas versionadas, compras com aprovação separada, projeção de demanda.
- `manufacturing`: BOM versionada, MRP (`ALG-01`), programação CP-SAT (`ALG-02`), apontamento, inspeção, retrabalho, descarte e `FactoryScene` (`TWIN-02`).
- `warehouse`: layout 3D em mm, putaway, picking `ALG-06`, packing, docas e `WarehouseTwin` (`TWIN-03`).
- `transport`: frota, consolidação, packing 3D `ALG-05` (`TWIN-04`), roteamento VRPTW `ALG-04` (`TWIN-01`), despacho, portal do motorista, telemetria simulada e recuperação de incidentes.
- `port`: terminal, portão (`campus-3`), pátio 3D com `ALG-07-YARD`, cais CP-SAT `ALG-07`, encargos portuários, travessia marítima, liberação no destino (`DELIVERED`) e `PortTwin` (`TWIN-05`).
- `planning`: Estúdio de Planejamento Integrado (`ALG-03`/`ALG-09`), snapshot versionado, aprovação separada, aplicação atômica com revalidação `409 STALE`, replanejamento com freeze horizon e cancelamento real.
- `simulation`: Laboratório SimPy (`ALG-08`, `S00`–`S09`), tabelas isoladas `sim_*`, checkpoints/`seek`, comparação de réplicas pareadas, conversão para proposta pendente e `SimulationTheater` (`TWIN-06`).
- `finance` / `reporting`: tarifas versionadas, lançamentos append-only, `CostAllocator` maior-resto conservando centavos, fechamento/reabertura separada, Torre de Controle, alertas deduplicados e exportação CSV sanitizada/JSON.

## Fluxo Assíncrono (Outbox + Fencing + Validação Independente)

```mermaid
sequenceDiagram
  UI->>Core: POST /api/v1/planning/runs (Idempotency-Key)
  Core->>OpsDB: Grava planning_run (QUEUED) + domain_outbox (PlanningRequested)
  Core-->>UI: 202 Accepted (runId)
  Core->>Broker: Publica PlanningRequested (confirm)
  Broker->>Engine: Entrega mensagem
  Engine->>Engine: Calcula ALG-03/ALG-09 + Verificador Python
  Engine->>ResultsDB: Grava engine_inbox (idempotente)
  Engine->>Broker: Publica PlanningCalculated -> atlas.planning.result
  Broker->>Core: PlanningDelivery consome resultado
  Core->>Core: Fencing (descarta se CANCELLED/TIMED_OUT) + PlanningValidation Java
  Core->>OpsDB: Atualiza planning_run (READY) + domain_inbox + domain_outbox
```
