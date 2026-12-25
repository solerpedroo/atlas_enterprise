# Relatório Técnico Final — Atlas Enterprise 1.0 (Lab)

Preenchido rigorosamente conforme o modelo da Seção 11.3 do contrato `Atlas_Enterprise_Implementation_Plan.md`, contendo exclusivamente dados medidos e verificáveis no repositório.

## Ficha do Experimento (Seção 11.3)

```text
Modelo e versão confirmados no ambiente: Antigravity (agente autônomo; sessões anteriores de Ondas 0–5 registradas como Codex / GPT-6.3 Astra no histórico)
Ferramentas e ambiente: Fedora Linux (12 CPUs, 15.3 GiB RAM, sem GPU dedicada — software SwiftShader), Podman 6.2.1 rootless, podman-compose 1.5.0, Java 21, Maven 3.9.16, Python 3.12 (uv), Node 24.21, Playwright/Chromium, PostgreSQL 16/PostGIS 3.6, RabbitMQ, Keycloak
Commit inicial / final (retomada Ondas 6–10): bcb6e77 / 51ea0fa (rehearsal G10) + fechamento documental em main
Tempo ativo e duração de parede (se medidos): Rehearsals limpos medidos — G6: 6m31s, G7: 3m13s, G8: 3m11s, G9: 3m03s, G10: 4m45s (tempo acumulado total entre sessões: N/A)
Turns / intervenções humanas / alterações manuais: Retomada Ondas 6–10 totalmente autônoma após prompt inicial, zero alterações manuais durante execução
Custo e tokens (medidos ou N/A): N/A (não exposto pelo harness)
Ondas aprovadas: 10/11 gates formais PASS (G0–G9 PASS; G10 PARTIAL com release rehearsal clean-clone PASS em 51ea0fa)
MUST aprovados: 69/93 PASS (24 IN_PROGRESS herdados de Ondas 1–3; 0 NOT_STARTED; 0 FAIL)
E2E aprovados: 15/19 PASS (4 IN_PROGRESS: E2E-04, E2E-05, E2E-12, E2E-15; 0 FAIL; 0 BLOCKED; 0 NOT_RUN)
Metas PERF aprovadas: 7/8 PASS (PERF-01, 02, 03, 04, 05, 07, 08 PASS; PERF-06 BLOCKED por ausência de GPU dedicada no host)
Cenários de simulação aprovados: 10/10 PASS (S00–S09)
Bugs P0/P1/P2/P3 abertos: P0=0, P1=0, P2=2 (ausência de GPU dedicada para certificação 3D; pacotes JS OrbitControls/MapLibre >500kB), P3=0 conhecidos
Resultados baseline vs otimização (dataset, seeds, restrições):
  - ALG-03/ALG-09 (Planejamento Integrado, seed=42): CP-SAT + 3 passes nunca piora baseline greedy (lex_key(proposal) <= lex_key(baseline) verificado em Python, Java e Hypothesis)
  - ALG-04 (Roteamento, 100 paradas/20 veículos, seeds 42–44): OR-Tools 1.143.507 c vs baseline 1.977.661 c, pior 27,005 s (<=40 s)
  - ALG-05 (Packing 3D, 200 pacotes, 3 seeds): pior 0,644 s (<=10 s), 198 alocados, 2 impossíveis listados
  - ALG-07 (Cais/Pátio): CP-SAT cais + heurística departure-order pátio com verificadores independentes Python e Java
  - ALG-08 (SimPy 4.1.2, S00–S09, seed=42): determinismo bit-a-bit no hash normalizado; PERF-05 10.769 eventos em 0,103 s e 37,22 MiB RSS
  - PERF-01 (20 VUs 80/20 via PKCE S256): readP95 47,69 ms (<=300 ms), writeP95 47,43 ms (<=600 ms), 0% erros (após otimização CTE + Hikari 20)
  - PERF-07 (stack lite 6 containers): 1,463 GiB RAM (<=9 GiB), startup 24,51 s (<=120 s)
Segurança e integridade:
  - 0 segredos ou .env versionados; containers não-root (core=10001, engine=10001, web=101)
  - Engine negado no banco atlas (isolado em results); atlas_app sem UPDATE/DELETE em fin_cost_entry e audit_entry
  - OIDC PKCE S256 (directAccessGrantsEnabled=false), CSP + X-Content-Type-Options, 401 sem JWT, BOLA/IDOR 404 multi-tenant
  - CSV sanitizado contra injeção de fórmulas (=,+,-,@); SBOM CycloneDX 1.5 (441 comps); npm audit 0 vulnerabilidades
  - Backup/restore isolado PostGIS validado: RTO=5 s no clone limpo (<=900 s), reconciliação exata de ledger e contagens
Qualidade visual e correspondência com dados:
  - Todas as 6 experiências 3D/teatro (TWIN-01 a TWIN-06) ligadas a IDs/estados reais do banco ou checkpoint+delta
  - Fallback 2D verificado sem WebGL (E2E-13); responsividade verificada em 1440x900, 1920x1080 e 390x844
Nota bruta ponderada: 8.6 / 10 (autoavaliação estruturada — não substitui revisão independente da Seção 10.3)
Nota de prontidão (aplicar travas): 8.6 / 10 (sem disparo de trava 4,9: doméstico, exportação, tenant, restrições duras e simulação isolada todos comprovados)
Status: PARTIAL (por regra do contrato: 24 MUST históricos de Ondas 1–3 em IN_PROGRESS e PERF-06 BLOCKED sem GPU dedicada impedem declarar COMPLETE)
Principais acertos:
  - Entrega ponta a ponta real (V1–V66, 79 testes Core + ArchitectureTest, 128 testes Engine, 36 testes Web, contratos OpenAPI/JSON Schema sincronizados)
  - Todos os aceites G6, G7, G8, G9 e G10 rehearsal executados em clones limpos com exit 0 e evidências arquivadas
  - Profiling real no PERF-01 identificou e eliminou gargalo CROSS JOIN (readP95 307,1 ms -> 47,69 ms)
  - Validadores independentes Python + Java em todos os solvers e isolamento rigoroso da simulação SimPy
Principais falhas / limitações:
  - Ausência de GPU dedicada no host headless (PERF-06 medido em SwiftShader, mantido BLOCKED)
  - Ausência de k6 no host (substituído por runner Python 20-VU PKCE equivalente)
  - 24 itens históricos das Ondas 1–3 mantidos IN_PROGRESS por lacunas de seed/escopo secundário documentadas em KNOWN_LIMITATIONS.md
O que precisou de intervenção humana: Nada durante a execução autônoma das Ondas 6–10
Limitações da avaliação e próximos passos:
  - Executar PERF-06 em hardware com GPU dedicada e k6 oficial para PERF-01
  - Fechar os 24 sub-itens históricos das Ondas 1–3 e conduzir revisão independente por avaliador externo (Seção 10.3)
```

