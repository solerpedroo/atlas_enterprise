# ADR 090 — Navegação Multiagente (L1), Tráfego e Simulation Theater 3D (Ondas 3D-13 e 3D-15)

- **Data:** 2026-12-26
- **Status:** Aceito
- **Requisitos cobertos:** `NAV-01`–`NAV-08`, `SIM3D-01`–`SIM3D-05`, `DT-S00`–`DT-S13`, `PERF3D-03`, `PERF3D-07`, `PERF3D-12`

## Contexto

O contrato exige navegação espacial determinística sobre grafo dirigido com validação independente de percurso, reservas espaço-temporais de nós e arestas, detecção de deadlock via grafo *wait-for* e resolução determinística, gerenciamento de bateria/recarga de AMRs, tráfego rodoviário sintético com car-following/semáforos/lane closure, capacidade de simular 1.000+ agentes lógicos em lote separadamente dos 100–200 objetos físicos/articulados próximos, e integração ao Simulation Theater 3D com `DT-S00`–`DT-S13` e busca por checkpoint+delta (`<= 2 s` em 10.000+ eventos).

## Decisão

1. **Motor de Navegação e Reservas Espaço-Temporais (`apps/web/src/features/twin/engine/navigation/multiAgentNav.ts` + Python `services/engine/atlas_engine/spatial_nav.py`)**:
   - Busca A* com heurística euclidiana admissível + validador independente `verifyPath()` que confirma conectividade de arestas, elegibilidade de agente, largura mínima e ausência de travessia em arestas bloqueadas/fechadas.
   - Tabela de reservas espaço-temporais por nó/aresta `(resourceId, startMs, endMs, agentId)` com prioridade/aging e detector de ciclos no grafo *wait-for* (`detectDeadlocks()`); resolução determinística por recuo para nó livre adjacente ou replanejamento com penalidade da aresta disputada (nunca descartando a demanda).
   - Máquina de estados de agente (`idle`, `assigned`, `en_route`, `waiting`, `picking`, `delivering`, `charging`, `maintenance`, `blocked`) com consumo/recarga de bateria AMR e detector de *starvation*.
   - Modelo de tráfego rodoviário car-following (`IDM` simplificado / headway mínimo + semáforo cíclico + bloqueio de faixa com recálculo de ETA).
   - Benchmark batch dedicado provando 1.000 agentes lógicos em horizonte de 24h sem OOM e com orçamento de tempo real medido (`PERF3D-03`, `PERF3D-12`).

2. **Simulation Theater 3D Unificado (`apps/web/src/features/twin/theater/SimulationTheater3D.tsx`)**:
   - Estende o `SimulationTheater.tsx` original e adiciona palco 3D sincronizado ao relógio lógico SimPy (play/pause/step/seek, velocidades `0.5x/1x/5x/20x`), suportando os 14 cenários obrigatórios `DT-S00`–`DT-S13`, comparação baseline vs falha com KPIs auditáveis e prova de invariância operacional por hash SHA-256 (`REL3D-04`).
