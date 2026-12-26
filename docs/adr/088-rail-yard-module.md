# ADR 088 — Extensão Ferroviária (Rail Yard `com.atlas.rail` e Migração `V68`) (Onda 3D-11)

- **Data:** 2026-12-26
- **Status:** Aceito
- **Requisitos cobertos:** `RAIL-01`–`RAIL-06`, `E3D-12`, `E3D-13`, `DT-S07`

## Contexto

O contrato `RAIL-01`–`06` exige uma extensão real do Core Java (não apenas animação visual) com terminais ferroviários, nós/segmentos/blocos, desvios (AMV), locomotivas, vagões, composições ordenadas (`consist`), agendamentos, reservas exclusivas de bloco com comprimento de composição e interlocking lógico simplificado, transbordo rodovia→trem→porto sem duplicação de contêiner/vagão, movimento 3D ao longo de curvas por *arc-length* com bogies orientados e diagrama 2D de blocos.

## Decisão

1. **Módulo Spring Modulith `com.atlas.rail` + migração `V68__rail_yard.sql`**:
   - Tabelas tenant-scoped: `rail_terminal`, `rail_track_node`, `rail_track_block` (comprimento em metros, sentido, velocidade sintética, estado `OPEN`/`CLOSED`/`SWITCH_LOCKED`, desvio associado), `rail_train`, `rail_wagon` (unicidade por composição ativa via índice parcial), `rail_consist_item`, `rail_schedule`, `rail_block_reservation` (constraint/validação de exclusividade temporal por bloco considerando tempo de liberação da cauda pelo comprimento da composição), `rail_transfer` (cadeia de custódia multimodal `ROAD`/`YARD`/`RAIL`/`PORT` idempotente).
   - Validador independente `RailDispatchValidator.java` + testes unitários (`RailDispatchValidatorTest.java`) garantindo: zero dupla reserva temporal de bloco, bloqueio explícito quando desvio/bloco está fechado (`CLOSED`), impedimento de vagão em duas composições simultâneas e bloqueio de acoplamento/desacoplamento com trem em movimento (`MOVING`).
2. **Animação 3D por *arc-length* (`apps/web/src/features/twin/rail/RailYardTwin.tsx`)**:
   - Curvas paramétricas poligonais/Catmull-Rom reparametrizadas por comprimento de arco (`sampleTrackByArcLength`), garantindo espaçamento exato entre locomotiva e vagões, orientação tangencial dos bogies e sinais luminosos derivados diretamente das reservas de bloco do Core.
   - Alternativa 2D completa (diagrama esquemático de blocos + tabela de composições e reservas).
   - Rótulo explícito de ambiente de laboratório/simulação (não é sinalização ferroviária certificada).
