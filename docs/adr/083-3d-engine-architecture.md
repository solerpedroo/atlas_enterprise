# ADR 083 — Arquitetura da Expansão Atlas Digital Twin Engine (Ondas 3D-00 a 3D-18)

- **Data:** 2026-12-26
- **Status:** Aceito
- **Requisitos cobertos:** `PROD-01`–`PROD-06`, `INT-01`–`INT-08`, `ASSET-01`–`ASSET-08`, `PHY-01`–`PHY-07`, `UX3D-01`–`UX3D-06`

## Contexto

A expansão avançada de computação gráfica, modelagem tridimensional, simulação física e gêmeos digitais industriais (19 ondas, `3D-00` a `3D-18`) evolui o Atlas Enterprise existente sem criar um segundo produto. Na auditoria `3D-00` (`a11db33`), confirmamos:
- Core Java 21 / Spring Boot 3.5 / Spring Modulith (`V1`–`V66`), PostgreSQL/PostGIS, RabbitMQ, Keycloak, Python 3.12 (`OR-Tools`, `SimPy 4.1.2`), React 19 + Three.js 0.187 + R3F 9.8 + Drei 10.7 + MapLibre 5.24 + Zustand 5.1 + Zod 4.6.
- As 6 cenas iniciais existentes (`FactoryTwin`, `WarehouseTwin`, `PortTwin`, `CargoTwin`, `NetworkCenter`, `SimulationTheater`) renderizam principalmente caixas instanciadas isoladas em componentes monolíticos, sem biblioteca de assets GLB articulados, sem física Rapier, sem editor de layouts versionado e sem módulos ferroviário e de data center.
- O ambiente de referência possui CPU 12 cores, 15,3 GiB RAM, Intel Raptor Lake-P UHD Graphics (`Mesa 26.3.2`, acessível via Playwright EGL `--use-gl=angle --use-angle=gl-egl`) e NVIDIA RTX 3050 6 GB; **Blender não está instalado no host**.

## Decisão

1. **Arquitetura compartilhada e autoridade preservada**:
   - Todo o motor 3D compartilhado reside em `apps/web/src/features/twin/` (`engine/`, `assets/`, `editor/`, `world/`, `factory/`, `warehouse/`, `cargo/`, `port/`, `rail/`, `datacenter/`, `theater/`, `ui/`), preservando todas as rotas e tabelas existentes do Atlas Enterprise e seu fallback 2D/tabela.
   - O Core Java continua autoridade exclusiva de estado operacional, autorização por tenant/site/papel, versionamento e aprovação. Adicionamos os módulos Modulith `com.atlas.twin` (`V67`), `com.atlas.rail` (`V68`) e `com.atlas.datacenter` (`V69`) com DTOs sempre prefixados por domínio para evitar colisões no OpenAPI.
   - A camada visual/física/simulação nunca grava diretamente em tabelas operacionais (`inventory_movement`, `sales_order`, `work_order`, etc.).

2. **Pipeline reproduzível de assets GLB sem dependência de Blender no runtime (`ASSET-06`)**:
   - Como Blender não está presente no host e não deve ser exigido do usuário final, implementamos geradores procedurais determinísticos em Node.js/TypeScript (`scripts/3d/build_assets.mjs`) que constroem malhas tridimensionais reconhecíveis, articuladas e multi-componente diretamente em binários **glTF 2.0 (`.glb`)** padrão Khronos, acompanhados de `LOD0`/`LOD1`/`LOD2`, nós nomeados de junta (`rig`), proxies de colisor, `sockets`, materiais PBR compartilhados, animações keyframed e `assets/3d/manifest/catalog.json` com checksums SHA-256 e licença própria `MIT`.
   - Um validador independente (`scripts/3d/validate_assets.mjs`) verifica todas as ≥38 famílias quanto a esquema, integridade binária GLB, dimensões/bounds finitos, contagem de triângulos por LOD, presença de sockets/colliders/clips e ausência de URIs remotas ou scripts.

3. **Física Rapier 3D em Web Worker (`PHY-01`–`07`)**:
   - Adotamos `@dimforge/rapier3d-compat` (licença Apache-2.0) executando em Web Worker dedicado (`features/twin/engine/workers/`) com passo fixo `dt = 1/60 s`, acumulador limitado (máx. 4 substeps por frame), camadas de colisão, joints `prismatic`/`revolute` e ownership exclusivo de carga. Em caso de falha/indisponibilidade do worker, o adaptador comuta explicitamente para fallback cinemático rotulado.

4. **Navegação multiagente e separação L0–L3 (`NAV-01`–`08`)**:
   - L0 (Core/SimPy) governa eventos discretos e recursos; L1 governa grafo dirigido navegável, busca A*/Dijkstra com validador independente, reservas espaço-temporais e detecção/resolução de deadlock por grafo *wait-for*; L2 (Rapier) executa física local em zonas delimitadas e Physics Labs; L3 executa interpolação visual e rigs articulados/IK.

5. **Qualidade gráfica, GPU e fallback (`UX3D-06`, `PERF3D`)**:
   - WebGL 2 é a linha de base obrigatória; perfis `LOW`, `MEDIUM`, `HIGH` e `FALLBACK` 2D são selecionáveis e detectam automaticamente software renderers (SwiftShader/llvmpipe). Benchmarks registram explicitamente o renderer efetivo (hardware Intel Mesa EGL vs SwiftShader headless).

## Consequências

- Reprodutibilidade total em clone limpo sem dependência de software proprietário, chaves pagas ou instalação manual do Blender.
- Cada onda (`3D-01` a `3D-18`) entrega verticalmente contrato backend + assets + comportamento + UI + testes unitários/contrato/E2E + evidência sanitizada.
