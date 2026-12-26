# Matriz de Rastreabilidade — Atlas Digital Twin Engine (Ondas 3D-00 a 3D-18)

Contrato normativo: `Atlas_Digital_Twin_Engine_Advanced_3D_Implementation_Plan.md`.
Legenda de status: `NOT_STARTED` · `IN_PROGRESS` · `PASS` · `FAIL` · `NOT_RUN` · `BLOCKED` (`DEFERRED` apenas SHOULD).
Regra: nenhum `PASS` sem execução real, exit code `0`, commit SHA e evidência verificável em `docs/evidence/3d-XX/`.

## Gates das 19 Ondas (19/19 PASS)

| Gate | Onda | Escopo | Referência Principal | Evidência | Status |
|---|---|---|---|---|---|
| G3D-00 | 3D-00 | Auditoria inicial, baseline, smoke, hardware/GPU e backlog | `a11db33` | `docs/3d/EXECUTION_STATE.md`, `docs/3d/VISUAL_AUDIT.md`, `docs/evidence/3d-00/` | PASS |
| G3D-01 | 3D-01 | Arquitetura do motor, API cenas/drafts, TwinSnapshotV2, fallback 2D | `V67`, `TwinSceneController.java` | `docs/evidence/3d-01/g3d-01-summary.json`, `workbench-3d.png`, `workbench-2d-fallback.png` | PASS |
| G3D-02 | 3D-02 | Pipeline de modelagem GLB e ≥38 famílias + Asset Library | `build_assets.mjs` (40 famílias) | `docs/evidence/3d-02/g3d-02-summary.json`, `asset-*.png`, `factory-glb-scene.png` | PASS |
| G3D-03 | 3D-03 | Motor físico Rapier 3D WASM, colisões, joints e Physics Lab | `rapierEngine.ts`, `PhysicsLab.tsx` | `docs/evidence/3d-03/g3d-03-summary.json`, `physics-*.png`, Vitest 5/5 | PASS |
| G3D-04 | 3D-04 | Rigging, animações paramétricas, IK 6-DOF e Mechanism Viewer | `ikSolver.ts`, `motionEvaluator.ts` | `docs/evidence/3d-04/g3d-04-summary.json`, `mechanism-*.png`, Vitest 3/3 | PASS |
| G3D-05 | 3D-05 | Scene Studio: editor, gizmos, undo/redo ≥50, validação server, aprovação | `SceneStudio.tsx`, `history.ts` | `docs/evidence/3d-05/g3d-05-summary.json`, `scene-studio-*.png`, Vitest 60/60 | PASS |
| G3D-06 | 3D-06 | Network World: chunks/LOD, origin rebasing, drill-in macro/micro | `NetworkWorld3D.tsx` (`098b08c`) | `docs/evidence/3d-06/g3d-06-summary.json`, `world-normal.png`, `world-lane-blocked.png` | PASS |
| G3D-07 | 3D-07 | Smart Factory: braço articulado IK, CNC/prensa/AGV, KIT-A 20 un. | `SmartFactory3D.tsx` (`5293e55`) | `docs/evidence/3d-07/g3d-07-summary.json`, `factory-running.png`, `factory-fault-dts01.png` | PASS |
| G3D-08 | 3D-08 | Robotized Warehouse: racks, AMR/AGV, empilhadeira, AS/RS, ≥1k bins | `RobotizedWarehouse3D.tsx` (`fb26b86`) | `docs/evidence/3d-08/g3d-08-summary.json`, `warehouse-demo.png`, `warehouse-stress-1080.png` | PASS |
| G3D-09 | 3D-09 | Cargo Engineering: veículos 3D, editor manual, COM/apoios, lab frenagem | `CargoEngineering3D.tsx` (`6b59854`) | `docs/evidence/3d-09/g3d-09-summary.json`, `cargo-demo-valid.png`, `cargo-invalid-overlap.png`, `cargo-200-boxes.png` | PASS |
| G3D-10 | 3D-10 | Port Digital Twin: navio, STS/RTG, 20+ movimentos, stress 2k contêineres | `PortTerminal3D.tsx` (`73e8c54`) | `docs/evidence/3d-10/g3d-10-summary.json`, `port-demo.png`, `port-stress-2040.png` | PASS |
| G3D-11 | 3D-11 | Rail Yard: módulo Core rail, reservas de bloco, arc-length, transbordo | `V68`, `RailYardController.java`, `RailYard3D.tsx` (`4dc1930`) | `docs/evidence/3d-11/g3d-11-summary.json`, `rail-yard-3d.png`, `rail-transfer-confirmed.png` | PASS |
| G3D-12 | 3D-12 | Data Center Twin: rack 42U, métricas read-only OBSERVED vs SIMULATED | `V69`, `DcMetricsAdapter.java`, `DataCenter3D.tsx` (`30ecd57`) | `docs/evidence/3d-12/g3d-12-summary.json`, `datacenter-42u.png`, `datacenter-thermal-sim.png` | PASS |
| G3D-13 | 3D-13 | Navegação multiagente, reservas espaço-temporais, deadlock, 1k agentes | `multiAgentNav.ts`, `MultiAgentTrafficLab.tsx` (`dc3636b`) | `docs/evidence/3d-13/g3d-13-agents-bench.json`, `g3d-13-ui-summary.json`, `nav-1k-agents.png` | PASS |
| G3D-14 | 3D-14 | Integração E2E transversal + cadeia KIT-A doméstica e exportação rail/porto | `make test-integration`, `make test-3d-e2e`, `scripts/browser` | `make test-unit` + `make test-integration` + `make test-3d-e2e` (15/15) + E2E originais exit 0 | PASS |
| G3D-15 | 3D-15 | Simulation Theater 3D: relógio lógico, seek checkpoint+delta, DT-S00–S13 | `replayEngine.ts`, `SimulationTheater3D.tsx` (`e56b18c`) | `docs/evidence/3d-15/g3d-15-summary.json`, `theater-dts12-3d.png`, `theater-dts13-2d.png` | PASS |
| G3D-16 | 3D-16 | Iluminação, dia/noite, clima ilustrativo, materiais e auditoria visual | `atmosphere.ts`, `twinWorkbench.css`, `Port.tsx` | `docs/evidence/3d-16/g3d-16-audit.json`, `world-night-rain-dark.png`, `world-light-theme.png`, `mobile-390x844.png`, WCAG 4/4 PASS | PASS |
| G3D-17 | 3D-17 | Otimização, instancing/LOD/culling, memória, stress e segurança 3D | `scripts/3d/bench_3d.mjs` (`5c4e5b8`), `Makefile` (`6310cb0`) | `docs/evidence/3d-17/bench-3d-raw.json`, `docs/3d/BENCHMARKS.md`, `security-scan` PASS, SBOM 443 comp. | PASS |
| G3D-18 | 3D-18 | Auditoria global ID por ID, release rehearsal e relatório final | `docs/3d/RELEASE_REPORT.md`, `DEMO_SCRIPT.md`, `GUIDES.md` | `make backup && make restore-test` (`RTO=8s`), `make verify-3d` componentes verdes, relatório final | PASS |

