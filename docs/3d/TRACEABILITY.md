# Matriz de Rastreabilidade — Atlas Digital Twin Engine (Ondas 3D-00 a 3D-18)

Contrato normativo: `Atlas_Digital_Twin_Engine_Advanced_3D_Implementation_Plan.md`.
Legenda de status: `NOT_STARTED` · `IN_PROGRESS` · `PASS` · `FAIL` · `NOT_RUN` · `BLOCKED` (`DEFERRED` apenas SHOULD).
Regra: nenhum `PASS` sem execução real, exit code `0`, commit SHA e evidência verificável em `docs/evidence/3d-XX/`.

## Gates das 19 Ondas

| Gate | Onda | Escopo | Commit | Evidência | Status |
|---|---|---|---|---|---|
| G3D-00 | 3D-00 | Auditoria inicial, baseline, smoke, hardware/GPU e backlog | `a11db33` | `docs/3d/EXECUTION_STATE.md`, `docs/3d/VISUAL_AUDIT.md`, `docs/evidence/3d-00/` | PASS |
| G3D-01 | 3D-01 | Arquitetura do motor, API cenas/drafts, TwinSnapshotV2, fallback 2D | `22cc023` | `docs/evidence/3d-01/g3d-01-summary.json`, `workbench-3d.png`, `workbench-2d-fallback.png` | PASS |
| G3D-02 | 3D-02 | Pipeline de modelagem GLB e ≥38 famílias + Asset Library | `build_assets.mjs` | `docs/evidence/3d-02/g3d-02-summary.json`, `asset-*.png`, `factory-glb-scene.png` | PASS |
| G3D-03 | 3D-03 | Motor físico Rapier 3D WASM, colisões, joints e Physics Lab | `rapierEngine.ts` | `docs/evidence/3d-03/g3d-03-summary.json`, `physics-*.png`, Vitest 5/5 | PASS |
| G3D-04 | 3D-04 | Rigging, animações paramétricas, IK 6-DOF e Mechanism Viewer | `ikSolver.ts`, `motionEvaluator.ts` | `docs/evidence/3d-04/g3d-04-summary.json`, `mechanism-*.png`, Vitest 3/3 | PASS |
| G3D-05 | 3D-05 | Scene Studio: editor, gizmos, undo/redo ≥50, validação server, aprovação | `SceneStudio.tsx` | `docs/evidence/3d-05/g3d-05-summary.json`, `scene-studio-*.png`, Vitest 60/60 | PASS |
| G3D-06 | 3D-06 | Network World: chunks/LOD, origin rebasing, drill-in macro/micro | — | — | IN_PROGRESS |
| G3D-07 | 3D-07 | Smart Factory: braço articulado IK, CNC/prensa/AGV, KIT-A 20 un. | — | — | NOT_STARTED |
| G3D-08 | 3D-08 | Robotized Warehouse: racks, AMR/AGV, empilhadeira, AS/RS, ≥1k bins | — | — | NOT_STARTED |
| G3D-09 | 3D-09 | Cargo Engineering: veículos 3D, editor manual, COM/apoios, lab frenagem | — | — | NOT_STARTED |
| G3D-10 | 3D-10 | Port Digital Twin: navio, STS/RTG, 20+ movimentos, stress 2k contêineres | — | — | NOT_STARTED |
| G3D-11 | 3D-11 | Rail Yard: módulo Core rail, reservas de bloco, arc-length, transbordo | — | — | NOT_STARTED |
| G3D-12 | 3D-12 | Data Center Twin: rack 42U, métricas read-only OBSERVED vs SIMULATED | — | — | NOT_STARTED |
| G3D-13 | 3D-13 | Navegação multiagente, reservas espaço-temporais, deadlock, 1k agentes | — | — | NOT_STARTED |
| G3D-14 | 3D-14 | Integração E2E transversal + cadeia KIT-A doméstica e exportação rail/porto | — | — | NOT_STARTED |
| G3D-15 | 3D-15 | Simulation Theater 3D: relógio lógico, seek checkpoint+delta, DT-S00–S13 | — | — | NOT_STARTED |
| G3D-16 | 3D-16 | Iluminação, dia/noite, clima ilustrativo, materiais e auditoria visual | — | — | NOT_STARTED |
| G3D-17 | 3D-17 | Otimização, instancing/LOD/culling, memória, stress e segurança 3D | — | — | NOT_STARTED |
| G3D-18 | 3D-18 | Auditoria global ID por ID, release rehearsal clone limpo e relatório final | — | — | NOT_STARTED |

