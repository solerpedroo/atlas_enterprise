# Runbook de Operações e Troubleshooting — Atlas Enterprise 1.0

## 1. Inicialização e Verificação de Saúde
```bash
make doctor          # Verifica Podman/Docker, RAM, portas e ferramentas
make bootstrap       # Prepara .env local, dependências travadas e build das imagens
make up              # Sobe os 6 serviços (db, broker, auth, core, engine, web) e aguarda healthchecks
make smoke           # Valida login OIDC, cálculo assíncrono e persistência
```
Endpoints de saúde internos:
- Core: `http://core:8080/actuator/health/liveness` e `/readiness`
- Engine: `http://engine:8000/health/live`, `/health/ready`, `/metrics`

## 2. Jobs Presos, Cancelamento e DLQ (`atlas.dead`)
- Todo job assíncrono (`planning_run`, `sim_run`, `yard_run`, `quay_run`, `route_run`, `cargo_run`) possui expiração agendada (`@Scheduled`) após 6 minutos (`TIMED_OUT`).
- Para cancelar um job em fila: usar `POST /api/v1/planning/runs/{id}/cancel` ou `POST /api/v1/simulation/runs/{id}/cancel`. O fencing descarta resultados tardios do Engine se o worker voltar depois.
- Mensagens inválidas ou rejeitadas vão para `atlas.dead` no RabbitMQ sem bloquear a fila `atlas.request`.
- Se o `engine` parar, operações transacionais no Core (pedidos, estoque, financeiro, torre) continuam operando normalmente (`REL-01`).

## 3. Autenticação OIDC (Keycloak)
- Fluxo exclusivamente **Authorization Code + PKCE S256** (`directAccessGrantsEnabled=false`).
- Se o realm dev ficar desatualizado após novas contas/papéis, executar `scripts/upgrade-realm` e `make seed`.
- Nunca versionar `.env` ou tokens JWT.

## 4. Backup e Restauração Isolada (`REL-03` / `E2E-14`)
```bash
make backup          # Gera dump customizado de atlas + results + tar de arquivos + SHA256SUMS em .local/backups/<ts>
make restore-test    # Sobe contêiner PostGIS isolado, restaura backup, reconcilia ledger/contagens e mede RTO
```
- **Regra de ouro:** `make restore-test` nunca altera o banco em uso. Para restaurar em emergência local, parar `core`, restaurar sobre banco dedicado e validar com `scripts/integration`.

## 5. Migrações Forward-Only (`MAINT-02`)
- Nunca editar migrações Flyway já aplicadas (`V1`–`V66`). Criar sempre nova migração `V67__...`.
- Sempre executar `make backup` antes de aplicar migração nova em base persistida e validar com `make migrate && scripts/integration`.

## 6. Erro de Mapa Offline e Fallback WebGL (`TWIN-01..06`)
- Mapas usam estilos vetoriais locais offline sem dependência de tiles públicos; se o estilo falhar, o painel exibe coordenadas, tabela de paradas e distâncias reconciliadas.
- Se WebGL estiver indisponível ou perder contexto (`webglcontextlost`), todas as cenas 3D (`FactoryTwin`, `WarehouseTwin`, `CargoTwin`, `PortTwin`) alternam automaticamente para visão tabular 2D equivalente sem bloquear nenhuma operação crítica.

## 7. Limites e Troubleshooting Rápido
- **Erro `409 STALE` ao aprovar/aplicar plano:** o estoque, pedido, lane ou oferta mudou desde o snapshot. Gere nova rodada de planejamento.
- **Erro `429 Too Many Requests`:** limite de 10 execuções simultâneas `QUEUED/COMPUTING` por tenant atingido. Aguarde conclusão ou cancele execuções antigas.
- **Erro de imagem divergente em `scripts/wait`:** execute `make build && make migrate`.
- **Podman em segundo plano travando com `SIGTTIN`:** redirecionar `< /dev/null` nos comandos `scripts/compose exec -T`.
