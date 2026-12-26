# Auditoria Visual — Atlas Digital Twin Engine (Baseline 3D-00 e Evolução)

Referência inicial: commit `a11db33`, evidências em `docs/evidence/3d-00/`. Auditoria complementar da UI de base em `VISUAL_AUDIT.md`.

## Inventário das 6 cenas baseline (`docs/evidence/3d-00/`)

| Cena | Captura baseline | Renderer medido | Diagnóstico visual e lacunas identificadas | Prioridade / Onda |
|---|---|---|---|---|
| **Factory Twin** | `docs/evidence/3d-00/twin-factory.png` | SwiftShader (18 draws, 476 batch, 938 ms first draw) | Composição instanciada de 6 estações (`PRO-01..03`, `MON-01..03`), esteiras e arcos de inspeção. **Lacunas:** sem malhas GLB articuladas, braço robótico estático sem IK/pick-and-place, prensa/CNC sem movimento de curso/porta, sem AGVs trafegando em grafo, sem heatmap de utilização nem corte de galpão. | P1 → 3D-02, 3D-04, 3D-07 |
| **Warehouse 3D** | `docs/evidence/3d-00/warehouse-3d.png` | SwiftShader | Racks, doca e paletes instanciados, inspetor funcional. **Lacunas:** sem AS/RS stacker crane, sem AMRs/AGVs com recarga e reservas de corredor, empilhadeira sem articulação real de mastro/garfo/attach, sem heatmap de eventos ou stress 1.000+ bins. | P1 → 3D-02, 3D-04, 3D-08 |
| **Port Twin** | `docs/evidence/3d-00/twin-port.png` | SwiftShader | 2 pórticos STS, portões, blocos `A20`/`B40` e faixa d'água. **Lacunas:** sem navio atracado na captura padrão, sem RTG/RMG, sem ciclo animado de gantry/trolley/spreader/attach, sem terminal tractors e sem ramal ferroviário. | P1 → 3D-02, 3D-04, 3D-10 |
| **Cargo Studio / Twin** | `docs/evidence/wave-05/cargo-8b41476.png` | SwiftShader | Compartimento retangular com caixas ALG-05 e controles básicos. **Lacunas:** falta geometria paramétrica completa dos 4 veículos (furgão, rígido, cavalo mecânico, semirreboque), edição manual validada no servidor, visualização de COM/reações e Physics Lab de frenagem. | P1 → 3D-02, 3D-03, 3D-09 |
| **Network Center / World** | `docs/evidence/3d-00/network-sea.png` | MapLibre offline | Mapa regional 2D escuro (Natural Earth 1:50M) com trechos rodoviários/marítimos. **Lacunas:** falta mundo 3D com chunks/LOD/origin rebasing, complexos industriais 3D, faixas ferroviárias, veículos no grafo e drill-in contínuo preservando seleção/tempo. | P1 → 3D-06, 3D-13 |
| **Simulation Theater** | `docs/evidence/3d-00/twin-theater.png` | 2D SVG/tabela | Controles play/step/seek e gráfico de checkpoints. **Lacunas:** falta viewport 3D integrado sincronizado ao relógio lógico, comparação baseline vs falha no palco 3D e cobertura dos 14 cenários `DT-S00`–`DT-S13`. | P1 → 3D-15 |
| **Fallback 2D (390px)** | `docs/evidence/3d-00/factory-fallback.png` | Sem WebGL | Planta SVG 2D + tabela operacional limpas e responsivas em `390px`. Manter e estender para todas as novas cenas (Rail, Data Center, Scene Studio, Network World). | Baseline OK → preservar em 3D-01..18 |
| **Scene Studio / Asset Library / Rail / Data Center** | Ausentes em `a11db33` | N/A | Módulos novos da expansão (editor profissional, biblioteca ≥38 famílias, pátio ferroviário e data center 42U). | P1 → 3D-02, 3D-05, 3D-11, 3D-12 |

## Notas de hardware para QA visual

- Em modo headless padrão, Playwright utiliza **SwiftShader** (software Vulkan).
- Validado em `3D-00` que Playwright Chromium neste host suporta aceleração real **Intel Mesa EGL** (`ANGLE (Intel, Mesa Intel(R) Graphics (RPL-P), OpenGL ES 3.2)`) via `--use-gl=angle --use-angle=gl-egl --enable-webgl --ignore-gpu-blocklist`.
- Toda captura de auditoria e benchmark registrará o renderer efetivo, viewport, DPR, perfil (`low`/`medium`/`high`) e commit SHA.