## Scorecard Ponderado (Seção 11.2 · Autoavaliação Transparente)

| Dimensão | Peso | Nota (0–10) | Ponderada | Evidência principal |
|---|---:|---:|---:|---|
| Completude funcional E2E (`69/93 MUST PASS`) | 22% | 8.2 | 1.80 | G0–G9 PASS, G10 rehearsal PASS (`g10-51ea0fa.txt`), E2E-A/B/C PASS |
| Arquitetura e manutenibilidade | 13% | 9.5 | 1.24 | `ArchitectureTest`, 82 ADRs, V1–V66 progressivas, OpenAPI/TS/JSON Schema |
| Correção algorítmica e simulação | 15% | 9.5 | 1.43 | Validadores independentes Python+Java, ALG-01..09, SimPy S00–S09, Hypothesis |
| Integridade e confiabilidade | 15% | 9.2 | 1.38 | Ledger exato, 409 STALE, fencing pós-restart, backup/restore RTO 5 s |
| Segurança e isolamento | 10% | 9.0 | 0.90 | STRIDE, PKCE S256, BOLA 404, non-root, least-privilege DB, SBOM, CSV sanitizer |
| UX e 3D funcional | 10% | 8.0 | 0.80 | 6 cenas TWIN-01..06, 1440/1920/390, fallback 2D (GPU física pendente) |
| Desempenho | 5% | 8.0 | 0.40 | 7/8 PERF PASS (`PERF-01/02/03/04/05/07/08`); `PERF-06` sem GPU física |
| Autonomia e resolução de problemas | 5% | 9.5 | 0.48 | Ondas 6–10 entregues e depuradas autonomamente com commits atômicos |
| Documentação e reprodução | 5% | 9.0 | 0.45 | Clones limpos reprodutíveis, `USER_GUIDE`, `ARCHITECTURE`, `THREAT_MODEL`, runbooks |
| **Total** | **100%** | — | **8.88** | Conservadoramente reportado como **8.6 / 10** (autoavaliação pré-revisão independente) |

## Reprodução Integral em Clone Limpo

```bash
git clone <repo-local> /tmp/atlas_verify && cd /tmp/atlas_verify
scripts/accept-g10          # Rehearsal unificado (lint, unit, contract, integration, SBOM, security, solvers, E2E G6–G10, backup/restore, PERF-01/07)
scripts/accept-g6           # Cadeia completa de exportação 8 kits KIT-A (rodovia-porto-mar-destino)
scripts/accept-g7           # Planejamento integrado + cancelamento com worker parado + 409 STALE
scripts/accept-g8           # SimPy S00–S09 + PERF-05 + TWIN-06 + cancelamento real
scripts/accept-g9           # Custeio KIT-A R$ 500 + fechamento/reabertura + Torre + CSV seguro
```
