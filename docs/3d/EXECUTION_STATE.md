# Estado de Execução — Atlas Digital Twin Engine (Ondas 3D-00 a 3D-18)

- **Branch:** `main`
- **Baseline SHA:** `a11db33`
- **Onda atual:** `3D-02` (Pipeline de modelagem GLB e biblioteca de ≥38 famílias industriais)
- **Último gate aprovado:** `G3D-01` (`PASS` em `22cc023`)
- **Status global da expansão:** `IN_PROGRESS` (2/19 gates aprovados)

## Ambiente e hardware medidos (`3D-00`)

- **SO:** Linux Fedora (`7.3.9-300.fc45.x86_64`), 12 vCPUs, 15,3 GiB RAM
- **Runtime:** Java `21.0.12.1`, Maven `3.9.16`, Node `24.21.0`, npm `11.19.0`, Python `3.12` (`uv 0.13.14`), Podman `6.2.1` rootless (`podman-compose 1.5.0`)
- **GPUs detectadas:**
  - `00:02.0` Intel Raptor Lake-P UHD Graphics (`Mesa Intel(R) Graphics (RPL-P)`, OpenGL 4.6 / GLES 3.2, `/dev/dri/card0`, acessível em Playwright headless com `--use-gl=angle --use-angle=gl-egl --enable-webgl --ignore-gpu-blocklist`)
  - `01:00.0` NVIDIA GeForce RTX 3050 6 GB Laptop GPU (`/dev/dri/card1`)
- **Blender:** ausente no host (`NO_BLENDER`); pipeline GLB procedural adotado conforme [ADR 083](../adr/083-3d-engine-architecture.md) e `ASSET-06`.

## Comandos baseline executados (`3D-00`)

| Comando | Exit | Resultado |
|---|---:|---|
| `make doctor` | `0` | Ferramentas OK, CPU 12, RAM 15.3 GiB, porta `8180` ocupada pela pilha ativa |
| `make smoke` | `0` | `G0 \| autenticação, cálculo persistido, atualização e saída` PASS (4,5 s) |
| `scripts/maven test` | `0` | 79/79 testes Core + `ArchitectureTest` PASS (5,1 s) |
| `npm --prefix apps/web test` | `0` | 38/38 testes Vitest (11 arquivos) PASS (1,3 s) |
| `cd services/engine && uv run --frozen python -m pytest -q` | `0` | 128/128 testes Engine PASS (8,7 s) |
| Playwright GPU probe (`egl-hw`) | `0` | `ANGLE (Intel, Mesa Intel(R) Graphics (RPL-P), OpenGL ES 3.2)` WebGL2=true |
| `scripts/maven test` (3D-01) | `0` | 83/83 testes Core + `ArchitectureTest` + `TwinLayoutValidatorTest` PASS |
| `npm --prefix apps/web test` (3D-01) | `0` | 47/47 testes Vitest (14 arquivos) PASS |
| `make contracts && make test-contract` | `0` | OpenAPI `core.json` + `schema.d.ts` sincronizados e validados |
| `scripts/browser -g 'G3D-01'` | `0` | Twin Workbench v2, fallback 2D, CRUD layouts, 422/409/403/404 A/B PASS (6,2 s) |

## Próximo passo exato

Executar **Onda 3D-02** (`G3D-02`):
1. Finalizar targets `make assets-build` / `make assets-validate`, integrar `GlbEntityMesh` + `AssetLibrary` no `TwinWorkbench` e corrigir alinhamento do inspector e seleção padrão `FAB-01` observados na auditoria visual de `3D-01`.
2. Validar 40 famílias industriais GLB (120 binários LOD0/1/2) no navegador real via Playwright (`E3D-02` / `G3D-02`) com capturas visuais em `docs/evidence/3d-02/`.
