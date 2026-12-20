# Matriz do contrato 1.0

IDs referenciam o contrato na raiz. Gates, cenários, fluxos e metas são controles separados, sem duplicar requisitos funcionais na contagem. Itens transversais indicam a onda de revisão final.

Execute `make test-traceability` para verificar os IDs e listar os resultados por onda. Em clone completo, `python3 -B scripts/check_traceability.py --history` também confere a existência dos commits de cada PASS. A checagem valida a estrutura e os arquivos citados. O mérito de cada aceite depende dos ensaios referenciados.

| ID | Onda | Componente | Teste | Comando | Resultado | Evidência | SHA | Notas |
|---|---|---|---|---|---|---|---|---|
| G0 | 0 | compose.yaml, apps/web, services | foundation.spec.ts | scripts/ci | PASS | [clone](evidence/wave-00/ci.txt), [UI](evidence/wave-00/jobs.png) | 924316c | Podman rootless |
| G1 | 1 | inventory, storage, identity | inventory, catalog, files, foundation | scripts/browser e scripts/integration | PASS | [gate](evidence/wave-01/gate-bb7c74c.txt), [propriedades](evidence/wave-01/ledger-properties.txt) | bb7c74c | 10 aceites, 40 conflitos e 33 posições reconciliadas |
| G2 | 2 | orders, procurement, demand, inventory, apps/web | micro, orders, purchases, quotations, delays, demand, restart | scripts/accept-g2 | PASS | [clone](evidence/wave-02/ci-b2e0781.txt) | b2e0781 | Três pedidos, duplicatas, reservas, custo e reinício |
| G3 | 3 | Produção, inventário, engine, web | kit, schedule, scene, release, execution | scripts/accept-production | PASS | [clone](evidence/wave-03/production-118755e.txt), [regressão V21](evidence/wave-03/quality-1ef3c44.txt) | 118755e | Quantidades, inspeção, programação, incidente, Gantt, cena e reinício |
| G4 | 4 | WMS, produção, estoque, engine e web | kit, warehouse-gate, WMS-01 a 06, TWIN-03, ALG-06 | timeout 1200 scripts/accept-warehouse | PASS | [clone](evidence/wave-04/g4-57f2c38.txt), [3D](evidence/wave-04/g4-57f2c38.png), [amostra](evidence/wave-04/g4-57f2c38.json) | 57f2c38 | Critérios da seção 7. Preparação preservada após reinício. Despacho em G5. |
| G5 | 5 | Transporte, armazém, mapa, cena 3D e portal | dez circuitos, testes de domínio e reinício | scripts/accept-g5 --revision e37369b | PASS | [Onze critérios](evidence/wave-05/g5.md), [conferência](evidence/wave-05/g5-e37369b.txt), [eventos](evidence/wave-05/g5-events-e37369b.txt) | e37369b | Dez clones da mesma revisão. A [regressão](evidence/wave-05/verify-ccb2e2c.txt) usa produto idêntico. |
| G6 | 6 | — | — | — | NOT_RUN | — | — | — |
| G7 | 7 | — | — | — | NOT_RUN | — | — | — |
| G8 | 8 | — | — | — | NOT_RUN | — | — | — |
| G9 | 9 | — | — | — | NOT_RUN | — | — | — |
| G10 | 10 | — | — | — | NOT_RUN | — | — | — |
| IAM-01 | 1 | session.ts, Keycloak | session.spec.ts, foundation.spec.ts | scripts/browser -g IAM-01 | IN_PROGRESS | [sessão](evidence/wave-01/session.txt) | 4016447 | Novos papéis nas ondas de cada módulo |
| IAM-02 | 1 | inventory, identity, apps/web | inventory.spec.ts | scripts/ci | IN_PROGRESS | [clone](evidence/wave-01/ci-f530bb3.txt) | f530bb3 | Parcial. Consultar KNOWN_LIMITATIONS |
| IAM-03 | 1 | administration, Permissions.tsx | permissions.spec.ts | scripts/ci | IN_PROGRESS | [clone](evidence/wave-01/ci-f530bb3.txt) | f530bb3 | Parcial. Consultar KNOWN_LIMITATIONS |
| IAM-04 | 1 | audit, Catalog.tsx | audit.spec.ts | scripts/ci | IN_PROGRESS | [clone](evidence/wave-01/ci-f530bb3.txt) | f530bb3 | Parcial. Consultar KNOWN_LIMITATIONS |
| NET-01 | 1 | network, Network.tsx | network.spec.ts | scripts/ci | IN_PROGRESS | [clone](evidence/wave-01/ci-f530bb3.txt) | f530bb3 | Parcial. Consultar KNOWN_LIMITATIONS |
| NET-02 | 1 | network, Catalog.tsx | network.spec.ts | scripts/ci | IN_PROGRESS | [clone](evidence/wave-01/ci-f530bb3.txt) | f530bb3 | Parcial. Consultar KNOWN_LIMITATIONS |
| NET-03 | 1 | network, Catalog.tsx | catalog.spec.ts | scripts/ci | IN_PROGRESS | [clone](evidence/wave-01/ci-f530bb3.txt) | f530bb3 | Parcial. Consultar KNOWN_LIMITATIONS |
| INV-01 | 1 | inventory, identity, apps/web | inventory.spec.ts | scripts/ci | IN_PROGRESS | [clone](evidence/wave-01/ci-f530bb3.txt) | f530bb3 | Parcial. Consultar KNOWN_LIMITATIONS |
| INV-02 | 1 | Ledger, Inventory | inventory.spec.ts, LedgerIT | scripts/browser e scripts/integration | PASS | [gate](evidence/wave-01/gate-bb7c74c.txt), [propriedades](evidence/wave-01/ledger-properties.txt) | bb7c74c | 10 aceites, 40 conflitos e 33 posições reconciliadas |
| INV-03 | 1 | inventory, identity, apps/web | inventory.spec.ts | scripts/ci | IN_PROGRESS | [clone](evidence/wave-01/ci-f530bb3.txt) | f530bb3 | Parcial. Consultar KNOWN_LIMITATIONS |
| INV-04 | 1 | inventory, identity, apps/web | inventory.spec.ts | scripts/ci | IN_PROGRESS | [clone](evidence/wave-01/ci-f530bb3.txt) | f530bb3 | Parcial. Consultar KNOWN_LIMITATIONS |
| INV-05 | 1 | inventory, identity, apps/web | inventory.spec.ts | scripts/ci | IN_PROGRESS | [clone](evidence/wave-01/ci-f530bb3.txt) | f530bb3 | Parcial. Consultar KNOWN_LIMITATIONS |
| INV-06 | 1 | StockQueries, StockActions.tsx | issues.spec.ts | scripts/ci | IN_PROGRESS | [clone](evidence/wave-01/ci-f530bb3.txt) | f530bb3 | Parcial. Consultar KNOWN_LIMITATIONS |
| ORD-01 | 2 | orders, inventory | orders, micro | scripts/accept-g2 | IN_PROGRESS | [clone](evidence/wave-02/ci-b2e0781.txt) | b2e0781 | [Entrega V36](evidence/wave-05/kit-599c29a.txt) em duas etapas. Falta fechamento. |
| ORD-02 | 2 | orders, demand, inventory | orders, demand, micro | scripts/accept-g2 | IN_PROGRESS | [clone](evidence/wave-02/ci-b2e0781.txt) | b2e0781 | ATP físico e projeção separados. Falta promessa sobre plano viável |
| ORD-03 | 2 | orders, integration | orders, micro | scripts/accept-g2 | IN_PROGRESS | [clone](evidence/wave-02/ci-b2e0781.txt) | b2e0781 | Portal, filtros e eventos comerciais. Faltam eventos posteriores |
| ORD-04 | 2 | demand, Demand.tsx | DemandProjectionTest, demand | scripts/accept-g2 | PASS | [clone](evidence/wave-02/ci-b2e0781.txt) | b2e0781 | [Histórico](evidence/wave-02/demand-history.png) e [projeção](evidence/wave-02/demand-plan.png) |
| PUR-01 | 2 | procurement, manufacturing, PurchaseNeeds | purchases, quotations, material-needs | scripts/browser -g PUR-01 e scripts/integration | PASS | [ensaios](evidence/wave-03/needs-778c6ec.txt), [fila](evidence/wave-03/material-purchase.png), [cotação](evidence/wave-02/quote.png) | 778c6ec | Manual e por MRP, alçada, emissão, limites, oferta errada, repetição e saldo alterado |
| PUR-02 | 2 | procurement, inventory, Purchases.tsx | purchases, inventory | scripts/accept-g2 | IN_PROGRESS | [clone](evidence/wave-02/ci-b2e0781.txt) | b2e0781 | [Recebimento e devolução](evidence/wave-02/po-ui.png). Falta ensaio integrado de inspeção do lote comprado |
| PUR-03 | 2 | procurement, orders, demand | SupplyDelayIT, delays, quotations | scripts/accept-g2 | IN_PROGRESS | [clone](evidence/wave-02/ci-b2e0781.txt) | b2e0781 | [Ranking](evidence/wave-02/ranking.png) e [risco](evidence/wave-02/delay.png) do mesmo SKU. Propagação por BOM pendente |
| MFG-01 | 3 | Materials.java, V14, Materials.tsx | materials.spec.ts | scripts/browser -g MFG-01 | IN_PROGRESS | [ensaio](evidence/wave-03/materials-fa7fbfc.txt), [kit](evidence/wave-03/bom-kit.png), [editor](evidence/wave-03/bom-editor.png), [móvel](evidence/wave-03/bom-mobile.png) | fa7fbfc | Versões, unidades, ciclos e concorrência. MRP em fea4ef6. Ordem com receita congelada em [acf0038](evidence/wave-03/factory-acf0038.txt) |
| MFG-02 | 3 | V17, Factory, Schedules, ShopCalendar, Gantt | FactoryIT, ShopCalendarTest, schedule.spec.ts | scripts/browser -g MFG-02 | IN_PROGRESS | [ensaio](evidence/wave-03/factory-acf0038.txt) | acf0038 | Turnos, capacidade, operações, setup, alternativas, paradas, versões e [Gantt](evidence/wave-03/factory-gantt.png) |
| MFG-03 | 3 | V17–22, Releases, Execution, ProductionStock, WorkDetail | release, execution, kit | scripts/accept-production | IN_PROGRESS | [apontamento](evidence/wave-03/execution-23bc66d.txt), [retrabalho](evidence/wave-03/rework.png) | 118755e | Baixa FEFO, encerramento, falha em execução e retrabalho manual |
| MFG-04 | 3 | V19, V21, Execution, WorkDetail | execution, kit | scripts/accept-production | PASS | [kit](evidence/wave-03/production-118755e.txt), [ocorrência](evidence/wave-03/production-failure.png), [reinspeção](evidence/wave-03/rework.png) | 118755e | Inspeção, genealogia, retrabalho, descarte e concorrência |
| MFG-05 | 3 | V17–22, Factory, Schedules, ShopCalendar, Gantt | schedule, execution, release | scripts/accept-production | PASS | [ensaio](evidence/wave-03/production-118755e.txt), [realocação](evidence/wave-03/replanning.png) | 118755e | Falha com operação fixa, manutenção com alternativa e capacidade inviável |
| MFG-06 | 3 | ProductionMetrics.java, ProductionMetrics.tsx | ProductionMetricsTest, kit, execution | scripts/accept-production | IN_PROGRESS | [indicadores](evidence/wave-03/kit-metrics.png), [clone](evidence/wave-03/production-118755e.txt) | 118755e | Por ordem, com utilização ponderada por janela líquida e OEE de primeira passagem |
| WMS-01 | 4 | V23, Warehouse, WarehouseEditor | WarehouseIT, warehouse.spec | scripts/test-ledger e scripts/browser -g WMS-01 | PASS | [ensaio](evidence/wave-04/layout-9d45d4b.txt), [planta](evidence/wave-04/warehouse-layout.png), [lotes](evidence/wave-04/warehouse-stock.png) | 9d45d4b | Geometria, massa, volume, SKU e capacidade entre lotes concorrentes |
| WMS-02 | 4 | V24, Putaway, Ledger | putaway.spec | scripts/browser -g WMS-02 e scripts/integration | PASS | [ensaio](evidence/wave-04/putaway-aacbbec.txt), [decisão](evidence/wave-04/putaway.png) | aacbbec | Quarentena, giro, rejeição, temperatura, divisão e conservação do lote |
| WMS-03 | 4 | V25–V26, Picking, PickExecution, PickStock, Counts, PickTasks | picking, pick-execution, inventory | scripts/browser -g 'ALG-06\|WMS-03\|INV-05' e scripts/integration | PASS | [rotas](evidence/wave-04/picking-8248a5f.txt), [execução](evidence/wave-04/execution-d03734d.txt), [aprovação](evidence/wave-04/short-pick.png) | d03734d | Dois pedidos, cancelamento, concorrência, contagem obsoleta e aprovação independente |
| WMS-04 | 4 | V27, Packing, UnitFit, PackageCode | PackingTest e packing.spec | scripts/browser -g WMS-04 e scripts/integration | PASS | [execução](evidence/wave-04/packing-398fe03.txt), [etiqueta](evidence/wave-04/label-398fe03.png) | 398fe03 | Dois lotes, divisão, empilhamento, leitura do QR, concorrência e invalidação |
| WMS-05 | 4 | V28, Docks, dock_candidate | packing.spec e scripts/integration | scripts/browser -g WMS-05 | PASS | [execução](evidence/wave-04/docks-dccf8e5.txt), [agenda](evidence/wave-04/dock-dccf8e5.png) | dccf8e5 | Janelas, fila, conferência e invalidação. [Repetição em clone novo](evidence/wave-05/kit-30f86f1.txt). [Baixa por tarefa](evidence/wave-05/kit-dispatch-30f86f1.txt) e [ADR 044](adr/044-domestic-dispatch.md). |
| WMS-06 | 4 | WarehouseReport, WarehouseTwin, warehouseScene, Warehouse | packing, pick-execution, warehouseScene.test | scripts/browser -g WMS-06 e npm --prefix apps/web test | PASS | [testes](evidence/wave-04/metrics-8347fcc.txt), [painel](evidence/wave-04/metrics-8347fcc.png) | 8347fcc | [ADR 035](adr/035-warehouse-report.md). Ocupação ponderada, coleta por hora, acurácia, prazos e divergências. |
| TMS-01 | 5 | V29, Fleet.java, Fleet.tsx | fleet.spec.ts, scripts/integration | timeout 900 scripts/accept-fleet | PASS | [clone](evidence/wave-05/fleet-428ad53.txt) | 428ad53 | [ADR 036](adr/036-fleet.md). Cadastro, agenda, intervalos, concorrência, acesso e reinício. Não reserva viagens. |
| TMS-02 | 5 | V30–34, Loads, LoadFit, CargoRuns, TripBinding | LoadFitTest, load.ts, multi-gate, dispatch-gate | ATLAS_MULTI_GATE=1 scripts/accept-warehouse | PASS | [duas vans](evidence/wave-05/kit-double-f65a657.txt), [despacho](evidence/wave-05/kit-return-1bc8e08.txt), [unidades](evidence/wave-05/cost-4c6c514.txt) | 4c6c514 | [Atribuição exclusiva](adr/038-transport-loads.md) e [janela comum](adr/051-dispatch-window.md). Prévia, massa, orientação, temperatura, prioridade, serviço, arranjo e saída. [Corrida e reabertura](evidence/wave-05/transport-a0bc06c.txt). |
| TMS-03 | 5 | V41, RouteRuns, RoutePlanner, RouteValidation, Trips, routing_solver | depot-gate, RouteDepotsTest, route-gate, multi-gate | timeout 900 scripts/accept-depots | PASS | [duas origens](evidence/wave-05/kit-regional-e32136c.txt), [mapa](evidence/wave-05/regional-e32136c.png), [restrições e omissões](evidence/wave-05/kit-return-1bc8e08.txt), [duas vans](evidence/wave-05/kit-double-f65a657.txt) | e32136c | [ADR 054](adr/054-regional-routes.md). FAB-01 e CD-01 no grafo micro, um serviço por cálculo. Cada veículo coleta na própria origem. Permissão parcial oculta a proposta. |
| TMS-04 | 5 | V42, RoutePlanner, RouteMap, RouteValidation, TripSchedules | route-map, routeScene.test, delivery-gate | ATLAS_RETIME_GATE=1 scripts/accept-warehouse | PASS | [custos](evidence/wave-05/kit-cost-4555158.txt), [histórico](evidence/wave-05/kit-cost-history-4c6c514.txt), [replanejamento e reinício](evidence/wave-05/kit-schedule-99999be.txt) | 99999be | [Aprovação](evidence/wave-05/trips-8654d9d.png), [mapa e parcelas](evidence/wave-05/map-cost-4555158.png). [Revisão temporal](evidence/wave-05/schedule-99999be.png) preserva coleta, traçado e ordem. [ADR 055](adr/055-trip-schedule.md). |
| TMS-05 | 5 | V33–36, V43, Trips, TripBinding, TripFailures, TripBoard | trip-gate, trip-conflict, delivery-gate, failure-gate | ATLAS_FAILURE_GATE=1 scripts/accept-warehouse | PASS | [viagens](evidence/wave-05/kit-trips-177bb63.txt), [falha e reinício](evidence/wave-05/kit-failure-ba37407.txt) | ba37407 | [ADR 043](adr/043-trip-approval.md). Planejamento, aprovação, cancelamento e exclusividade. [Despacho doméstico](evidence/wave-05/dispatch-30f86f1.json). [Execução V36](adr/046-trip-execution.md), [entrega parcial e conclusão](evidence/wave-05/kit-599c29a.txt). [Autorização](adr/056-trip-failure.md), [custódia mantida](evidence/wave-05/failure-ba37407.png). |
| TMS-06 | 5 | V35–38, DriverPortal, TripExecution, Telemetry | driver-portal, delivery-gate, telemetry-gate | ATLAS_RETURN_GATE=1 scripts/accept-warehouse e ATLAS_DRIVER_GATE=1 scripts/accept-warehouse | PASS | [portal móvel](evidence/wave-05/kit-1009017.txt), [repetição e telemetria](evidence/wave-05/kit-return-1bc8e08.txt), [persistência](evidence/wave-05/kit-cost-history-4c6c514.txt) | 4c6c514 | [Custódia](adr/045-driver-portal.md), titularidade, 390 px, confirmação repetida com a mesma chave, duplicação com nova chave recusada, [amostras fora de ordem](adr/047-simulated-telemetry.md). Cobertura de reenvio do mesmo comando, sem fila offline durável. |
| TMS-07 | 5 | V38, V40, V44–53, TransportIncidents, Fleet, RescueAssignments, RescueTravel, RecoveryPlans, RecoveryExecution, FieldReturn, DepotFaults | driver-portal, incident-gate, rescue-gate, travel-gate, handover-gate, recovery-gate, relief-gate, release-rescue, field-return, depot-fault, check-depot-lock | scripts/accept-g5 --revision e37369b | PASS | [Cenários conjuntos](evidence/wave-05/g5-e37369b.txt), [eventos](evidence/wave-05/g5-events-e37369b.txt), [desvio aprovado](evidence/wave-05/road-e37369b.png), [nova tentativa](evidence/wave-05/retry-e37369b.png), [reparo e reincidência](evidence/wave-05/kit-1009017.txt), [reserva](evidence/wave-05/kit-rescue-3783672.txt), [encontro](evidence/wave-05/kit-travel-265f496.txt), [custódia](evidence/wave-05/kit-handover-d2d09f3.txt), [aprovação](evidence/wave-05/kit-plan-c6e78e9.txt), [entrega](evidence/wave-05/kit-relief-3b3d4b9.txt), [janela vencida](evidence/wave-05/kit-expired-3b3d4b9.txt), [migração](evidence/wave-05/kit-upgrade-23af30c.txt), [liberação](evidence/wave-05/kit-release-12d7257.txt), [reparo](evidence/wave-05/kit-field-23af30c.txt), [regressão](evidence/wave-05/verify-ded9cfd.txt), [pane antes do despacho](evidence/wave-05/kit-depot-05e27a3.txt), [reincidência](evidence/wave-05/kit-successor-586100b.txt), [conflito](evidence/wave-05/lock-b6a5dc4.txt), [cobertura da API](evidence/wave-05/kit-limits-901440c.txt), [regressão V51](evidence/wave-05/verify-586100b.txt), [desvio](evidence/wave-05/detour-ba77cdb.txt), [autorizações](evidence/wave-05/permit-7b0d857.txt), [segunda tentativa](evidence/wave-05/kit-retry-resumed-e37369b.txt) | e37369b | [Execução](adr/061-recovery-execution.md), [liberação](adr/062-rescue-release.md) e [reparo em campo](adr/063-field-repair.md). [Pane na base](adr/064-depot-fault.md). [Atraso e interdição](adr/065-incident-detour.md) e [recusa e extensão](adr/066-recovery-permit.md) validados com aprovação, bloqueio e retorno físico. S03 é da simulação na Onda 8. |
| TMS-08 | 5 | V39, TransportPerformance, TripExpenses, TransportIndicators, RouteIndicators | performance-gate, TransportPerformanceIT, routeMetrics.test, transportMetrics.test | scripts/test-ledger, npm --prefix apps/web test e ATLAS_RETURN_GATE=1 scripts/accept-warehouse | PASS | [retorno](evidence/wave-05/kit-return-1bc8e08.txt), [OTIF](evidence/wave-05/otif-a3f62ba.txt), [operação](evidence/wave-05/return-metrics-1bc8e08.png), [simulações](evidence/wave-05/kit-simulations-844e488.txt) | 844e488 | [ADR 048](adr/048-transport-indicators.md) e [ADR 053](adr/053-route-indicators.md). OTIF positivo em banco isolado. [Abas separadas](evidence/wave-05/simulations-844e488.png), nenhuma escrita, tarifas previstas separadas da despesa operacional. |
| PRT-01 | 6 | — | — | — | NOT_STARTED | — | — | — |
| PRT-02 | 6 | — | — | — | NOT_STARTED | — | — | — |
| PRT-03 | 6 | — | — | — | NOT_STARTED | — | — | — |
| PRT-04 | 6 | — | — | — | NOT_STARTED | — | — | — |
| PRT-05 | 6 | — | — | — | NOT_STARTED | — | — | — |
| PRT-06 | 6 | — | — | — | NOT_STARTED | — | — | — |
| PLN-01 | 7 | — | — | — | NOT_STARTED | — | — | — |
| PLN-02 | 7 | — | — | — | NOT_STARTED | — | — | — |
| PLN-03 | 7 | — | — | — | NOT_STARTED | — | — | — |
| PLN-04 | 7 | — | — | — | NOT_STARTED | — | — | — |
| PLN-05 | 7 | — | — | — | NOT_STARTED | — | — | — |
| PLN-06 | 7 | — | — | — | NOT_STARTED | — | — | — |
| SIM-01 | 8 | — | — | — | NOT_STARTED | — | — | — |
| SIM-02 | 8 | — | — | — | NOT_STARTED | — | — | — |
| SIM-03 | 8 | — | — | — | NOT_STARTED | — | — | — |
| SIM-04 | 8 | — | — | — | NOT_STARTED | — | — | — |
| SIM-05 | 8 | — | — | — | NOT_STARTED | — | — | — |
| SIM-06 | 8 | — | — | — | NOT_STARTED | — | — | — |
| FIN-01 | 9 | — | — | — | NOT_STARTED | — | — | — |
| FIN-02 | 9 | — | — | — | NOT_STARTED | — | — | — |
| FIN-03 | 9 | — | — | — | NOT_STARTED | — | — | — |
| REP-01 | 9 | — | — | — | NOT_STARTED | — | — | — |
| REP-02 | 9 | — | — | — | NOT_STARTED | — | — | — |
| REP-03 | 9 | — | — | — | NOT_STARTED | — | — | — |
| ALG-01 | 3 | materials.py, material_check.py, MaterialRuns, MaterialPlan | test_materials, MaterialsIT, mrp.spec.ts | make test-unit test-integration e scripts/browser -g ALG-01 | IN_PROGRESS | [testes](evidence/wave-03/mrp-fea4ef6.txt), [tela](evidence/wave-03/mrp-kit.png) | fea4ef6 | 30 A e 15 B. Limites de horizonte na ADR 018. [Conversão](evidence/wave-03/needs-778c6ec.txt) em 778c6ec |
| ALG-02 | 3 | schedule_solver, schedule_check | test_scheduling e schedule_benchmark | uv run --frozen python -m atlas_engine.schedule_benchmark | IN_PROGRESS | [tempo](evidence/wave-03/perf-03-33a764c.txt), [resultado](evidence/wave-03/schedule-33a764c.json) | 33a764c | Solver, referência e validação no Core em [acf0038](evidence/wave-03/factory-acf0038.txt) |
| ALG-03 | 7 | — | — | — | NOT_STARTED | — | — | — |
| ALG-04 | 5 | RouteRuns, RouteValidation, routing_solver, routing_check | test_routing, RouteValidationTest, route-gate, multi-gate | make test-unit e ATLAS_MULTI_GATE=1 scripts/accept-warehouse | PASS | [duas vans](evidence/wave-05/kit-double-f65a657.txt), [testes de algoritmo](evidence/wave-05/algorithms-4c6c514.txt), [repetição da v1](evidence/wave-05/kit-replay-6cfac62.txt) | 4c6c514 | [ADR 052](adr/052-routing-ties.md). Grafo, restrições, custos, janelas, elegibilidade, frota e omissões. O solver aceita múltiplas bases. Integração por base em TMS-03. |
| ALG-05 | 5 | cargo_solver, cargo_check, CargoValidation | test_cargo, CargoValidationTest, load.ts, cargo-gate | make test-unit e ATLAS_RETURN_GATE=1 scripts/accept-warehouse | PASS | [testes de algoritmo](evidence/wave-05/algorithms-4c6c514.txt), [arranjo e saída](evidence/wave-05/kit-return-1bc8e08.txt), [duas vans](evidence/wave-05/kit-double-f65a657.txt) | 4c6c514 | [ADR 040](adr/040-cargo-jobs.md). Porta, rotação, colisão, massa, acesso, apoio, omissões e verificador de cada alternativa. Heurística sem garantia de ótimo. |
| ALG-06 | 4 | Walkway, picking_solver, picking_check, PickValidation | test_picking, WalkwayTest, picking.spec | make test-unit e scripts/browser -g ALG-06 | PASS | [ensaio](evidence/wave-04/picking-8248a5f.txt), [rota](evidence/wave-04/pick-route.png) | 8248a5f | Viagens com retorno, referência, capacidade e validação independente |
| ALG-07 | 6 | — | — | — | NOT_STARTED | — | — | — |
| ALG-08 | 8 | — | — | — | NOT_STARTED | — | — | — |
| ALG-09 | 7 | — | — | — | NOT_STARTED | — | — | — |
| TWIN-01 | 5 | NetworkCenter, NetworkMap, orderPaths, routeScene | network-center, network-warehouse, route-map, orderPaths.test | scripts/browser -g TWIN-01 e ATLAS_RETURN_GATE=1 scripts/accept-warehouse | PASS | [planta](evidence/wave-05/kit-shape-4573075.txt), [pedido](evidence/wave-05/kit-return-1bc8e08.txt), [viagem](evidence/wave-05/kit-cost-history-4c6c514.txt) | 4c6c514 | [ADR 050](adr/050-network-center.md). [Rede](evidence/wave-05/network-6f9ae53.txt), [geometria renderizada](evidence/wave-05/network-warehouse-4573075.png), telemetria simulada e percurso. Medição em GPU separada. |
| TWIN-02 | 3 | V20, FactoryScene, ShopFloor, FactoryTwin | FactoryIT, factoryScene.test, scene.spec, kit.spec | scripts/accept-production | IN_PROGRESS | [3D](evidence/wave-03/factory-scene.png), [tabela](evidence/wave-03/factory-fallback.png), [fila](evidence/wave-03/kit-progress.png) | 118755e | Calendário, SSE, seleção, histórico e recarga. Pendentes transferências e desempenho da cena |
| TWIN-03 | 4 | Warehouse, WarehouseTwin, warehouseScene, pickTrack, Forklift | warehouse-twin, warehouse-fallback, picking, pick-execution, pickTrack.test | scripts/browser -g 'TWIN-03\|WMS-03\|ALG-06' e npm --prefix apps/web test | PASS | [inspeção](evidence/wave-04/twin-90888a5.txt), [movimentos](evidence/wave-04/travel-17d499a.txt), [trajeto](evidence/wave-04/travel-17d499a.png) | 17d499a | Reprodução do grafo validado. Saldos de origem e destino reconciliados após coleta. Métricas globais de GPU pendentes |
| TWIN-04 | 5 | CargoTwin, CargoStudio, cargoScene | cargoScene.test.ts, load.ts, cargo-gate | scripts/browser -g TMS-02 e ATLAS_CARGO_GATE=1 scripts/accept-warehouse | PASS | [interação](evidence/wave-05/controls-f41609c.txt), [390 px](evidence/wave-05/cargo-mobile-8b41476.png), [duas caixas](evidence/wave-05/kit-b27004f.txt), [matrizes](evidence/wave-05/kit-b27004f.json) | f41609c | Modelo retangular da ADR 040. Corte por origem Z. Inclui perda e indisponibilidade inicial do WebGL. Sem edição manual opcional. PERF de GPU separado. |
| TWIN-05 | 6 | — | — | — | NOT_STARTED | — | — | — |
| TWIN-06 | 8 | — | — | — | NOT_STARTED | — | — | — |
| SEC-01 | 10 | services, apps/web | foundation.spec.ts | scripts/ci | IN_PROGRESS | [G0](evidence/wave-00/ci.txt) | 924316c | Evidência parcial |
| SEC-02 | 10 | services, apps/web | foundation.spec.ts | scripts/ci | IN_PROGRESS | [G0](evidence/wave-00/ci.txt) | 924316c | Evidência parcial |
| SEC-03 | 10 | — | — | — | NOT_STARTED | — | — | — |
| SEC-04 | 10 | — | — | — | NOT_STARTED | — | — | — |
| SEC-05 | 10 | — | — | — | NOT_STARTED | — | — | — |
| SEC-06 | 10 | — | — | — | NOT_STARTED | — | — | — |
| REL-01 | 10 | services, apps/web | foundation.spec.ts | scripts/ci | IN_PROGRESS | [G0](evidence/wave-00/ci.txt) | 924316c | Evidência parcial |
| REL-02 | 10 | — | — | — | NOT_STARTED | — | — | — |
| REL-03 | 10 | — | — | — | NOT_STARTED | — | — | — |
| REL-04 | 10 | services, apps/web | foundation.spec.ts | scripts/ci | IN_PROGRESS | [G0](evidence/wave-00/ci.txt) | 924316c | Evidência parcial |
| PERF-01 | 10 | — | — | — | NOT_RUN | — | — | — |
| PERF-02 | 10 | routing | transport_benchmark | python -m atlas_engine.transport_benchmark | PASS | [3 sementes](evidence/wave-05/performance-a0bc06c.json) | a0bc06c | Pior 27,005 s, validação abaixo de 1 ms. 100 visitas na micro, 20 veículos. |
| PERF-03 | 10 | schedule_solver, schedule_check | test_scheduling e schedule_benchmark | uv run --frozen python -m atlas_engine.schedule_benchmark | PASS | [tempo](evidence/wave-03/perf-03-33a764c.txt), [resultado](evidence/wave-03/schedule-33a764c.json) | 33a764c | Host, 30.005,01 ms com 100 operações em 12 máquinas. Empate com EDD |
| PERF-04 | 10 | cargo | transport_benchmark | python -m atlas_engine.transport_benchmark | PASS | [3 sementes](evidence/wave-05/performance-a0bc06c.json) | a0bc06c | Pior 0,644 s. 198 posicionados, dois impossíveis. |
| PERF-05 | 10 | — | — | — | NOT_RUN | — | — | — |
| PERF-06 | 10 | — | — | — | NOT_RUN | — | — | — |
| PERF-07 | 10 | — | — | — | NOT_RUN | — | — | — |
| PERF-08 | 10 | FactoryScene, FactoryTwin | factory-latency.spec.ts | ATLAS_SCENE_BENCHMARK=1 timeout 265 scripts/browser -g PERF-08 | PASS | [amostras](evidence/wave-03/factory-latency-0151778.json) | 0151778 | Três séries. P95 mediano 836 ms, pior 850 ms. Reconexão na revisão 129 |
| UX-01 | 9 | — | — | — | NOT_STARTED | — | — | — |
| UX-02 | 9 | — | — | — | NOT_STARTED | — | — | — |
| MAINT-01 | 10 | services, apps/web | foundation.spec.ts | scripts/ci | IN_PROGRESS | [G0](evidence/wave-00/ci.txt) | 924316c | Evidência parcial |
| MAINT-02 | 10 | services, apps/web | foundation.spec.ts | scripts/ci | IN_PROGRESS | [G0](evidence/wave-00/ci.txt) | 924316c | Evidência parcial |
| E2E-01 | 1 | network, Catalog.tsx | catalog.spec.ts | scripts/ci | PASS | [clone](evidence/wave-01/ci-f530bb3.txt) | f530bb3 | Cadastro, CSV e auditoria |
| E2E-02 | 1 | identity, storage, inventory | inventory, files, foundation | scripts/browser e scripts/integration | PASS | [gate](evidence/wave-01/gate-bb7c74c.txt), [propriedades](evidence/wave-01/ledger-properties.txt) | bb7c74c | 10 aceites, 40 conflitos e 33 posições reconciliadas |
| E2E-03 | 10 | orders, procurement, manufacturing, inventory | kit.spec.ts | scripts/accept-production | PASS | [clone](evidence/wave-03/production-118755e.txt) | 118755e | 20 kits a 2.500 centavos, inspeções, genealogia e reservas conferidas após reinício |
| E2E-04 | 10 | WMS, Trips, DispatchStock, WarehouseTwin | dispatch-gate | ATLAS_DISPATCH_GATE=1 scripts/accept-warehouse | IN_PROGRESS | [12 kits](evidence/wave-05/kit-dispatch-30f86f1.txt) | 30f86f1 | [Clone novo](evidence/wave-05/kit-30f86f1.txt) com reinício (0). Revalidar na bateria G10. |
| E2E-05 | 10 | V36, TripExecution | delivery-gate | ATLAS_DELIVERY_GATE=1 scripts/accept-warehouse | IN_PROGRESS | [clone](evidence/wave-05/kit-599c29a.txt) | 599c29a | 6 de 12, dois comprovantes e viagem concluída. Revalidar em G10. |
| E2E-06 | 10 | — | — | — | NOT_RUN | — | — | — |
| E2E-07 | 10 | — | — | — | NOT_RUN | — | — | — |
| E2E-08 | 10 | — | — | — | NOT_RUN | — | — | — |
| E2E-09 | 10 | — | — | — | NOT_RUN | — | — | — |
| E2E-10 | 10 | — | — | — | NOT_RUN | — | — | — |
| E2E-11 | 10 | — | — | — | NOT_RUN | — | — | — |
| E2E-12 | 1 | inventory, procurement | inventory, purchases, quotations | scripts/accept-g2 | IN_PROGRESS | [clone](evidence/wave-02/ci-b2e0781.txt) | b2e0781 | Reservas e compras concorrentes. Faltam docas, slots e repetição de entrega |
| E2E-13 | 1 | inventory, identity, apps/web | inventory.spec.ts | scripts/ci | IN_PROGRESS | [clone](evidence/wave-01/ci-f530bb3.txt) | f530bb3 | Parcial. Consultar KNOWN_LIMITATIONS |
| E2E-14 | 10 | — | — | — | NOT_RUN | — | — | — |
| E2E-15 | 1 | inventory, identity, apps/web | inventory.spec.ts | scripts/ci | IN_PROGRESS | [clone](evidence/wave-01/ci-f530bb3.txt) | f530bb3 | Parcial. Consultar KNOWN_LIMITATIONS |
| E2E-16 | 10 | — | — | — | NOT_RUN | — | — | — |
| S00 | 8 | — | — | — | NOT_RUN | — | — | — |
| S01 | 8 | — | — | — | NOT_RUN | — | — | — |
| S02 | 8 | — | — | — | NOT_RUN | — | — | — |
| S03 | 8 | — | — | — | NOT_RUN | — | — | — |
| S04 | 8 | — | — | — | NOT_RUN | — | — | — |
| S05 | 8 | — | — | — | NOT_RUN | — | — | — |
| S06 | 8 | — | — | — | NOT_RUN | — | — | — |
| S07 | 8 | — | — | — | NOT_RUN | — | — | — |
| S08 | 8 | — | — | — | NOT_RUN | — | — | — |
| S09 | 8 | — | — | — | NOT_RUN | — | — | — |
| E2E-A | 9 | — | — | — | NOT_RUN | — | — | — |
| E2E-B | 9 | — | — | — | NOT_RUN | — | — | — |
| E2E-C | 9 | — | — | — | NOT_RUN | — | — | — |
