# 077 · Gate-out, custódia de pátio 3D e integração ALG-07-YARD

25/12/2026 · Onda 6 · PRT-02, PRT-03 e ALG-07 · V62

## Decisão

A entrada física no pátio (`yard_slot`) e a movimentação de contêineres (`terminal_move`) passam a ser governadas por invariantes transacionais no PostgreSQL e serializadas por terminal via `pg_advisory_xact_lock`:

1. **Chave espacial única e sem duplicidade:** `(tenant_id, site_id, block_id, bay, row_no, tier)` impede dois contêineres no mesmo slot e `UNIQUE(tenant_id, container_id)` impede o mesmo contêiner em duas posições simultâneas.
2. **Sem flutuação nem remoção bloqueada:** o gatilho `guard_yard_slot_place` rejeita `tier > 1` sem contêiner ocupando `tier - 1`, bem como incompatibilidade de pés, altura ou massa bruta. O gatilho `guard_yard_slot_remove` impede remover ou rearranjar um contêiner com outro apoiado em `tier + 1`. `atlas_app` não recebe `UPDATE` em `yard_slot`: todo rearranjo executa remoção validada seguida de inserção validada na mesma transação.
3. **Gate-out e liberação da faixa:** `POST /api/v1/port/yard/gate-out` registra `gate_event('GATE_OUT')` após `CHECK_IN`, aloca o contêiner em `yard_slot` (`IN_YARD`), libera a faixa do portão para o próximo caminhão da fila (`queue_number = 1`) e grava `terminal_move` + evento `ContainerMoved`.
4. **ALG-07-YARD integrado:** `yard_run` despacha `YardRequested` via `DomainDelivery` para `atlas.request`; o motor Python (`yard_events.py`) executa `plan_yard` (baseline `FIRST_AVAILABLE` vs `DEPARTURE_ORDER`) e devolve `YardCalculated` em `atlas.yard.result`; `YardDelivery` revalida independentemente com `YardValidation.verify` antes de persistir.

## Alternativa rejeitada

Manter rearranjos apenas em memória ou confiar no cliente para validar empilhamento. Rejeitada pois PRT-03 exige garantia transacional de suporte, não sobreposição e histórico auditável de movimentos.
