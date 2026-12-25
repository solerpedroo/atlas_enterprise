# Threat Model (STRIDE) — Atlas Enterprise 1.0 (Lab)

- **Escopo:** API REST Core (`Spring Boot`), SPA (`React/Vite`), Gateway (`Nginx`), Identity (`Keycloak OIDC PKCE`), Broker (`RabbitMQ`), Worker (`Python Engine`), Storage (`PostgreSQL/PostGIS`, volume local `/var/lib/atlas`), SSE, importação/exportação CSV/JSON e isolamento multi-tenant.
- **Aviso:** Ambiente de laboratório local com dados exclusivamente fictícios. Não implica certificação regulatória, LGPD ou prontidão de produção na internet sem TLS/WAF/KMS externos.

## Matriz STRIDE por superfície

| Categoria | Ameaça | Controles implementados e verificados | Lacunas para produção real |
|---|---|---|---|
| **S — Spoofing** | Acesso sem token, token forjado ou roubo de sessão | OIDC Authorization Code + PKCE S256 (`directAccessGrantsEnabled=false`), validação de `issuer`, `audience` (`atlas-core`) e `exp` no Core; tokens em memória na SPA; HTTP `401` em endpoints sem JWT (`scripts/security-scan`). | TLS externo obrigatório fora de loopback, rotação automática de chaves/segredos em secret store externo. |
| **T — Tampering** | Mutação indevida de saldo, custos fechados, planos obsoletos ou escrita operacional pelo worker | Core Java como única autoridade; `engine` sem acesso ao banco `atlas` (isolado em `results`); `atlas_app` sem `UPDATE/DELETE` em `fin_cost_entry`, `audit_entry`, `fin_tariff`, `report_export`; triggers de bloqueio em `yard_slot` e `fin_cost_entry` fechado; `state_fingerprint` retornando `409 STALE` em planos obsoletos; validadores independentes em Python e Java. | Assinatura criptográfica de artefatos de build/imagens e ACL dedicada por fila no RabbitMQ. |
| **R — Repudiation** | Negação de autoria de aprovações, fechamentos ou cancelamentos | `audit_entry` append-only, `planning_decision`, `fin_cost_close` com separação de funções (`approved_by <> actor`, `reopened_by <> closed_by`), `correlation_id` propagado em outbox e logs estruturados JSON. | Retenção WORM externa e encaminhamento SIEM. |
| **I — Information Disclosure** | Vazamento cross-tenant (BOLA/IDOR), tokens em logs ou stack traces | Filtro obrigatório `tenant_id` em todas as queries/PKs compostas; testes BOLA retornando `404` com `admin.lab` em estoque, pedidos, porto, planejamento, simulação e exportações; `server.error.include-message=never` e `include-stacktrace=never`; Nginx sem access log de headers; `.env` ignorado no Git e verificado por `scripts/security-scan`. | Criptografia em repouso gerenciada (KMS) e revisão independente de penetração. |
| **D — Denial of Service** | Saturação de solver, payload gigante ou filas infinitas | Limites de payload no gateway e consumidores (`<= 2.2 MB` / `<= 4 MB`), limites de horizonte (`<= 90d` / `<= 720h`), timeouts obrigatórios nos solvers OR-Tools/SimPy, cota de jobs simultâneos por tenant (`<= 10` retornando `429`), DLQ `atlas.dead`, expiração automática `TIMED_OUT` e cancelamento real com fencing. | Rate limiting distribuído por IP/identidade em edge gateway (ex.: Envoy/Cloudflare). |
| **E — Elevation of Privilege** | Autoaprovação, escalada de papel (`AUDITOR`/`CUSTOMER`/`DRIVER`) ou escape de container | RBAC por ação no backend (nunca apenas na UI); `AUDITOR` bloqueado em escrita (`403`); `CUSTOMER`/`DRIVER` restritos ao próprio escopo; separação de funções no banco e API (`403` em autoaprovação/auto-reabertura); containers de aplicação não-root (`core=10001`, `engine=10001`, `web=101`); sanitização CSV (`CsvSanitizer`) contra fórmula (`=`, `+`, `-`, `@`). | Isolar credencial Flyway `migrator` em job de migração separado do processo runtime do Core. |

## Retenção e Minimização de Dados (`SEC-06`)

- Apenas dados fictícios (`seed micro/demo`).
- Exportações em `report_export` possuem TTL configurável (padrão 24h, retornando `410 Gone` após expiração).
- Backups consistentes (`scripts/backup`) geram checksums SHA-256 e são validados em contêiner isolado (`scripts/restore-test`), mantendo RPO de laboratório de 24h e RTO medido abaixo de 15 min.