## Requisitos Normativos (MUST)

| ID | Onda | Descrição resumida | Código / Asset | Teste | Evidência | Status |
|---|---|---|---|---|---|---|
| PROD-01 | 3D-01/06 | Navegação macro/micro contínua preservando seleção, filtros e tempo | — | — | — | NOT_STARTED |
| PROD-02 | 3D-06..15 | Sete ambientes 3D + Scene Studio + Simulation Theater | — | — | — | NOT_STARTED |
| PROD-03 | 3D-01 | Vínculo operacional autorizado e fonte de estado vs decorativo explícito | `TwinSceneController.java`, `TwinWorkbench.tsx` | `twin-engine-3d01.spec.ts` | `docs/evidence/3d-01/g3d-01-summary.json` | PASS |
| PROD-04 | 3D-05 | Editor salva, valida, versiona, publica com aprovação e gera cenário | `SceneStudio.tsx`, `TwinSceneController.java` | `twin-editor-3d05.spec.ts` | `docs/evidence/3d-05/g3d-05-summary.json` | PASS |
| PROD-05 | 3D-15 | Replay, incidentes, comparação e exportações sem mutação operacional | — | — | — | NOT_STARTED |
| PROD-06 | 3D-01/14 | Módulos originais preservados + fallback 2D igual a tabela/API | `TwinFallback2D.tsx`, `TwinWorkbench.tsx` | `twin-engine-3d01.spec.ts` | `docs/evidence/3d-01/workbench-2d-fallback.png` | PASS |
| INT-01 | 3D-01 | API `/api/v1/twin/...` com OpenAPI validado e tipagem estrita | `TwinSceneController.java`, `core.json` | `make test-contract`, `twin-engine-3d01.spec.ts` | `docs/evidence/3d-01/g3d-01-summary.json` | PASS |
| INT-02 | 3D-01 | Eventos versionados imutáveis com cursor, dedupe, gap e resync | `V67`, `store.ts`, `sseClient.ts` | `store.test.ts` | `docs/evidence/3d-01/g3d-01-summary.json` | PASS |
| INT-03 | 3D-01/05 | Scene revision otimista, idempotência, isolamento tenant, proteção de vínculos | `TwinSceneController.java`, `TwinLayoutValidator.java` | `TwinLayoutValidatorTest.java`, `twin-engine-3d01.spec.ts` | `docs/evidence/3d-01/g3d-01-summary.json` | PASS |
| INT-04 | 3D-01 | Preview/pending/confirmed/rejected; unidade, freshness e provenance | `contract.ts`, `store.ts`, `TwinWorkbench.tsx` | `store.test.ts`, `twin-engine-3d01.spec.ts` | `docs/evidence/3d-01/workbench-3d.png` | PASS |
| INT-05 | 3D-01 | WGS84 ↔ local métrico ENU, X/Z plano, Y vertical, quaternions, origin rebasing | `coordinates.ts` | `coordinates.test.ts` | Vitest 5/5 PASS | PASS |
| INT-06 | 3D-01 | Protocolo browser ↔ worker tipado, cancelamento, descarte e dispose | `workers/protocol.ts`, `twinWorker.ts`, `client.ts` | `client.test.ts` | Vitest PASS | PASS |
| INT-07 | 3D-01/05 | Persistência de drafts/versões/manifest/bindings/checkpoints com checksum | `V67__twin_engine_scenes.sql`, `TwinSceneController.java` | `twin-engine-3d01.spec.ts` | `docs/evidence/3d-01/g3d-01-summary.json` | PASS |
| INT-08 | 3D-01/17 | Snapshot mínimo/streaming por área e validação/quota de import/export | `TwinLayoutValidator.java`, `TwinSceneController.java` | `TwinLayoutValidatorTest.java`, `twin-engine-3d01.spec.ts` | `docs/evidence/3d-01/g3d-01-summary.json` | IN_PROGRESS |
| ASSET-01 | 3D-02 | ≥38 famílias industriais reconhecíveis e reutilizáveis | `scripts/3d/build_assets.mjs`, `catalog.json` (40 famílias) | `make assets-validate`, `registry.test.ts`, `twin-assets-3d02.spec.ts` | `docs/evidence/3d-02/g3d-02-summary.json` | PASS |
| ASSET-02 | 3D-02 | `AssetManifest` completo com versão, licença, checksum, dims, LODs, sockets | `assets/3d/manifest/catalog.json`, `docs/3d/ASSET_REGISTRY.md` | `make assets-validate`, `registry.test.ts` | `docs/evidence/3d-02/g3d-02-summary.json` | PASS |
| ASSET-03 | 3D-02 | LOD0/LOD1/LOD2 + preservação de hierarquia e sockets em articulados | `scripts/3d/build_assets.mjs`, `registry.ts` | `make assets-validate`, `twin-assets-3d02.spec.ts` | `docs/evidence/3d-02/asset-robot-6axis.png` | PASS |
| ASSET-04 | 3D-02/04 | Subpartes nomeadas, pivôs, limites cinemáticos e pontos de contato | `build_assets.mjs`, `GlbEntityMesh.tsx`, `motionEvaluator.ts` | `make assets-validate`, `kinematics.test.ts`, `twin-kinematics-3d04.spec.ts` | `docs/evidence/3d-04/mechanism-robot-ik-valid.png` | PASS |
| ASSET-05 | 3D-02 | Validador automático de GLB/manifest/licença/bounds/triângulos/sockets | `scripts/3d/validate_assets.mjs`, `GlbEntityMesh.tsx` | `make assets-validate` (0 errors, 120 GLBs) | `docs/3d/ASSET_REGISTRY.md` | PASS |
| ASSET-06 | 3D-02 | Pipeline headless reproduzível sem exigência de Blender no usuário final | `scripts/3d/build_assets.mjs`, `Makefile`, `ADR 084` | `make assets-build` (SHA-256 idêntico) | `docs/adr/084-procedural-glb-asset-pipeline.md` | PASS |
| ASSET-07 | 3D-02/17 | Instancing, materiais compartilhados, cache com refcount/TTL e dispose | `cache.ts`, `TwinViewport.tsx`, `build_assets.mjs` | `registry.test.ts` | `docs/evidence/3d-02/factory-glb-scene.png` | PASS |
| ASSET-08 | 3D-02 | Asset Library com busca, filtros, preview 3D orbitável, clips e inserir | `AssetLibrary.tsx` | `twin-assets-3d02.spec.ts` | `docs/evidence/3d-02/asset-sts-quay-crane.png` | PASS |
| PHY-01 | 3D-03 | SI, fixed timestep 1/60s, acumulador limitado, interpolação L3, L0/L1 em lote | `rapierEngine.ts` | `rapierEngine.test.ts`, `twin-physics-3d03.spec.ts` | `docs/evidence/3d-03/g3d-03-summary.json` | PASS |
| PHY-02 | 3D-03 | Bodies STATIC/KINEMATIC/DYNAMIC, colisores simples, layers, sensores, CCD | `rapierEngine.ts` | `rapierEngine.test.ts` | `docs/evidence/3d-03/physics-drop-debug.png` | PASS |
| PHY-03 | 3D-03/04 | Joints prismatic/revolute com limites e attach/detach de ownership único | `rapierEngine.ts`, `motionEvaluator.ts` | `rapierEngine.test.ts`, `twin-physics-3d03.spec.ts` | `docs/evidence/3d-03/physics-grip-ownership.png` | PASS |
| PHY-04 | 3D-04 | IK 6-DOF para braço robótico com limites e rejeição de alvo inviável | `ikSolver.ts`, `MechanismViewer.tsx` | `kinematics.test.ts`, `twin-kinematics-3d04.spec.ts` | `docs/evidence/3d-04/mechanism-robot-ik-valid.png` | PASS |
| PHY-05 | 3D-03/09 | Simulação local de contato/apoio/frenagem rotulada SIMULATED | `rapierEngine.ts`, `PhysicsLab.tsx` | `rapierEngine.test.ts`, `twin-physics-3d03.spec.ts` | `docs/evidence/3d-03/physics-cargo-braking.png` | PASS |
| PHY-06 | 3D-03 | Testes estáticos/analíticos, tolerâncias medidas, determinismo lógico | `rapierEngine.test.ts` | Vitest 5/5 PASS | `docs/evidence/3d-03/g3d-03-summary.json` | PASS |
| PHY-07 | 3D-03 | Debug overlay collider/joint/nav desligado por padrão + worker isolado | `PhysicsLab.tsx`, `nginx.conf` | `twin-physics-3d03.spec.ts`, `scripts/security-scan` | `docs/evidence/3d-03/physics-drop-debug.png` | PASS |
| NAV-01 | 3D-13 | Grafo dirigido por zona com largura, sentido, capacidade e elegibilidade | — | — | — | NOT_STARTED |
| NAV-02 | 3D-13 | A*/Dijkstra + validador independente de rota sem atravessar obstáculos | — | — | — | NOT_STARTED |
| NAV-03 | 3D-13 | Reservas espaço-temporais, detecção wait-for e resolução determinística de deadlock | — | — | — | NOT_STARTED |
| NAV-04 | 3D-13 | Máquina de estados de agente virtual, capacidade, bateria e exclusividade | — | — | — | NOT_STARTED |
| NAV-05 | 3D-13 | Steering local, path following e proximidade subordinados ao plano | — | — | — | NOT_STARTED |
| NAV-06 | 3D-13 | Tráfego rodoviário sintético: faixas, car-following, semáforo, filas, ETA | — | — | — | NOT_STARTED |
| NAV-07 | 3D-13 | Prioridade por tarefa, recarga AMR, cancelamento e detector de starvation | — | — | — | NOT_STARTED |
| NAV-08 | 3D-13 | Separação entre 1.000+ agentes lógicos e 100–200 objetos dinâmicos próximos | — | — | — | NOT_STARTED |
| UX3D-01 | 3D-01/16 | Twin Workbench industrial integrado ao design system Atlas, temas claro/escuro | `TwinWorkbench.tsx`, `twinWorkbench.css` | `twin-engine-3d01.spec.ts` | `docs/evidence/3d-01/workbench-3d.png` | PASS |
| UX3D-02 | 3D-01 | Câmera completa, clipping, layers, picking, outline, multi-select, busca, Esc | `controller.ts`, `TwinViewport.tsx`, `TwinWorkbench.tsx` | `twin-engine-3d01.spec.ts` | `docs/evidence/3d-01/workbench-3d.png` | PASS |
| UX3D-03 | 3D-01 | Inspector rico com provenance, N/A vs zero, ações autorizadas sem controles inertes | `TwinWorkbench.tsx` | `twin-engine-3d01.spec.ts` | `docs/evidence/3d-01/workbench-3d.png` | PASS |
| UX3D-04 | 3D-01/16 | Transições suaves, reduced motion, atalhos, teclado/lista/2D, mobile/desktop | `controller.ts`, `TwinFallback2D.tsx` | `twin-engine-3d01.spec.ts` | `docs/evidence/3d-01/workbench-2d-fallback.png` | PASS |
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
| WORLD-01 | 3D-06 | Região sintética Campinas–Terminal offline com vias, rail, mar, edificações | — | — | — | NOT_STARTED |
| WORLD-02 | 3D-06 | Tiles/chunks/LOD, streaming, origin rebasing e drill-in preservando contexto | — | — | — | NOT_STARTED |
| WORLD-03 | 3D-06 | Veículos em grafo validado, lane closure, ETA e clique veículo/site | — | — | — | NOT_STARTED |
| WORLD-04 | 3D-06/16 | Ciclo dia/noite e clima ilustrativo com reduced motion sem falsear KPI | — | — | — | NOT_STARTED |
| WORLD-05 | 3D-06 | Destaque de pedido multimodal ponta a ponta sem duplicidade + 2D intacto | — | — | — | NOT_STARTED |
| FAC-01 | 3D-07 | Layout fabril com zonas, equipamentos ASSET-01, alertas e vínculos work center | — | — | — | NOT_STARTED |
| FAC-02 | 3D-07 | Sequência de operações/buffers governados por work orders e eventos reais | — | — | — | NOT_STARTED |
| FAC-03 | 3D-07 | Braço articulado pick/place IK, prensa, CNC, inspeção e AGV em caminho válido | — | — | — | NOT_STARTED |
| FAC-04 | 3D-07 | Interrupção de máquina em t, fila, replanejamento proposto e OEE/Gantt válidos | — | — | — | NOT_STARTED |
| FAC-05 | 3D-07 | Inspector equipamento, heatmap utilização, corte do galpão e modo top-down | — | — | — | NOT_STARTED |
| WHD-01 | 3D-08 | Armazém modular com racks, docas, staging, recarga, AS/RS e ocupação por bin | — | — | — | NOT_STARTED |
| WHD-02 | 3D-08 | AMRs/AGVs com recarga, reserva de corredor, deadlock e empilhadeira articulada | — | — | — | NOT_STARTED |
| WHD-03 | 3D-08 | Stacker crane AS/RS com lock exclusivo, garfo telescópico e short pick | — | — | — | NOT_STARTED |
| WHD-04 | 3D-08 | Picking em grafo, comparação de políticas e scan simulado com validação ID | — | — | — | NOT_STARTED |
| WHD-05 | 3D-08 | Inspector bin/SKU/AMR, heatmaps por evento, corte de níveis e busca | — | — | — | NOT_STARTED |
| CARGO3D-01 | 3D-09 | Furgão, caminhão rígido, cavalo mecânico e semirreboque paramétricos | — | — | — | NOT_STARTED |
| CARGO3D-02 | 3D-09 | Cutaway, transparência, explodida, câmera interna, replay e vínculo ALG-05 | — | — | — | NOT_STARTED |
| CARGO3D-03 | 3D-09 | Edição manual preview + revalidação server-side rejeitando planos inválidos | — | — | — | NOT_STARTED |
| CARGO3D-04 | 3D-09 | Centro de massa exato + distribuição longitudinal 2 apoios / N/A multi-eixo | — | — | — | NOT_STARTED |
| CARGO3D-05 | 3D-09 | Lab isolado Rapier de frenagem/curva sem alterar plano operacional | — | — | — | NOT_STARTED |
| CARGO3D-06 | 3D-09 | Medidores peso/volume/COM, lista de restrições, sequência e relatório | — | — | — | NOT_STARTED |
| PORT3D-01 | 3D-10 | Porto completo: água, cais, berços, gate, bay-row-tier, STS/RTG, navio, rail | — | — | — | NOT_STARTED |
| PORT3D-02 | 3D-10 | Ciclo animado STS/RTG com attach/detach único e interlock de pilha | — | — | — | NOT_STARTED |
| PORT3D-03 | 3D-10 | Navio em berço por janela, slots e impacto de atraso em fila/guindaste | — | — | — | NOT_STARTED |
| PORT3D-04 | 3D-10 | Gate, pátio, transbordo rodovia-ferrovia-porto e chain of custody única | — | — | — | NOT_STARTED |
| PORT3D-05 | 3D-10 | Seleção/busca bay-row-tier, filtros, dwell, moves/h e 2D preservado | — | — | — | NOT_STARTED |
| RAIL-01 | 3D-11 | Módulo Core `com.atlas.rail` (`V68`) com grafo métrico, blocos, desvios e APIs | — | — | — | NOT_STARTED |
| RAIL-02 | 3D-11 | Locomotiva/vagões, composição ordenada, acoplamento parado e unicidade | — | — | — | NOT_STARTED |
| RAIL-03 | 3D-11 | Despacho com reserva exclusiva de bloco, comprimento, interlocking e validador | — | — | — | NOT_STARTED |
| RAIL-04 | 3D-11 | Movimento 3D por arc-length em curvas, bogies orientados e sinais virtuais | — | — | — | NOT_STARTED |
| RAIL-05 | 3D-11 | Integração multimodal terminal/CD, tarifas/custos e scheduler verificado | — | — | — | NOT_STARTED |
| RAIL-06 | 3D-11 | UI composição, agenda, diagrama de blocos 2D e pátio ferroviário 3D | — | — | — | NOT_STARTED |
| DC-01 | 3D-12 | Modelo lógico `com.atlas.datacenter` (`V69`) rack 42U, colisão U, equipamentos | — | — | — | NOT_STARTED |
| DC-02 | 3D-12 | Adapter read-only allowlisted (Micrometer/Actuator/Engine) sem Docker socket/shell | — | — | — | NOT_STARTED |
| DC-03 | 3D-12 | Provenance OBSERVED/ESTIMATED/SIMULATED/STATIC e N/A honesto | — | — | — | NOT_STARTED |
| DC-04 | 3D-12 | Rack cutaway, níveis U, links dependência, séries temporais e falhas simuladas | — | — | — | NOT_STARTED |
| DC-05 | 3D-12 | RBAC, isolamento tenant, quotas e sanitização sem vazar segredos/IPs | — | — | — | NOT_STARTED |
| SIM3D-01 | 3D-15 | Theater com snapshot congelado, checkpoints+deltas, play/pause/step/seek/speeds | — | — | — | NOT_STARTED |
| SIM3D-02 | 3D-15 | Coordenação SimPy (L0) com MotionSpan (L3) e interrupção/reconciliação | — | — | — | NOT_STARTED |
| SIM3D-03 | 3D-15 | Comparação baseline vs falha com KPIs auditáveis e timeline alinhada | — | — | — | NOT_STARTED |
| SIM3D-04 | 3D-15 | Rastreamento multi-site de pedido/contêiner, cadeia causal e relatório JSON/CSV | — | — | — | NOT_STARTED |
| SIM3D-05 | 3D-15 | Cancelamento real, zero effect leakage operacional e determinismo lógico | — | — | — | NOT_STARTED |
| PERF3D-01 | 3D-17 | 60 FPS mediana cena moderada (2k static + 100 móveis, medium, GPU ref.) | — | — | — | NOT_STARTED |
| PERF3D-02 | 3D-17 | ≥30 FPS mediana stress (10k instâncias + 100–200 móveis, low) | — | — | — | NOT_STARTED |
| PERF3D-03 | 3D-17 | 1.000 agentes lógicos 24h sem OOM, ≤120 s | — | — | — | NOT_STARTED |
| PERF3D-04 | 3D-17 | Carga inicial ≤10 s frio / ≤3 s quente, assets iniciais ≤30 MiB | — | — | — | NOT_STARTED |
| PERF3D-05 | 3D-17 | Seleção/resposta visual ≤100 ms p95 sem long tasks >200 ms | — | — | — | NOT_STARTED |
| PERF3D-06 | 3D-17 | Estado persistido refletido na cena p95 ≤2 s em carga leve | — | — | — | NOT_STARTED |
| PERF3D-07 | 3D-17 | Replay seek em 10k eventos ≤2 s p95 | — | — | — | NOT_STARTED |
| PERF3D-08 | 3D-17 | Catálogo distribuído ≤250 MiB e orçamento de bundle documentado | — | — | — | NOT_STARTED |
| PERF3D-09 | 3D-17 | 20 trocas de cena com heap estável (≤15% diferença ou cache justificado) | — | — | — | NOT_STARTED |
| PERF3D-10 | 3D-17 | Packing 200 pacotes ≤10 s; simulação 7d/10k eventos ≤60 s preservados | — | — | — | NOT_STARTED |
| PERF3D-11 | 3D-17 | RAM stack lite + Chromium 1 cena ≤12 GiB | — | — | — | NOT_STARTED |
| PERF3D-12 | 3D-17 | 1k agentes sem draw per agent/tick; cancelamento ≤5 s | — | — | — | NOT_STARTED |
| SEC3D-01 | 3D-17 | IAM/RBAC/tenant/site em cenas, assets, editor, rail, métricas e stream | — | — | — | NOT_STARTED |
| SEC3D-02 | 3D-17 | Upload allowlist GLB/JSON, quota, anti-script/SSRF/traversal | — | — | — | NOT_STARTED |
| SEC3D-03 | 3D-17 | Métricas read-only escopadas, limites de cardinalidade/tempo, sem credenciais | — | — | — | NOT_STARTED |
| SEC3D-04 | 3D-17 | Deps pinadas, SBOM, licenças de assets e scan sem críticas/altas | — | — | — | NOT_STARTED |
| REL3D-01 | 3D-17 | Reconnect/gap/dedupe, worker crash, asset falho, stale visível | — | — | — | NOT_STARTED |
| REL3D-02 | 3D-17 | Persistência e backup/restore de drafts, versões, manifest, bindings e replay | — | — | — | NOT_STARTED |
| REL3D-03 | 3D-17 | Observabilidade por cena/run/version + correlationId sem PII | — | — | — | NOT_STARTED |
| REL3D-04 | 3D-17 | Zero mutação operacional por preview/física/simulação (prova por hash) | — | — | — | NOT_STARTED |
| REL3D-05 | 3D-17 | A11y, fallback sem WebGL, 1440/1920/390, teclado e reduced motion | — | — | — | NOT_STARTED |

