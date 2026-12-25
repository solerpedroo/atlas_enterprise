# ADR 082 — Hardening, Segurança, Confiabilidade, Performance e Release Rehearsal (Onda 10 / G10)

- **Data:** 2026-12-25
- **Status:** Aceito
- **Requisitos cobertos:** `SEC-01`–`SEC-06`, `REL-01`–`REL-04`, `PERF-01`, `PERF-06` (sonda + fallback), `PERF-07`, `MAINT-01`, `MAINT-02`, `E2E-13`, `E2E-14`

## Contexto

A Onda 10 exige endurecimento operacional verificável em clone limpo: threat model STRIDE, SBOM CycloneDX/SPDX, varredura de segredos e privilégios, backup e restauração isolada (`E2E-14`), medição de carga/latência (`PERF-01`) e orçamento de recursos (`PERF-07`), além de perfilamento real e correção de gargalos sem mascarar falhas.

## Decisão

1. **Otimização real orientada por benchmark (`PERF-01`)**:
   - Na primeira medição de 20 VUs (80% leitura / 20% escrita via OIDC PKCE S256), o `readP95` atingiu `307,1 ms` (acima da meta de `300 ms`), causado por um `CROSS JOIN` em `ControlTowerController.stockRisks` e pelo pool Hikari padrão de 10 conexões.
   - Reescrevemos `stockRisks` e `evaluateAlerts` com CTE `avail` pré-agregada por `(site_id, product_id)` e configuramos `spring.datasource.hikari.maximum-pool-size=20`.
   - Na reexecução com 20 VUs (14.097 requisições em 30 s, 0% de erros), `readP95` caiu para `106,27 ms` e `writeP95` para `51,98 ms`.

2. **Segurança e SBOM (`SEC-01`–`SEC-06`)**:
   - `scripts/sbom` gera SBOM CycloneDX 1.5 a partir dos lockfiles (`pom.xml`, `uv.lock`, `package-lock.json` — 441 componentes).
   - `scripts/security-scan` valida ausência de `.env`/segredos versionados, containers não-root (`core=10001`, `engine=10001`, `web=101`), negação de conexão `engine → atlas`, ausência de `UPDATE/DELETE` em tabelas append-only para `atlas_app`, headers CSP / `X-Content-Type-Options`, HTTP `401` sem JWT e `npm audit` (0 vulnerabilidades).

3. **Backup, Restauração Isolada e Release Rehearsal (`REL-01`–`REL-04`, `E2E-14`)**:
   - `scripts/backup` e `scripts/restore-test` realizam dump customizado (`atlas` + `results` + `/var/lib/atlas`), validam SHA-256 e restauram em contêiner PostGIS efêmero isolado sem tocar o banco ativo, medindo `RTO = 6 s` (meta ≤ 15 min) com 100% de reconciliação de linhas e saldo físico.
   - `scripts/accept-g10` executa o ensaio integrado de release em clone limpo sobre o mesmo commit.

## Consequências e Limites Transparentes

- Como `k6` não está instalado no host de referência, `PERF-01` usa um gerador de carga concorrente Python 20-VU 80/20 autenticado via PKCE S256 real (documentado explicitamente em `KNOWN_LIMITATIONS.md` e `RELEASE_REPORT.md`).
- O host headless não possui GPU dedicada (WebGL executou em software renderer **SwiftShader**); portanto o fallback 2D (`E2E-13`) está comprovado (`PASS`), mas `PERF-06` em GPU dedicada permanece documentado como limite de hardware do host.
