# ADR 080 — Laboratório de Simulação Discreta & Gêmeo Digital Integrado (ALG-08 / SIM-01..06 / TWIN-06)

- **Data:** 2026-12-25
- **Status:** Aceito
- **Requisitos cobertos:** `SIM-01`, `SIM-02`, `SIM-03`, `SIM-04`, `SIM-05`, `SIM-06`, `ALG-08`, `TWIN-06`, `S00`–`S09`, `PERF-05`, `E2E-09`

## Contexto

A Onda 8 exige um laboratório de simulação discreta com SimPy executando sobre snapshots operacionais congelados, sem qualquer escrita em tabelas operacionais, com catálogo `S00`–`S09`, réplicas pareadas, checkpoints para `seek` sem reanimar milhares de eventos, e um teatro integrado (`TWIN-06`) com rótulo permanente `SIMULAÇÃO`.

## Decisão

1. **Engine SimPy (`simulation.py`, `simulation_engine.py`, `simulation_events.py`, `simulation_benchmark.py`)**:
   - Usa `simpy==4.1.2` (`simpy.Environment`, `simpy.Resource` para máquinas, staging do CD, frota e berços) com streams de RNG isolados por componente (`seed ^ salt`, ADR 006).
   - O worker Python permanece conectado exclusivamente ao banco `results` (proibição de acesso a `atlas` verificada em `scripts/integration`).
   - Produz sequência monotônica de eventos (`seq`, `simTimeHours`), hash SHA-256 normalizado determinístico de toda a trilha, checkpoints periódicos com `stateHash`, métricas agregadas e estatísticas empíricas de réplicas pareadas (`mean`, `P10`, `P50`, `P90` com aviso explícito de que percentis não equivalem a intervalo de confiança).
   - Verificador independente (`verify_simulation_result` em Python e `SimulationValidation` em Java) confirma causalidade (intervenções nunca emitidas antes do tempo lógico agendado), conservação de pedidos, e bloqueio de proposta em cenários `INFEASIBLE` (`S09`).

2. **Core Java (`V65__simulation_lab.sql`, `com.atlas.simulation`)**:
   - Tabelas isoladas `sim_scenario`, `sim_run`, `sim_checkpoint` e `sim_event`, sem escrita em tabelas operacionais (`stock`, `sales_order`, `lane`, `machine`, etc.).
   - `SimulationLab` registra `operational_fingerprint` no snapshot congelado e compara antes/depois para certificar ausência de mutação operacional.
   - Endpoint `GET /api/v1/simulation/runs/{id}/seek?atHour=...` reconstrói o estado no instante solicitado a partir do checkpoint anterior mais próximo + eventos delta.
   - Endpoint `POST /api/v1/simulation/runs/{id}/convert-to-plan` cria apenas uma rodada `QUEUED` em `planning_run` (nunca aplica diretamente à operação; exige revisão e aprovação humana com separação de funções), recusando `INFEASIBLE` com `409 Conflict`.

3. **Teatro Digital (`SimulationTheater.tsx`, `TWIN-06`)**:
   - Banner permanente `MODO SIMULAÇÃO · AMBIENTE ISOLADO` com relógio lógico, seed e cenário ativo.
   - Controles explícitos de reprodução (`Reproduzir/Pausar reprodução`, `Step -4h/+4h`, `Seek`, velocidade `0.5x/1x/5x/20x`), topologia multi-site guiada pelo estado reconstruído do checkpoint+delta e comparação lado a lado Baseline vs Alternativa.

## Consequências

- Determinismo bit-a-bit no hash normalizado e KPIs para seed fixa (`seed=42`).
- `PERF-05` atendido com folga: ≥10.000 eventos em 7 dias executados em ~0,10 s e ~37 MiB de RSS (metas: ≤60 s e ≤2 GiB).