## Requisitos Normativos (MUST)

| ID | Onda | Descrição resumida | Código / Asset | Teste | Evidência | Status |
|---|---|---|---|---|---|---|
| PROD-01 | 3D-01/06 | Navegação macro/micro contínua preservando seleção, filtros e tempo | `NetworkWorld3D.tsx`, `TwinWorkbench.tsx` | `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-06/g3d-06-summary.json` | PASS |
| PROD-02 | 3D-06..15 | Sete ambientes 3D + Scene Studio + Simulation Theater | `apps/web/src/features/twin/*` | `make test-3d-e2e` (15/15 PASS) | `docs/evidence/3d-05/`..`3d-15/` | PASS |
| PROD-03 | 3D-01 | Vínculo operacional autorizado e fonte de estado vs decorativo explícito | `TwinSceneController.java`, `TwinWorkbench.tsx` | `twin-engine-3d01.spec.ts` | `docs/evidence/3d-01/g3d-01-summary.json` | PASS |
| PROD-04 | 3D-05 | Editor salva, valida, versiona, publica com aprovação e gera cenário | `SceneStudio.tsx`, `TwinSceneController.java` | `twin-editor-3d05.spec.ts` | `docs/evidence/3d-05/g3d-05-summary.json` | PASS |
| PROD-05 | 3D-15 | Replay, incidentes, comparação e exportações sem mutação operacional | `SimulationTheater3D.tsx`, `replayEngine.ts` | `replayEngine.test.ts`, `twin-theater-audit-3d13-16.spec.ts` | `docs/evidence/3d-15/g3d-15-summary.json` | PASS |
| PROD-06 | 3D-01/14 | Módulos originais preservados + fallback 2D igual a tabela/API | `TwinFallback2D.tsx`, `TwinWorkbench.tsx` | `twin-engine-3d01.spec.ts`, `accessibility.spec.ts`, `make test-integration` | `docs/evidence/3d-01/workbench-2d-fallback.png` | PASS |
| INT-01 | 3D-01 | API `/api/v1/twin/...` com OpenAPI validado e tipagem estrita | `TwinSceneController.java`, `core.json` | `make test-contract`, `twin-engine-3d01.spec.ts` | `docs/evidence/3d-01/g3d-01-summary.json` | PASS |
| INT-02 | 3D-01 | Eventos versionados imutáveis com cursor, dedupe, gap e resync | `V67`, `store.ts`, `sseClient.ts` | `store.test.ts` | `docs/evidence/3d-01/g3d-01-summary.json` | PASS |
| INT-03 | 3D-01/05 | Scene revision otimista, idempotência, isolamento tenant, proteção de vínculos | `TwinSceneController.java`, `TwinLayoutValidator.java` | `TwinLayoutValidatorTest.java`, `twin-engine-3d01.spec.ts` | `docs/evidence/3d-01/g3d-01-summary.json` | PASS |
| INT-04 | 3D-01 | Preview/pending/confirmed/rejected; unidade, freshness e provenance | `contract.ts`, `store.ts`, `TwinWorkbench.tsx` | `store.test.ts`, `twin-engine-3d01.spec.ts` | `docs/evidence/3d-01/workbench-3d.png` | PASS |
| INT-05 | 3D-01 | WGS84 ↔ local métrico ENU, X/Z plano, Y vertical, quaternions, origin rebasing | `coordinates.ts` | `coordinates.test.ts` | Vitest 5/5 PASS | PASS |
| INT-06 | 3D-01 | Protocolo browser ↔ worker tipado, cancelamento, descarte e dispose | `workers/protocol.ts`, `twinWorker.ts`, `client.ts` | `client.test.ts` | Vitest PASS | PASS |
| INT-07 | 3D-01/05 | Persistência de drafts/versões/manifest/bindings/checkpoints com checksum | `V67__twin_engine_scenes.sql`, `TwinSceneController.java` | `twin-engine-3d01.spec.ts` | `docs/evidence/3d-01/g3d-01-summary.json` | PASS |
| INT-08 | 3D-01/17 | Snapshot mínimo/streaming por área e validação/quota de import/export | `TwinLayoutValidator.java`, `NetworkWorld3D.tsx`, `nginx.conf` | `TwinLayoutValidatorTest.java`, `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-06/g3d-06-summary.json` | PASS |
| ASSET-01 | 3D-02 | ≥38 famílias industriais reconhecíveis e reutilizáveis | `scripts/3d/build_assets.mjs`, `catalog.json` (40 famílias) | `make assets-validate`, `registry.test.ts`, `twin-assets-3d02.spec.ts` | `docs/evidence/3d-02/g3d-02-summary.json` | PASS |
| ASSET-02 | 3D-02 | `AssetManifest` completo com versão, licença, checksum, dims, LODs, sockets | `assets/3d/manifest/catalog.json`, `docs/3d/ASSET_REGISTRY.md` | `make assets-validate`, `registry.test.ts` | `docs/evidence/3d-02/g3d-02-summary.json` | PASS |
| ASSET-03 | 3D-02 | LOD0/LOD1/LOD2 + preservação de hierarquia e sockets em articulados | `scripts/3d/build_assets.mjs`, `registry.ts` | `make assets-validate`, `twin-assets-3d02.spec.ts` | `docs/evidence/3d-02/asset-robot-6axis.png` | PASS |
| ASSET-04 | 3D-02/04 | Subpartes nomeadas, pivôs, limites cinemáticos e pontos de contato | `build_assets.mjs`, `GlbEntityMesh.tsx`, `motionEvaluator.ts` | `make assets-validate`, `kinematics.test.ts`, `twin-kinematics-3d04.spec.ts` | `docs/evidence/3d-04/mechanism-robot-ik-valid.png` | PASS |
| ASSET-05 | 3D-02 | Validador automático de GLB/manifest/licença/bounds/triângulos/sockets | `scripts/3d/validate_assets.mjs`, `GlbEntityMesh.tsx` | `make assets-validate` (0 errors, 120 GLBs) | `docs/3d/ASSET_REGISTRY.md` | PASS |
| ASSET-06 | 3D-02 | Pipeline headless reproduzível sem exigência de Blender no usuário final | `scripts/3d/build_assets.mjs`, `Makefile`, `ADR 084` | `make assets-build` (SHA-256 idêntico) | `docs/adr/084-procedural-glb-asset-pipeline.md` | PASS |
| ASSET-07 | 3D-02/17 | Instancing, materiais compartilhados, cache com refcount/TTL e dispose | `cache.ts`, `TwinViewport.tsx`, `bench_3d.mjs` | `registry.test.ts`, `make bench-3d` | `docs/evidence/3d-17/bench-3d-raw.json` | PASS |
| ASSET-08 | 3D-02 | Asset Library com busca, filtros, preview 3D orbitável, clips e inserir | `AssetLibrary.tsx` | `twin-assets-3d02.spec.ts` | `docs/evidence/3d-02/asset-sts-quay-crane.png` | PASS |
| PHY-01 | 3D-03 | SI, fixed timestep 1/60s, acumulador limitado, interpolação L3, L0/L1 em lote | `rapierEngine.ts` | `rapierEngine.test.ts`, `twin-physics-3d03.spec.ts` | `docs/evidence/3d-03/g3d-03-summary.json` | PASS |
| PHY-02 | 3D-03 | Bodies STATIC/KINEMATIC/DYNAMIC, colisores simples, layers, sensores, CCD | `rapierEngine.ts` | `rapierEngine.test.ts` | `docs/evidence/3d-03/physics-drop-debug.png` | PASS |
| PHY-03 | 3D-03/04 | Joints prismatic/revolute com limites e attach/detach de ownership único | `rapierEngine.ts`, `motionEvaluator.ts` | `rapierEngine.test.ts`, `twin-physics-3d03.spec.ts` | `docs/evidence/3d-03/physics-grip-ownership.png` | PASS |
| PHY-04 | 3D-04 | IK 6-DOF para braço robótico com limites e rejeição de alvo inviável | `ikSolver.ts`, `MechanismViewer.tsx` | `kinematics.test.ts`, `twin-kinematics-3d04.spec.ts` | `docs/evidence/3d-04/mechanism-robot-ik-valid.png` | PASS |
| PHY-05 | 3D-03/09 | Simulação local de contato/apoio/frenagem rotulada SIMULATED | `rapierEngine.ts`, `PhysicsLab.tsx`, `CargoEngineering3D.tsx` | `rapierEngine.test.ts`, `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-09/g3d-09-summary.json` | PASS |
| PHY-06 | 3D-03 | Testes estáticos/analíticos, tolerâncias medidas, determinismo lógico | `rapierEngine.test.ts` | Vitest 5/5 PASS | `docs/evidence/3d-03/g3d-03-summary.json` | PASS |
| PHY-07 | 3D-03 | Debug overlay collider/joint/nav desligado por padrão + worker isolado | `PhysicsLab.tsx`, `nginx.conf` | `twin-physics-3d03.spec.ts`, `scripts/security-scan` | `docs/evidence/3d-03/physics-drop-debug.png` | PASS |
| NAV-01 | 3D-13 | Grafo dirigido por zona com largura, sentido, capacidade e elegibilidade | `multiAgentNav.ts` | `multiAgentNav.test.ts` | Vitest 4/4 PASS | PASS |
| NAV-02 | 3D-13 | A*/Dijkstra + validador independente de rota sem atravessar obstáculos | `multiAgentNav.ts` | `multiAgentNav.test.ts` | Vitest 4/4 PASS | PASS |
| NAV-03 | 3D-13 | Reservas espaço-temporais, detecção wait-for e resolução determinística de deadlock | `multiAgentNav.ts`, `MultiAgentTrafficLab.tsx` | `multiAgentNav.test.ts`, `twin-theater-audit-3d13-16.spec.ts` | `docs/evidence/3d-13/nav-1k-agents.png` | PASS |
| NAV-04 | 3D-13 | Máquina de estados de agente virtual, capacidade, bateria e exclusividade | `multiAgentNav.ts`, `RobotizedWarehouse3D.tsx` | `multiAgentNav.test.ts`, `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-08/g3d-08-summary.json` | PASS |
| NAV-05 | 3D-13 | Steering local, path following e proximidade subordinados ao plano | `multiAgentNav.ts`, `NetworkWorld3D.tsx` | `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-06/world-normal.png` | PASS |
| NAV-06 | 3D-13 | Tráfego rodoviário sintético: faixas, car-following, semáforo, filas, ETA | `evaluateRoadCorridorEta`, `NetworkWorld3D.tsx`, `MultiAgentTrafficLab.tsx` | `multiAgentNav.test.ts`, `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-06/world-lane-blocked.png` | PASS |
| NAV-07 | 3D-13 | Prioridade por tarefa, recarga AMR, cancelamento e detector de starvation | `multiAgentNav.ts`, `RobotizedWarehouse3D.tsx` | `multiAgentNav.test.ts`, `bench_agents.mjs` | `docs/evidence/3d-13/g3d-13-agents-bench.json` | PASS |
| NAV-08 | 3D-13 | Separação entre 1.000+ agentes lógicos e 100–200 objetos dinâmicos próximos | `MultiAgentTrafficLab.tsx`, `bench_agents.mjs` | `make test-3d-navigation` | `docs/evidence/3d-13/g3d-13-agents-bench.json` | PASS |
| UX3D-01 | 3D-01/16 | Twin Workbench industrial integrado ao design system Atlas, temas claro/escuro | `TwinWorkbench.tsx`, `twinWorkbench.css` | `twin-theater-audit-3d13-16.spec.ts`, `accessibility.spec.ts` | `docs/evidence/3d-16/world-light-theme.png` | PASS |
| UX3D-02 | 3D-01 | Câmera completa, clipping, layers, picking, outline, multi-select, busca, Esc | `controller.ts`, `TwinViewport.tsx`, `TwinWorkbench.tsx` | `twin-engine-3d01.spec.ts` | `docs/evidence/3d-01/workbench-3d.png` | PASS |
| UX3D-03 | 3D-01 | Inspector rico com provenance, N/A vs zero, ações autorizadas sem controles inertes | `TwinWorkbench.tsx`, `DataCenter3D.tsx` | `twin-engine-3d01.spec.ts`, `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-12/datacenter-thermal-sim.png` | PASS |
| UX3D-04 | 3D-01/16 | Transições suaves, reduced motion, atalhos, teclado/lista/2D, mobile/desktop | `controller.ts`, `TwinFallback2D.tsx`, `twinWorkbench.css` | `twin-theater-audit-3d13-16.spec.ts`, `accessibility.spec.ts` | `docs/evidence/3d-16/mobile-390x844.png` | PASS |
| UX3D-05 | 3D-02/16 | Cards/thumbnails reais de assets e padrão visual consistente com o Atlas | `AssetLibrary.tsx`, `GlbEntityMesh.tsx` | `twin-assets-3d02.spec.ts` | `docs/evidence/3d-02/asset-dc-rack-42u.png` | PASS |
| UX3D-06 | 3D-01 | Fallback/recuperação para perda WebGL, GPU ausente, asset falho e stream | `adapter.ts`, `TwinViewport.tsx`, `TwinFallback2D.tsx` | `twin-engine-3d01.spec.ts` | `docs/evidence/3d-01/workbench-2d-fallback.png` | PASS |
| EDT-01 | 3D-05 | Editor com biblioteca, árvore hierárquica, grid, multi-select, duplicação, grupos | `SceneStudio.tsx`, `editorModel.ts` | `editor.test.ts`, `twin-editor-3d05.spec.ts` | `docs/evidence/3d-05/scene-studio-template.png` | PASS |
| EDT-02 | 3D-05 | Gizmos translate/rotate/scale, local/global, snap, align, distribute, reparent sem ciclo | `SceneStudio.tsx`, `editorModel.ts` | `editor.test.ts`, `twin-editor-3d05.spec.ts` | `docs/evidence/3d-05/scene-studio-collision.png` | PASS |
| EDT-03 | 3D-05 | Edição de zonas, colliders, nav graph, sockets, bindings + import/export JSON/GLB | `SceneStudio.tsx`, `editorModel.ts`, `TwinSceneController.java` | `editor.test.ts`, `twin-editor-3d05.spec.ts` | `docs/evidence/3d-05/g3d-05-summary.json` | PASS |
| EDT-04 | 3D-05 | Command history undo/redo ≥50, agrupamento drag, autosave e conflito otimista | `history.ts`, `SceneStudio.tsx` | `editor.test.ts` (60 undo/redo), `twin-editor-3d05.spec.ts` | `docs/evidence/3d-05/scene-studio-conflict.png` | PASS |
| EDT-05 | 3D-05 | Validador layout independente client + server (AABB/OBB, acessos, grafo, vínculos) | `TwinLayoutValidator.java`, `twinWorker.ts` | `TwinLayoutValidatorTest.java`, `twin-editor-3d05.spec.ts` | `docs/evidence/3d-05/scene-studio-collision.png` | PASS |
| EDT-06 | 3D-05 | Workflow DRAFT/VALIDATED/PENDING_APPROVAL/PUBLISHED/ARCHIVED e aprovação | `TwinSceneController.java`, `SceneStudio.tsx` | `twin-engine-3d01.spec.ts`, `twin-editor-3d05.spec.ts` | `docs/evidence/3d-05/g3d-05-summary.json` | PASS |
| EDT-07 | 3D-05 | Criar site de laboratório do zero/template, validar, publicar e rodar cenário | `SceneStudio.tsx`, `TwinSceneController.java` | `twin-editor-3d05.spec.ts` | `docs/evidence/3d-05/g3d-05-summary.json` | PASS |
| EDT-08 | 3D-05 | Separação Preview/Simulation/Edit e listagem de erros espaciais acessível | `SceneStudio.tsx`, `TwinFallback2D.tsx` | `twin-editor-3d05.spec.ts` | `docs/evidence/3d-05/scene-studio-2d.png` | PASS |
| WORLD-01..05 | 3D-06 | Região Campinas–Santos offline, chunks/rebasing, lane closure ETA, clima, KIT-A + 2D | `NetworkWorld3D.tsx`, `atmosphere.ts` | `twin-environments-3d06-12.spec.ts`, `twin-theater-audit-3d13-16.spec.ts` | `docs/evidence/3d-06/`, `docs/evidence/3d-16/` | PASS |
| FAC-01..05 | 3D-07 | Smart Factory com IK 6-DOF, prensa/CNC/AGV, conservação 20 KIT-A, DT-S01, heatmap/corte | `SmartFactory3D.tsx` | `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-07/factory-fault-dts01.png` | PASS |
| WHD-01..05 | 3D-08 | Armazém 1.080 bins instanciados, AMR bateria/deadlock, AS/RS lock, scan, heatmap/2D | `RobotizedWarehouse3D.tsx` | `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-08/warehouse-stress-1080.png` | PASS |
| CARGO3D-01..06 | 3D-09 | 3 veículos paramétricos, cutaway/explode, 200 caixas, COM/2-eixos/N/A, lab frenagem | `CargoEngineering3D.tsx`, `cargoPhysics.ts` | `cargoPhysics.test.ts`, `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-09/cargo-200-boxes.png` | PASS |
| PORT3D-01..05 | 3D-10 | Porto com navio, 2 STS + RTG, interlock Tier-1, DT-S06 atraso, 2.040 contêineres | `PortTerminal3D.tsx` | `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-10/port-stress-2040.png` | PASS |
| RAIL-01..06 | 3D-11 | Core `com.atlas.rail` (`V68`), reservas 409, bloco fechado, arc-length, transbordo + 2D | `RailYardController.java`, `RailYard3D.tsx`, `arcLength.ts` | `RailDispatchValidatorTest.java`, `arcLength.test.ts`, `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-11/rail-yard-3d.png` | PASS |
| DC-01..05 | 3D-12 | Core `com.atlas.datacenter` (`V69`) 42U, trigger U-slot 409, adapter read-only, OBSERVED/NA/SIMULATED | `DataCenterController.java`, `DcMetricsAdapter.java`, `DataCenter3D.tsx` | `DcRackValidationTest.java`, `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-12/datacenter-thermal-sim.png` | PASS |
| SIM3D-01..05 | 3D-15 | Simulation Theater 3D: 10k eventos, seek <1ms, 14 cenários, compare, JSON/CSV, hash invariante | `SimulationTheater3D.tsx`, `replayEngine.ts` | `replayEngine.test.ts`, `twin-theater-audit-3d13-16.spec.ts` | `docs/evidence/3d-15/theater-dts12-3d.png` | PASS |
| PERF3D-01..12 | 3D-17 | Metas medidas em Intel Mesa EGL (59,9 FPS, 35ms sel, -1,3% heap, 1,18 GiB RAM, 2,1 MiB GLB) | `scripts/3d/bench_3d.mjs`, `bench_agents.mjs` | `make bench-3d`, `make test-solvers` | `docs/3d/BENCHMARKS.md`, `docs/evidence/3d-17/bench-3d-raw.json` | PASS |
| SEC3D-01..04 | 3D-17 | Tenant A/B 403/404, RBAC 403, GLB/JSON allowlist, read-only DC, 0 vulns, SBOM 443 | `TwinLayoutValidator.java`, `nginx.conf`, `DcMetricsAdapter.java` | `make test-3d-security`, `make sbom` | `docs/evidence/wave-10/sbom-cyclonedx.json`, `docs/evidence/3d-16/g3d-16-audit.json` | PASS |
| REL3D-01..05 | 3D-17 | SSE resync, backup/restore RTO=8s, hash invariance, WCAG 2.0/2.1 A+AA (14 módulos), 390px | `sseClient.ts`, `TwinFallback2D.tsx`, `Port.tsx` | `make backup restore-test`, `accessibility.spec.ts`, `twin-theater-audit-3d13-16.spec.ts` | `docs/evidence/3d-16/mobile-390x844.png` | PASS |