## Cenários Obrigatórios (`DT-S00`–`DT-S13`)

| ID | Descrição | Onda | Teste | Evidência | Status |
|---|---|---|---|---|---|
| DT-S00 | Cadeia base 24h / 7 dias com baseline e replay | 3D-15 | — | — | NOT_STARTED |
| DT-S01 | Máquina parada em intervalo definido + buffer/replan | 3D-07/15 | — | — | NOT_STARTED |
| DT-S02 | Robô descarrega bateria / rota bloqueada sem duplicação | 3D-08/13/15 | — | — | NOT_STARTED |
| DT-S03 | Duas missões cruzam corredor estreito + deadlock recovery | 3D-13/15 | — | — | NOT_STARTED |
| DT-S04 | Packing impossível ou edição manual colidente rejeitada | 3D-09/15 | — | — | NOT_STARTED |
| DT-S05 | Experimento local de frenagem sintética sem mutar plano | 3D-09/15 | — | — | NOT_STARTED |
| DT-S06 | Guindaste indisponível / perda de janela de berço | 3D-10/15 | — | — | NOT_STARTED |
| DT-S07 | Dois trens disputam bloco / desvio indisponível | 3D-11/15 | — | — | NOT_STARTED |
| DT-S08 | Bloqueio de lane rodoviária / congestionamento + ETA | 3D-06/13/15 | — | — | NOT_STARTED |
| DT-S09 | Incidente de serviço observado e temperatura sintética | 3D-12/15 | — | — | NOT_STARTED |
| DT-S10 | Layout inválido, edição concorrente e versão obsoleta | 3D-05/15 | `twin-editor-3d05.spec.ts` | `docs/evidence/3d-05/scene-studio-conflict.png` | PASS |
| DT-S11 | Reset/reconnect durante playback e seek em evento interrompido | 3D-15 | — | — | NOT_STARTED |
| DT-S12 | Falha combinada fornecedor, máquina, AMR e terminal | 3D-15 | — | — | NOT_STARTED |
| DT-S13 | Sem WebGL, contexto perdido e asset inválido com fallback 2D | 3D-01/15 | — | — | NOT_STARTED |

