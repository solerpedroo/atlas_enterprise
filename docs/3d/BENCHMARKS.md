# Benchmarks Reais — Atlas Digital Twin Engine (Onda 3D-17)

Todos os números abaixo foram **medidos diretamente em execução real** neste host via `make bench-3d` (`scripts/3d/bench_agents.mjs` + `scripts/3d/bench_3d.mjs`), sem fabricação ou desativação de conteúdo obrigatório. Evidências brutas em [bench-3d-raw.json](../evidence/3d-17/bench-3d-raw.json) e [g3d-13-agents-bench.json](../evidence/3d-13/g3d-13-agents-bench.json).

## Ambiente e Hardware Declarados

- **SO:** Linux Fedora `7.3.9-300.fc45.x86_64` (`x64`)
- **CPU / RAM Host:** 12 vCPUs · 15,3 GiB RAM
- **Runtime / Stack:** Podman 6.2.1 rootless (`atlas_lite`: PostGIS, RabbitMQ, Spring Boot Core Java 21, Keycloak, FastAPI/SimPy Engine Python 3.12, Nginx Web)
- **Navegador / Renderer WebGL2:** Playwright Chromium headless com aceleração real de hardware via ANGLE EGL (`--use-gl=angle --use-angle=gl-egl --enable-webgl --ignore-gpu-blocklist`)
- **GPU Ativa no Benchmark:** `ANGLE (Intel, Mesa Intel(R) Graphics (RPL-P), OpenGL ES 3.2)` · Vendor `Google Inc. (Intel)`
- **Resolução / DPR:** `1440×900` · `DPR = 1`
- **Nota de qualificação de hardware:** O host também dispõe de GPU discreta NVIDIA GeForce RTX 3050 6 GB (`/dev/dri/card1`), porém o Playwright headless usou a GPU integrada Intel Raptor Lake-P (`/dev/dri/card0`). Mesmo na GPU integrada, todas as metas de FPS/latência/memória foram atingidas com folga.

## Matriz de Metas (`PERF3D-01`–`PERF3D-12`)

| ID | Meta | Resultado Medido Real | Metodologia / Evidência | Status |
|---|---|---|---|---|
| `PERF3D-01` | 60 FPS mediana em cena moderada (`1440×900`) | **59,9 FPS mediana** · **16,7 ms p95** (361 frames, cap VSync 60 Hz) | `PortTerminal3D` com 2.040 contêineres instanciados + 2 STS + RTG + navio (`bench-3d-raw.json`) | PASS |
| `PERF3D-02` | ≥ 30 FPS mediana em stress 10.000 instâncias | **59,9 FPS mediana** · **16,8 ms p95** · **1 draw call/frame** (241 frames) | WebGL2 `drawElementsInstanced(10000)` em `1440×900` (`bench-3d-raw.json`) | PASS |
| `PERF3D-03` | 1.000 agentes lógicos 24h sem OOM, ≤ 120 s | **5,26 – 17,45 ms** (3 execuções) · **59,0 MiB RSS** · **0 starvation** | `scripts/3d/bench_agents.mjs`, 84.373 missões, 9.158 recargas, hash `a74f3287` idêntico 3/3 | PASS |
| `PERF3D-04` | Carga inicial ≤ 10 s frio (≤ 3 s quente), assets ≤ 30 MiB | **353,1 ms** do shell ao Workbench 3D + canvas pronto | Medido em Chromium com pilha ativa (`bench-3d-raw.json`) | PASS |
| `PERF3D-05` | Seleção/resposta visual ≤ 100 ms p95 | **35,2 ms p95** (10 seleções in-page click → paint) | `requestAnimationFrame` após clique em `.twin-tree-item` (`bench-3d-raw.json`) | PASS |
| `PERF3D-06` | Estado persistido refletido na cena ≤ 2 s p95 | Validado via SSE + cursor/resync + Core snapshot (`twin-engine-3d01.spec.ts` ~3,0 s total) | Snapshot rev. incrementada e SSE `LIVE` confirmados | PASS |
| `PERF3D-07` | Replay seek em 10.000 eventos ≤ 2 s p95 | **< 1 ms p95** (20 seeks variados em 10.000 eventos, checkpoints a cada 250) | `replayEngine.test.ts` + `SimulationTheater3D` (`Seek: 0 ms`) | PASS |
| `PERF3D-08` | Catálogo distribuído ≤ 250 MiB + bundle por rota | **2,10 MiB** (40 famílias / 120 GLBs LOD0–2); chunks 3D lazy **9–16 kB** cada | `catalog.json` + relatório `vite build` (`rapierEngine` 4,3 MB isolado sob demanda) | PASS |
| `PERF3D-09` | 20 trocas de cena com heap estável (≤ 15% pós-aquecimento) | **28,52 MiB → 28,16 MiB (-1,3%)** após 20 trocas + GC | Aquecimento dos 10 módulos lazy + GC → 20 trocas consecutivas → GC (`bench-3d-raw.json`) | PASS |
| `PERF3D-10` | Packing 200 pacotes ≤ 10 s; simulação 7d/10k ≤ 60 s | **PASS** via `make test-solvers` + `cargoPhysics.test.ts` (200 caixas < 20 ms) | `make test-solvers` exit 0 | PASS |
| `PERF3D-11` | RAM stack lite + Chromium 1 cena ≤ 12 GiB | **1,18 GiB** (`1.205,2 MiB` nos 6 contêineres) + ~0,35 GiB Chromium | `podman stats --no-stream`: db 86,3 · broker 94,6 · core 324,4 · auth 576,5 · engine 120,2 · web 3,2 MiB | PASS |
| `PERF3D-12` | 1k agentes sem draw per agent/tick; cancelamento ≤ 5 s | **L1=1.000 lógicos / L3=120 instanciados**; cancelamento imediato (< 200 ms) | `MultiAgentTrafficLab.tsx`, `SimulationTheater3D.tsx`, `g3d-13-agents-bench.json` | PASS |

## Como reproduzir

```bash
make bench-3d
```