## Auditoria Visual das Entregas (`3D-01`–`3D-16`) e Defeitos Corrigidos

Todas as 7 cenas 3D, a Biblioteca de 40 Famílias, Physics Lab, Mechanism Viewer, Scene Studio, Multi-Agent Lab e Simulation Theater 3D foram capturadas e inspecionadas visualmente em execução real (`docs/evidence/3d-01/` a `docs/evidence/3d-16/`).

| Onda / Cena | Evidência Capturada | Defeito Visual / Técnico Detectado | Correção Aplicada e Revalidada |
|---|---|---|---|
| `3D-02` Asset Library | `docs/evidence/3d-02/asset-*.png`, `factory-glb-scene.png` | 4 famílias pequenas excediam 100 tris no LOD2 e `.twin-kv` desalinhava rótulos | LOD2 simplificado para `0` erros em `validate_assets.mjs`; alinhamento grid `minmax(86px, auto) 1fr` |
| `3D-03` Physics Lab | `docs/evidence/3d-03/physics-*.png` | CSP bloqueava `WebAssembly.instantiate()` (0 corpos renderizados) | Adicionado `'wasm-unsafe-eval'` e `worker-src 'self' blob:` em `nginx.conf`; `security-scan` PASS |
| `3D-04` Mechanism Viewer | `docs/evidence/3d-04/mechanism-*.png` | Câmera da grua STS cortava a lança de 23 m ao alternar mecanismo | Remount por `key={mechanism}` e câmera escalada ao bounding box |
| `3D-05` Scene Studio | `docs/evidence/3d-05/scene-studio-*.png` | Campos numéricos de snap estreitos (`58px`) truncavam valores | Largura ampliada para `78px` + banner `409 Conflict` e fallback 2D validados |
| `3D-06` Network World | `docs/evidence/3d-06/world-lane-blocked.png` | 436 sites sintéticos de rodadas E2E sobrepostos em Campinas (16,2 s) | Filtro de hubs operacionais principais sem sobreposição (tempo caiu para 3,5 s) |
| `3D-08` Warehouse 3D | `docs/evidence/3d-08/warehouse-stress-1080.png` | `castShadow` em 1.080 instâncias saturava SwiftShader e input de scan apertado | Removido shadow-casting em `InstancedMesh` > 200 e layout vertical no formulário de scan (3,9 s) |
| `3D-09` / `3D-10` Cargo & Porto | `docs/evidence/3d-09/cargo-200-boxes.png`, `docs/evidence/3d-10/port-stress-2040.png` | Câmera próxima em carreta 13,6 m e pátio de 2.040 contêineres | Câmeras calibradas (`[14,8.5,16]` e `[44,28,44]`), esfera COM e interlock visíveis |
| `3D-11` Rail Yard 3D | `docs/evidence/3d-11/rail-yard-3d.png` | Câmera inicial cortava extremidades da malha de 130 m | Ajustada câmera para `[0, 42, 72]` (`fov: 48`) enquadrando blocos, desvios e composições |
| `3D-12` Data Center 3D | `docs/evidence/3d-12/datacenter-thermal-sim.png` | Tabela 4 colunas sofria overflow no painel `310px` e divergia de `label`/`freshness` | Cartões compactos sem overflow alinhados ao contrato real `DcMetricReading` |
| `3D-16` Temas & Mobile | `docs/evidence/3d-16/world-light-theme.png`, `mobile-390x844.png` | `.port-blocks` sem `tabIndex={0}` em 390px no `axe-core` | Adicionado `tabIndex={0}` em `Port.tsx` e media queries `<=640px`; **4/4 WCAG A+AA PASS (14 módulos)** |

## Evolução Visual v2.0 — Pipeline CAD Procedural, PBR Linear glTF 2.0 e Studio IBL Offline

Após a entrega baseline `v2.0.0-3d-lab`, foi realizada uma auditoria crítica de qualidade geométrica e fotométrica dos 40 modelos e 12 viewports 3D, elevando o catálogo para a versão **`2.0.0` (`atlas-3d-v2`, `5.142,6 KiB` / `5,02 MiB`, `0` erros em `make assets-validate`)**:

