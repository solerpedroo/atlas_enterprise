# ADR 085 — Motor Físico Rapier 3D WASM e Isolamento de Domínio (Onda 3D-03)

- **Data:** 2026-12-26
- **Status:** Aceito
- **Requisitos cobertos:** `PHY-01`–`PHY-07`, `CARGO3D-05`

## Contexto

O contrato exige física operacional simplificada em ambiente fechado (corpos rígidos `STATIC`/`KINEMATIC`/`DYNAMIC`, colisores primitivos, `layer masks`, CCD seletivo, juntas `prismatic`/`revolute` com limites, acoplamento de carga com ownership único e laboratório de frenagem de carga) mantendo separação estrita L0–L3 sem mutar o estado operacional do Core.

## Decisão

1. **Engine WASM `@dimforge/rapier3d-compat` (licença Apache-2.0)**:
   - Pinado exatamente em `apps/web/package.json` (`--save-exact`), 0 vulnerabilidades.
   - Funciona nativamente tanto em browsers (Vite) quanto em testes analíticos Vitest/Node sem plugins nativos proprietários.
2. **Passo fixo determinístico e acumulador limitado (`PHY-01`)**:
   - `FIXED_DT = 1/60 s`, `GRAVITY_Y = -9.80665 m/s²`, `MAX_SUBSTEPS = 4`. Deltas de frame excedentes são limitados e sinalizados via `lagClamped`.
3. **Ownership único e isolamento (`PHY-03`, `PHY-06`, `REL3D-04`)**:
   - `attachCargo` mantém mapa exclusivo `ownerByCargo`, rejeitando dupla captura concorrente e preservando contagem exata de corpos sem duplicação.
   - Todo estado gerado por `RapierPhysicsWorld` carrega `provenance: "SIMULATED"` e o `PhysicsLab` nunca executa escrita em endpoints operacionais.
4. **Debug visual desligado por padrão (`PHY-07`)**:
   - Overlay wireframe de colisores/juntas inicia desativado (`debugOverlay = false`) e pode ser alternado pelo usuário no laboratório.
