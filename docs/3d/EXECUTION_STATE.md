# Estado de Execução — Atlas Digital Twin Engine (Ondas 3D-00 a 3D-18)

- **Branch:** `main`
- **Baseline SHA:** `a11db33`
- **Onda atual:** `3D-18` (Concluída — Auditoria Global, Regressão Integral, Backup/Restore e Relatório Final)
- **Último gate aprovado:** `G3D-18` (`PASS`)
- **Status global da expansão:** `COMPLETE` (`19/19` gates aprovados; avaliação preliminar sujeita a revisão humana independente)

## Ambiente e hardware medidos

- **SO:** Linux Fedora (`7.3.9-300.fc45.x86_64`), 12 vCPUs, 15,3 GiB RAM
- **Runtime:** Java `21.0.12.1`, Maven `3.9.16`, Node `24.21.0`, npm `11.19.0`, Python `3.12` (`uv 0.13.14`), Podman `6.2.1` rootless (`podman-compose 1.5.0`)
- **GPU medida no benchmark WebGL2:** `ANGLE (Intel, Mesa Intel(R) Graphics (RPL-P), OpenGL ES 3.2)` (`1440×900`, `DPR=1`, hardware EGL)
- **Blender:** ausente no host (`NO_BLENDER`); pipeline GLB procedural adotado conforme [ADR 084](../adr/084-procedural-glb-asset-pipeline.md) e `ASSET-06`.

## Registro Consolidado de Execuções Reais (`3D-00`–`3D-18`)

| Comando | Exit | Resultado Verificado |
|---|---:|---|
| `make assets-build && make assets-validate` | `0` | 40 famílias (120 GLBs LOD0–2, 2.152,3 KiB, 0 erros), rebuild SHA-256 determinístico |
| `make lint` | `0` | Spotless 169 arquivos Java, Ruff/Mypy 43 arquivos Python, ESLint + Prettier + `tsc --noEmit` |
| `make test-unit` | `0` | Core Java 86/86 (incl. `ArchitectureTest`, `TwinLayoutValidatorTest`, `RailDispatchValidatorTest`, `DcRackValidationTest`), Engine Python 128/128, Web Vitest 70/70 |
| `make test-contract` | `0` | OpenAPI `core.json` + `schema.d.ts` sincronizados (`V67`–`V69`) |
| `make test-solvers` | `0` | Todos os solvers OR-Tools/SimPy + benchmark de simulação |
| `make test-integration` | `0` | `scripts/test-ledger` + `scripts/integration` ponta a ponta |
| `make test-3d-e2e` | `0` | **15/15** testes Playwright 3D (`G3D-01`–`G3D-16`) em 56,3 s |
| `scripts/browser e2e/accessibility.spec.ts` | `0` | **4/4** auditorias `axe-core` WCAG 2.0/2.1 A+AA em todos os 14 módulos (incl. Gêmeo 3D) e 3 papéis em 1440×900 e 390×844 |
| `scripts/browser` regressão base (`G0`, `G1`, `finance`, `planning`, `simulation`) | `0` | E2E-A/B/C, cancelamentos, SoD e isolamento multi-tenant preservados |
| `make bench-3d` | `0` | 59,9 FPS moderada/stress 10k, 35,2 ms seleção p95, 353 ms carga, -1,3% heap após 20 trocas + GC, 1,18 GiB stack RAM, 1k agentes em 5,3–17,5 ms |
| `scripts/security-scan && make sbom` | `0` | 0 vulnerabilidades npm, non-root UID 10001/101, least-privilege DB, CSP válido, SBOM CycloneDX 1.5 (443 componentes) |
| `make backup && make restore-test` | `0` | `RTO = 8 s` (`<= 900 s`), contagens restauradas idênticas `1602\|233\|5630\|8\|11\|16148` |

## Reprodução Rápida

```bash
make doctor && make up && make seed
make verify-3d
make demo-3d
```

Consulte [RELEASE_REPORT.md](RELEASE_REPORT.md), [BENCHMARKS.md](BENCHMARKS.md), [DEMO_SCRIPT.md](DEMO_SCRIPT.md) e [GUIDES.md](GUIDES.md).
