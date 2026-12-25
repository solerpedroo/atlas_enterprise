# ADR 081 — Reconciliação Financeira, Torre de Controle, Alertas e UX (FIN-01..03 / REP-01..03 / UX-01..02)

- **Data:** 2026-12-25
- **Status:** Aceito
- **Requisitos cobertos:** `FIN-01`, `FIN-02`, `FIN-03`, `REP-01`, `REP-02`, `REP-03`, `UX-01`, `UX-02`, `E2E-11`, `E2E-A`, `E2E-B`, `E2E-C`

## Contexto

A Onda 9 fecha a camada gerencial e executiva do Atlas Enterprise: custeio completo por fato gerador com separação estrita entre planejado, realizado e simulado, rateios conservando centavos, fechamento imutável com reabertura aprovada, Torre de Controle derivada de eventos/registros reais, alertas deduplicados, exportações autorizadas seguras contra injeção de fórmula CSV e validação responsiva/acessível.

## Decisão

1. **Custeio e Fechamento (`V66__finance_control_tower.sql`, `com.atlas.finance`)**:
   - `fin_tariff` versiona tarifas em centavos BRL; `fin_cost_entry` é estritamente append-only (sem `UPDATE`/`DELETE` para `atlas_app` e bloqueio via trigger `guard_fin_cost_entry`) e proíbe transferência interna contabilizada como compra (`CHECK(NOT (is_internal_transfer AND category='PURCHASE'))`).
   - `CostAllocator` implementa método maior-resto (largest-remainder) com desempate determinístico por `targetRef`, provado em 500 casos aleatórios com semente fixa (`CostAllocatorTest`) e conferindo `KIT-A` (40 COMP-A × R$ 5 + 20 COMP-B × R$ 10 + R$ 100 transformação = R$ 500 base / R$ 25 por kit).
   - `fin_cost_close` agrega exclusivamente `PLANNED` vs `ACTUAL` por escopo (`ORDER`/`TRIP`/`PERIOD`); bloqueia novos lançamentos enquanto `CLOSED` (`409 Conflict`); exige separação de funções na reabertura (`reopened_by <> closed_by`, HTTP `403` na auto-reabertura) e registra ajustes explícitos (`ADJUSTMENT`).

2. **Torre de Controle, Alertas e Exportação (`com.atlas.reporting`)**:
   - `ControlTowerController` calcula OTIF, lead time médio/P95 com contagem censurada de pedidos abertos, pedidos/estoques em risco, paradas de máquina, ocupação de pátio e custos separados (`PLANNED` vs `ACTUAL` vs `SIMULATED`) diretamente do PostgreSQL.
   - `alert_event` deduplica por `(tenant_id, dedup_key, bucket_start)` incrementando `hit_count` sem duplicar linhas, com fluxo auditado `OPEN → ACKNOWLEDGED → RESOLVED`.
   - `report_export` gera CSV sanitizado por `CsvSanitizer` (neutralizando `=`, `+`, `-`, `@`, `\t`, `\r` contra injeção de fórmula em planilhas) e JSON com SHA-256, isolamento de tenant (`404`) e expiração (`410 Gone`).

3. **UX e Acessibilidade (`ControlTower.tsx`, `Finance.tsx`, `main.tsx`)**:
   - Abas `Financeiro` e `Torre` com marcos semânticos, labels explícitos, datas UTC, estados vazios/erro claros e testes em `1440×900`, `1920×1080` e `390×844`.

## Consequências

- Reconciliação exata ao centavo sem arredondamento silencioso e sem edição retroativa de períodos fechados.
- Proteção contra injeção de fórmula CSV (`SEC-05` / `REP-02`) e separação visual e de dados entre operação real e simulação.