## Matriz E2E Obrigatória (`E3D-01`–`E3D-20`)

| ID | Fluxo | Onda | Teste | Evidência | Status |
|---|---|---|---|---|---|
| E3D-01 | Mundo → selecionar site → zoom → voltar preservando contexto | 3D-06 | — | — | NOT_STARTED |
| E3D-02 | Asset Library: preview orbitável, variante, licença, bounds e rig | 3D-02 | `twin-assets-3d02.spec.ts` | `docs/evidence/3d-02/g3d-02-summary.json` | PASS |
| E3D-03 | Scene Studio: criar layout, transformar, undo/redo, salvar/reabrir | 3D-05 | `twin-editor-3d05.spec.ts` | `docs/evidence/3d-05/scene-studio-template.png` | PASS |
| E3D-04 | Scene Studio: conflito de versão, colisão, vínculo inválido e publicar | 3D-05 | `twin-editor-3d05.spec.ts` | `docs/evidence/3d-05/scene-studio-conflict.png` | PASS |
| E3D-05 | Fábrica KIT-A: braço IK, esteira, inspeção e conservação | 3D-07 | — | — | NOT_STARTED |
| E3D-06 | Falha de máquina durante ação, pause e replanejamento | 3D-07 | — | — | NOT_STARTED |
| E3D-07 | Armazém: AMR + empilhadeira + AS/RS, picking e staging | 3D-08 | — | — | NOT_STARTED |
| E3D-08 | Congestionamento e deadlock multiagente resolvidos | 3D-13 | — | — | NOT_STARTED |
| E3D-09 | Cargo: 200 caixas, cutaway, edição válida e inválida rejeitada | 3D-09 | — | — | NOT_STARTED |
| E3D-10 | Cargo Physics Lab: curva/frenagem + COM sem mutar operação | 3D-09 | — | — | NOT_STARTED |
| E3D-11 | Porto: guindaste STS/RTG com contêiner, slot inválido rejeitado | 3D-10 | — | — | NOT_STARTED |
| E3D-12 | Rail: dois trens, reserva única e desvio fechado | 3D-11 | — | — | NOT_STARTED |
| E3D-13 | Transbordo rodovia–rail–porto, navio, custódia e ledger íntegros | 3D-14 | — | — | NOT_STARTED |
| E3D-14 | Data center: rack 42U, métrica OBSERVED/stale e SIMULATED | 3D-12 | — | — | NOT_STARTED |
| E3D-15 | Theater: baseline/falhas, play/pause/step/seek e hash lógico | 3D-15 | — | — | NOT_STARTED |
| E3D-16 | Isolamento 2 tenants + papel sem edição (cena/asset/métrica/stream) | 3D-17 | — | — | NOT_STARTED |
| E3D-17 | Perda WebGL, asset falho, reconnect sem duplicação | 3D-17 | — | — | NOT_STARTED |
| E3D-18 | 20 trocas de cena, stress, memória e cancelamento | 3D-17 | — | — | NOT_STARTED |
| E3D-19 | Backup/restore/migrate e clone limpo reproduzível | 3D-18 | — | — | NOT_STARTED |
| E3D-20 | Regressão integral E2E-A/B/C do plano original | 3D-18 | — | — | NOT_STARTED |