| Melhoria | Diagnóstico Anterior (v1.0) | Solução Implementada (v2.0) | Evidência Revalidada |
|---|---|---|---|
| **Geometria CAD Procedural (`build_assets.mjs`)** | Cilindros facetados (`flat normals`), caixas sem chanfro, estruturas sem treliças diagonais nem cabos curvos | `MeshBuilder` v2.0 com normais analíticas suaves (`cylinder`, `sphere`, `torus`, `strut`, `tubePath`), sólidos chanfrados de 26 faces (`bevelBox`), vigas diagonais 3D (`boxBeam`), guarda-corpos (`railing`), flanges parafusados (`flangeBolts`) e rodas 6-furos (`buildWheel`). Exemplos de densidade LOD0: `robot-6axis` (`432 → 2.800 tris`), `sts-quay-crane` (`276 → 1.964 tris`), `forklift-counterbalance` (`588 → 3.500 tris`), `rail-locomotive` (`1.272 → 4.312 tris`), `rtg-yard-crane` (`4.644 tris`), `tractor-unit` (`4.252 tris`), `dc-rack-42u` (`132 → 904 tris`) | `docs/evidence/3d-02/asset-*.png` |
| **Calibração Linear PBR (glTF 2.0 §3.9.2)** | Valores `baseColorFactor` sRGB eram interpretados como lineares pelo Three.js, lavando metais escuros para cinza claro e pinturas industriais para tons pastéis | Conversão exata IEC 61966-2-1 sRGB → Linear RGB (`lin`/`srgb`/`srgb3`) para todos os 28 materiais PBR industriais (`chrome_polished`, `brushed_alu`, `cast_iron`, `anodized_dark`, `safety_yellow`, `safety_orange`, `industrial_blue`, `atlas_teal`, `glass_tinted`, `glass_clear`, LEDs emissivos) | `docs/evidence/3d-02/asset-*.png`, `docs/evidence/3d-07/factory-running.png` |
| **Studio HDR IBL Offline + Pisos Procedurais (`StudioEnvironment.tsx`)** | Iluminação apenas direcional sem reflexos especulares de ambiente e pisos sólidos sem microtextura | `RoomEnvironment` + `PMREMGenerator` em cache por `WebGLRenderer` (100% offline, zero URL externa), `ACESFilmicToneMapping` calibrado (`exposure = 0.98`), iluminação 3 pontos (key quente + sky fill frio + rim Atlas teal) e texturas procedurais determinísticas em canvas (`concrete`, `asphalt`, `datacenter`) | Todas as cenas em `docs/evidence/3d-01/`..`3d-16/` |
| **Aterramento e Molduras de Status (`GlbEntityMesh.tsx`)** | Placa colorida espessa de 6 cm sob cada ativo gerava aspecto artificial de "bloco de brinquedo" | Substituída por sombra de contato suave rente ao solo (`opacity 0.38`) + moldura perimetral fina de status semântico (`0.012 m`) + `castShadow`/`receiveShadow` | `docs/evidence/3d-07/factory-running.png`, `docs/evidence/3d-10/port-demo.png` |
| **Defeitos Geométricos Detectados na Auditoria v2.0** | 1) Faixa lateral da empilhadeira (`forklift-counterbalance`) duplicada dentro do loop `sx` projetando abas laterais (`bboxM[0] = 2.13 m`); 2) Proa bulbosa do `VESSEL-01` tangenciava a borda do cais em `PortTerminal3D.tsx` | 1) Faixa movida para fora do loop (`x = 0`), restaurando largura exata de `1,536 m`; 2) `VESSEL-01` movido para `z = -13.5`, flutuando integralmente na bacia sob as lanças STS | `docs/evidence/3d-02/asset-forklift-counterbalance.png`, `docs/evidence/3d-10/port-demo.png` |

## Revisão de 26/12/2026 em 25d0163d

Inspeção das capturas do Chromium em laboratório. O [Workbench recuperado](../evidence/3d-01/resynced.png) mostra cinco máquinas, PRO-02 na árvore, na planta e na tabela e o catálogo atlas-3d-v2. Há espaço para ampliar os rótulos da planta. A [fábrica](../evidence/3d-07/lab-state.png) distingue a simulação, a ordem de laboratório e o OEE simulado da revisão lida do Core.

O [teatro 3D](../evidence/3d-15/theater-dts12-3d.png) e a [alternativa 2D](../evidence/3d-15/theater-dts13-2d.png) agora identificam a origem local. A [comparação](../evidence/3d-15/comparison.png) mostra os dois horários e o escopo. A barra de controles ocupa grande parte da primeira tela. A câmera corta parte da estrutura do guindaste. Rever enquadramento, altura dos controles e legibilidade a 1440×900. As vistas de armazém, porto e carga com 1.080 posições, 2.040 contêineres e 200 caixas foram inspecionadas em laboratório. Densidade visual não comprova vínculos de domínio, colisão ou qualidade individual de cada modelo.
