# Estado de Execução — Atlas Digital Twin Engine (Ondas 3D-00 a 3D-18)

- **Branch:** `main`
- **Baseline SHA:** `a11db33`
- **Onda atual:** `3D-01` (Arquitetura do motor e contratos)
- **Último gate aprovado:** `G3D-00` (`PASS` em `a11db33`)
- **Status global da expansão:** `IN_PROGRESS` (1/19 gates aprovados)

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

## Próximo passo exato

Executar **Onda 3D-01** (`G3D-01`):
1. Criar migração `V67__twin_engine_scenes.sql` e módulo Spring Modulith `com.atlas.twin` (API `/api/v1/twin/...`, validação independente de layout no servidor, drafts/versões/publicação/aprovação, registro de assets com validação GLB/JSON e projeção unificada `TwinSnapshotV2` + SSE).
2. Estruturar o motor compartilhado frontend `apps/web/src/features/twin/engine/` (store Zustand normalizado, conversor de coordenadas WGS84/ENU + origin rebasing + quaternions, adaptador WebGL2/perfis/fallback, controle de câmera completo, worker harness tipado e shell `TwinWorkbench`).
3. Sincronizar contratos OpenAPI/TS, executar testes unitários, integração, contrato e Playwright (`G3D-01`).
