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