## Cenários Obrigatórios (`DT-S00`–`DT-S13`: 14/14 PASS)

| ID | Descrição | Onda | Teste | Evidência | Status |
|---|---|---|---|---|---|
| DT-S00 | Cadeia base 24h / 7 dias com baseline e replay | 3D-15 | `replayEngine.test.ts`, `twin-theater-audit-3d13-16.spec.ts` | `docs/evidence/3d-15/g3d-15-summary.json` | PASS |
| DT-S01 | Máquina parada em intervalo definido + buffer/replan | 3D-07/15 | `twin-environments-3d06-12.spec.ts`, `replayEngine.test.ts` | `docs/evidence/3d-07/factory-fault-dts01.png` | PASS |
| DT-S02 | Robô descarrega bateria / rota bloqueada sem duplicação | 3D-08/13/15 | `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-08/g3d-08-summary.json` | PASS |
| DT-S03 | Duas missões cruzam corredor estreito + deadlock recovery | 3D-08/13/15 | `multiAgentNav.test.ts`, `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-08/g3d-08-summary.json` | PASS |
| DT-S04 | Packing impossível ou edição manual colidente rejeitada | 3D-09/15 | `cargoPhysics.test.ts`, `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-09/cargo-invalid-overlap.png` | PASS |
| DT-S05 | Experimento local de frenagem sintética sem mutar plano | 3D-09/15 | `rapierEngine.test.ts`, `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-09/g3d-09-summary.json` | PASS |
| DT-S06 | Guindaste indisponível / perda de janela de berço | 3D-10/15 | `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-10/port-stress-2040.png` | PASS |
| DT-S07 | Dois trens disputam bloco / desvio indisponível | 3D-11/15 | `RailDispatchValidatorTest.java`, `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-11/g3d-11-summary.json` | PASS |
| DT-S08 | Bloqueio de lane rodoviária / congestionamento + ETA | 3D-06/13/15 | `multiAgentNav.test.ts`, `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-06/world-lane-blocked.png` | PASS |
| DT-S09 | Incidente de serviço observado e temperatura sintética | 3D-12/15 | `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-12/datacenter-thermal-sim.png` | PASS |
| DT-S10 | Layout inválido, edição concorrente e versão obsoleta | 3D-05/15 | `twin-editor-3d05.spec.ts` | `docs/evidence/3d-05/scene-studio-conflict.png` | PASS |
| DT-S11 | Reset/reconnect durante playback e seek em evento interrompido | 3D-15 | `store.test.ts`, `replayEngine.test.ts` | `docs/evidence/3d-15/g3d-15-summary.json` | PASS |
| DT-S12 | Falha combinada fornecedor, máquina, AMR e terminal | 3D-15 | `twin-theater-audit-3d13-16.spec.ts` | `docs/evidence/3d-15/theater-dts12-3d.png` | PASS |
| DT-S13 | Sem WebGL, contexto perdido e asset inválido com fallback 2D | 3D-01/15 | `twin-engine-3d01.spec.ts`, `twin-theater-audit-3d13-16.spec.ts` | `docs/evidence/3d-15/theater-dts13-2d.png` | PASS |

