# ADR 079 — Estúdio de Planejamento Integrado (ALG-03 / ALG-09 / PLN-01..06)

- **Data:** 2026-12-25
- **Status:** Aceito
- **Requisitos cobertos:** `PLN-01`, `PLN-02`, `PLN-03`, `PLN-04`, `PLN-05`, `PLN-06`, `ALG-03`, `ALG-09`, `E2E-07`, `E2E-10`, `E2E-16`

## Contexto

O contrato exige um estúdio unificado de planejamento de ponta a ponta que combine estoque real, ofertas de fornecedores, BOM, capacidade produtiva e lanes logísticas capacitadas, mantendo o Core Java como autoridade operacional, o Engine Python apenas como calculador assíncrono isolado e a UI livre de autoridade sobre invariantes.

## Decisão

1. **Motor Python (`ALG-03` + `ALG-09`)**:
   - `network_solver.py` (`ALG-03`) resolve alocação capacitada em rede via OR-Tools CP-SAT com baseline determinístico greedy (`allocate_greedy`) e verificador independente (`verify_network_allocation`).
   - `planning_solver.py` (`ALG-09`) executa decomposição coordenada em até 3 passes (`MRP/BOM/compras -> capacidade produtiva -> ALG-03 -> realimentação`), preservando a ordem lexicográfica (`unmetPriorityUnits`, `latenessPenaltyCents`, `totalOperationalCostCents`, `planChanges`) e nunca selecionando uma proposta que piore o baseline factível.
   - Emite aviso explícito de decomposição por horizonte sem garantia de ótimo global, diagnóstico estruturado de faltas (`NO_SUPPLY_OR_OFFER`, `MACHINE_CAPACITY`, `LANE_CAPACITY_OR_BLOCKED`) e explicações baseadas em regras.

2. **Core Java (`V64__integrated_planning.sql`, `com.atlas.planning`)**:
   - Persistência em `planning_run`, `planning_decision` (append-only) e `planning_applied_action` (único por `(tenant_id, run_id, seq)` para idempotência).
   - Verificador independente Java (`PlanningValidation`) revalida 100% das restrições (lotes/MOQ, capacidade de fornecedor, máquina, BOM, lanes, conservação de fluxo e escore) antes de gravar `READY`.
   - `PlanningDelivery` implementa fencing de cancelamento (`CANCEL_REQUESTED`/`CANCELLED`/`TIMED_OUT` descartam resultados tardios do Engine) e expiração agendada (`TIMED_OUT`).
   - `PlanningStudio` impõe separação de funções no banco e na API (`CHECK(approved_by IS NULL OR approved_by <> actor)` + HTTP `403`), bloqueia aprovação de planos `INFEASIBLE` (`409`), e revalida o `state_fingerprint` (SHA-256 sobre versões/saldos de estoque, pedidos abertos, lanes, máquinas e ofertas) antes de aprovar e antes de aplicar — divergência concorrente persiste `STALE` + `STALE_CONFLICT` e retorna `409 Conflict`.
   - Suporta replanejamento de incidentes (`parentRunId`, `freezeDays`, `blockedLaneIds`, `frozenOrderIds`) preservando horizonte congelado e calculando `planChanges`.

3. **Interface Web (`PlanningStudio.tsx`)**:
   - Aba `Planejamento` habilitada para `ADMIN`, `PLANNER` e `AUDITOR` (somente leitura para auditor), com comparação lado a lado `Baseline vs Proposta`, aviso de decomposição, diagnóstico de gargalos, alerta de estado `STALE` e ações explícitas de aprovar, rejeitar, cancelar, aplicar e replanejar.

## Consequências

- Zero mutação de tabelas operacionais pelo Engine Python.
- Proteção determinística contra aplicação de planos sobre estado obsoleto (`409 STALE`) e contra duplicação em retry (`Idempotency-Key` + `UNIQUE(tenant_id, run_id, seq)`).
- Contratos OpenAPI/JSON Schema versionados sem colisões de tipos DTO (todos os registros prefixados com `Plan`).
