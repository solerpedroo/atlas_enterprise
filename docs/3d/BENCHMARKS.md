# Benchmarks Reais — Atlas Digital Twin Engine (Onda 3D-17)

**Histórico até 86c7cf2d. Desempenho da revisão atual em NOT_RUN.** O ensaio de cinco segundos usa callbacks requestAnimationFrame e uma carga sintética. Não registra três repetições de 60 segundos de frames renderizados por cena obrigatória. Memória, latência e cancelamento exigem nova medição com os workloads do contrato. Evidências brutas em [bench-3d-raw.json](../evidence/3d-17/bench-3d-raw.json) e [g3d-13-agents-bench.json](../evidence/3d-13/g3d-13-agents-bench.json).

## Ambiente e Hardware Declarados

- **SO:** Linux Fedora `7.3.9-300.fc45.x86_64` (`x64`)
- **CPU / RAM Host:** 12 vCPUs · 15,3 GiB RAM
- **Runtime / Stack:** Podman 6.2.1 rootless (`atlas_lite`: PostGIS, RabbitMQ, Spring Boot Core Java 21, Keycloak, FastAPI/SimPy Engine Python 3.12, Nginx Web)
- **Navegador / Renderer WebGL2:** Playwright Chromium headless com aceleração real de hardware via ANGLE EGL (`--use-gl=angle --use-angle=gl-egl --enable-webgl --ignore-gpu-blocklist`)
- **GPU Ativa no Benchmark:** `ANGLE (Intel, Mesa Intel(R) Graphics (RPL-P), OpenGL ES 3.2)` · Vendor `Google Inc. (Intel)`
- **Resolução / DPR:** `1440×900` · `DPR = 1`
- **Nota de qualificação de hardware:** O host também dispõe de GPU discreta NVIDIA GeForce RTX 3050 6 GB (`/dev/dri/card1`), porém o Playwright headless usou a GPU integrada Intel Raptor Lake-P (`/dev/dri/card0`).

## Matriz de Metas (`PERF3D-01`–`PERF3D-12`)

| ID | Meta | Resultado Medido Real | Metodologia / Evidência | Status |
|---|---|---|---|---|
| `PERF3D-01` | 60 FPS mediana em cena moderada (`1440×900`) | **59,9 FPS mediana** · **16,7 ms p95** (361 frames, cap VSync 60 Hz) | `PortTerminal3D` v2.0 com Studio HDR IBL + 2.040 contêineres instanciados + 2 STS + RTG + navio (`bench-3d-raw.json`) | NOT_RUN |
| `PERF3D-02` | ≥ 30 FPS mediana em stress 10.000 instâncias | **59,9 FPS mediana** · **16,7 ms p95** · **1 draw call/frame** (241 frames) | WebGL2 `drawElementsInstanced(10000)` em `1440×900` (`bench-3d-raw.json`) | NOT_RUN |
| `PERF3D-03` | 1.000 agentes lógicos 24h sem OOM, ≤ 120 s | **3,32 – 7,98 ms** (3 execuções) · **59,9 MiB RSS** · **0 starvation** | `scripts/3d/bench_agents.mjs`, 84.373 missões, 9.158 recargas, hash `a74f3287` idêntico 3/3 | NOT_RUN |
| `PERF3D-04` | Carga inicial ≤ 10 s frio (≤ 3 s quente), assets ≤ 30 MiB | **393 ms** do shell ao Workbench 3D + canvas pronto | Medido em Chromium com pilha ativa (`bench-3d-raw.json`) | NOT_RUN |
| `PERF3D-05` | Seleção/resposta visual ≤ 100 ms p95 | **33,5 ms p95** (10 seleções in-page click → paint) | `requestAnimationFrame` após clique em `.twin-tree-item` (`bench-3d-raw.json`) | NOT_RUN |
| `PERF3D-06` | Estado persistido refletido na cena ≤ 2 s p95 | Validado via SSE + cursor/resync + Core snapshot (`twin-engine-3d01.spec.ts` ~3,0 s total) | Snapshot rev. incrementada e SSE `LIVE` confirmados | NOT_RUN |
| `PERF3D-07` | Replay seek em 10.000 eventos ≤ 2 s p95 | **< 1 ms p95** (20 seeks variados em 10.000 eventos, checkpoints a cada 250) | `replayEngine.test.ts` + `SimulationTheater3D` (`Seek: 0 ms`) | NOT_RUN |
| `PERF3D-08` | Catálogo distribuído ≤ 250 MiB + bundle por rota | **5,02 MiB** (`5.142,6 KiB`, 40 famílias / 120 GLBs CAD v2.0 LOD0–2); chunks 3D lazy **9–16 kB** cada | `catalog.json` + relatório `vite build` (`rapierEngine` 4,3 MB isolado sob demanda) | NOT_RUN |
| `PERF3D-09` | 20 trocas de cena com heap estável (≤ 15% pós-aquecimento) | **36,17 MiB → 36,06 MiB (-0,3%)** após 20 trocas + GC | Aquecimento dos 10 módulos lazy + GC → 20 trocas consecutivas → GC (`bench-3d-raw.json`) | NOT_RUN |
| `PERF3D-10` | Packing 200 pacotes ≤ 10 s; simulação 7d/10k ≤ 60 s | Ensaio anterior via `make test-solvers` + `cargoPhysics.test.ts` (200 caixas < 20 ms) | `make test-solvers` exit 0 | NOT_RUN |
| `PERF3D-11` | RAM stack lite + Chromium 1 cena ≤ 12 GiB | **1,39 GiB** (`1.425,2 MiB` nos 6 contêineres) + ~0,35 GiB Chromium | `podman stats --no-stream`: db 155,6 · broker 96,8 · core 346,1 · auth 684,6 · engine 138,7 · web 3,4 MiB | NOT_RUN |
| `PERF3D-12` | 1k agentes sem draw per agent/tick; cancelamento ≤ 5 s | **L1=1.000 lógicos / L3=120 instanciados**; cancelamento imediato (< 200 ms) | `MultiAgentTrafficLab.tsx`, `SimulationTheater3D.tsx`, `g3d-13-agents-bench.json` | NOT_RUN |

## Como reproduzir

```bash
make bench-3d
```
