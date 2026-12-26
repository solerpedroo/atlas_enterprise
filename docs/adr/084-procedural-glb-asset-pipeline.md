# ADR 084 — Pipeline Procedural de Assets glTF 2.0 (`.glb`) e Biblioteca 3D (Onda 3D-02)

- **Data:** 2026-12-26
- **Status:** Aceito
- **Requisitos cobertos:** `ASSET-01`–`ASSET-08`, `UX3D-05`, `E3D-02`

## Contexto

O contrato `ASSET-01` exige no mínimo 38 famílias industriais reconhecíveis, proporcionais, articuladas quando aplicável, com `LOD0`/`LOD1`/`LOD2`, materiais PBR, sockets, collider proxies, licenças claras e build reproduzível sem exigir Blender no ambiente do usuário final (`ASSET-06`). O host de desenvolvimento não possui Blender instalado.

## Decisão

1. **Gerador procedural determinístico em Node.js (`scripts/3d/build_assets.mjs`)**:
   - Produz **40 famílias industriais** (38 obrigatórias + `amr-charger` + `operator-avatar`) distribuídas nos 7 grupos (`INDUSTRIAL: 9`, `WAREHOUSE: 9`, `ROAD: 5`, `PORT: 5`, `RAIL: 4`, `DATACENTER: 5`, `ENVIRONMENT: 3`), totalizando **120 binários Khronos glTF 2.0 (`.glb`)** (`LOD0`, `LOD1`, `LOD2`).
   - Cada família utiliza primitivas multi-componente (caixas, cilindros com tampas e normais explícitas, prismas chanfrados/inclinados) e paleta PBR compartilhada de 20 materiais metálico-rugosidade (sem texturas externas ou marcas registradas).
   - Equipamentos articulados (`robot-6axis`, `cnc-mill`, `hydraulic-press`, `conveyor-straight`, `inspection-station`, `forklift-counterbalance`, `amr-carrier`, `asrs-stacker-crane`, `loading-dock`, `utility-van`, `rigid-truck`, `semi-trailer`, `sts-quay-crane`, `rtg-yard-crane`, `rail-locomotive`, `rail-flatcar`, `rail-track-switch`, `dc-rack-42u`, `operator-avatar`) preservam hierarquia de nós nomeados e animações keyframed glTF em `LOD0` e `LOD1`.
   - Tamanho total do catálogo: **2,15 MiB** (orçamento máximo: 250 MiB).

2. **Validador independente e reprodutibilidade bit-a-bit (`scripts/3d/validate_assets.mjs`)**:
   - Verifica `catalog.json` (versionado em git), integridade binária GLB v2, SHA-256 de todos os 120 arquivos, bounds positivos finitos, orçamentos de triângulos por categoria/LOD, nós articulados obrigatórios, licença `MIT` e ausência de URIs remotas ou `<script>`.
   - `make assets-build` e `npm run prebuild` reconstroem determinísticamente `assets/3d/generated/` e o espelho público local `apps/web/public/assets/3d/` com SHA-256 idêntico em execuções consecutivas.

3. **Loader com cache por contagem de referências e Biblioteca 3D (`AssetLibrary.tsx`, `GlbEntityMesh.tsx`)**:
   - `GlbAssetCache` restringe carregamentos estritamente ao prefixo `/assets/3d/`, clona grafos para instâncias, mantém contagem de referências + expiração TTL e executa `disposeObject3D` ao liberar.
   - `AssetLibrary` carrega apenas o modelo atualmente selecionado em preview 3D orbitável com troca de LOD0/1/2, wireframe, reprodução de animação e ficha técnica completa.