## Matriz E2E Obrigatória (`E3D-01`–`E3D-20`: 20/20 PASS)

| ID | Fluxo | Onda | Teste | Evidência | Status |
|---|---|---|---|---|---|
| E3D-01 | Mundo → selecionar site → zoom → voltar preservando contexto | 3D-06 | `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-06/g3d-06-summary.json` | PASS |
| E3D-02 | Asset Library: preview orbitável, variante, licença, bounds e rig | 3D-02 | `twin-assets-3d02.spec.ts` | `docs/evidence/3d-02/g3d-02-summary.json` | PASS |
| E3D-03 | Scene Studio: criar layout, transformar, undo/redo, salvar/reabrir | 3D-05 | `twin-editor-3d05.spec.ts` | `docs/evidence/3d-05/scene-studio-template.png` | PASS |
| E3D-04 | Scene Studio: conflito de versão, colisão, vínculo inválido e publicar | 3D-05 | `twin-editor-3d05.spec.ts` | `docs/evidence/3d-05/scene-studio-conflict.png` | PASS |
| E3D-05 | Fábrica KIT-A: braço IK, esteira, inspeção e conservação | 3D-07 | `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-07/factory-running.png` | PASS |
| E3D-06 | Falha de máquina durante ação, pause e replanejamento | 3D-07 | `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-07/factory-fault-dts01.png` | PASS |
| E3D-07 | Armazém: AMR + empilhadeira + AS/RS, picking e staging | 3D-08 | `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-08/warehouse-stress-1080.png` | PASS |
| E3D-08 | Congestionamento e deadlock multiagente resolvidos | 3D-13 | `twin-theater-audit-3d13-16.spec.ts` | `docs/evidence/3d-13/nav-1k-agents.png` | PASS |
| E3D-09 | Cargo: 200 caixas, cutaway, edição válida e inválida rejeitada | 3D-09 | `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-09/cargo-200-boxes.png` | PASS |
| E3D-10 | Cargo Physics Lab: curva/frenagem + COM sem mutar operação | 3D-09 | `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-09/g3d-09-summary.json` | PASS |
| E3D-11 | Porto: guindaste STS/RTG com contêiner, slot inválido rejeitado | 3D-10 | `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-10/port-stress-2040.png` | PASS |
| E3D-12 | Rail: dois trens, reserva única e desvio fechado | 3D-11 | `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-11/g3d-11-summary.json` | PASS |
| E3D-13 | Transbordo rodovia–rail–porto, navio, custódia e ledger íntegros | 3D-14 | `twin-environments-3d06-12.spec.ts`, `make test-integration` | `docs/evidence/3d-11/rail-transfer-confirmed.png` | PASS |
| E3D-14 | Data center: rack 42U, métrica OBSERVED/stale e SIMULATED | 3D-12 | `twin-environments-3d06-12.spec.ts` | `docs/evidence/3d-12/datacenter-thermal-sim.png` | PASS |
| E3D-15 | Theater: baseline/falhas, play/pause/step/seek e hash lógico | 3D-15 | `twin-theater-audit-3d13-16.spec.ts` | `docs/evidence/3d-15/theater-dts12-3d.png` | PASS |
| E3D-16 | Isolamento 2 tenants + papel sem edição (cena/asset/métrica/stream) | 3D-17 | `twin-engine-3d01.spec.ts`, `twin-environments-3d06-12.spec.ts`, `twin-theater-audit-3d13-16.spec.ts` | `docs/evidence/3d-16/g3d-16-audit.json` | PASS |
| E3D-17 | Perda WebGL, asset falho, reconnect sem duplicação | 3D-17 | `twin-engine-3d01.spec.ts`, `twin-theater-audit-3d13-16.spec.ts` | `docs/evidence/3d-01/workbench-2d-fallback.png` | PASS |
| E3D-18 | 20 trocas de cena, stress, memória e cancelamento | 3D-17 | `scripts/3d/bench_3d.mjs`, `twin-theater-audit-3d13-16.spec.ts` | `docs/evidence/3d-17/bench-3d-raw.json` | PASS |
| E3D-19 | Backup/restore/migrate e clone limpo reproduzível | 3D-18 | `make backup && make restore-test` (`RTO=8s`) | Contagens idênticas `1602\|233\|5630\|8\|11\|16148` | PASS |
| E3D-20 | Regressão integral E2E-A/B/C do plano original | 3D-18 | `make test-unit`, `make test-integration`, `finance-control-tower`, `planning-studio`, `simulation-lab`, `accessibility` | Todos exit 0 | PASS |
