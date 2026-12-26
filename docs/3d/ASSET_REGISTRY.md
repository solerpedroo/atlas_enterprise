# Registro de Assets 3D — `ASSET_REGISTRY` (`ASSET-01`–`ASSET-08`)

Este documento mantém o inventário canônico das famílias de modelos 3D gerados pelo pipeline reproduzível (`scripts/3d/build_assets.mjs`) e validados por `scripts/3d/validate_assets.mjs`.

## Convenções técnicas

- **Formato de distribuição:** glTF 2.0 binário (`.glb`) local em `assets/3d/generated/<familyId>/lod{0,1,2}.glb`, com manifesto em `assets/3d/manifest/catalog.json` (servido também em `apps/web/public/assets/3d/`).
- **Unidade e eixo:** 1 unidade = 1 metro, `Y-up`, mão direita, pivô na base central `(0, 0, 0)` (salvo equipamentos suspensos documentados).
- **Licença:** autoria original do repositório Atlas Enterprise (`MIT`), zero logotipos protegidos, zero URIs externas.
- **Validação automática (`make assets-validate`):** integridade GLB, SHA-256, bounds finitos, orçamento de triângulos por categoria/LOD, nós articulados nomeados, proxies de colisor e sockets obrigatórios.

## Catálogo obrigatório (38 famílias mínimas)

| Grupo | Qtd. | Famílias planejadas (`3D-02`) | Status |
|---|---:|---|---|
| Industrial | 8 | `robot-6axis`, `cnc-mill`, `hydraulic-press`, `conveyor-straight`, `conveyor-curved`, `inspection-station`, `assembly-workbench`, `control-panel` | PENDING (3D-02) |
| Armazém | 8 | `pallet-rack`, `euro-pallet`, `shipping-box`, `forklift-counterbalance`, `amr-carrier`, `agv-tugger`, `asrs-stacker-crane`, `loading-dock` | PENDING (3D-02) |
| Rodoviário | 5 | `utility-van`, `rigid-truck`, `tractor-unit`, `semi-trailer`, `road-signal` | PENDING (3D-02) |
| Portuário | 5 | `iso-container`, `container-vessel`, `sts-quay-crane`, `rtg-yard-crane`, `terminal-tractor` | PENDING (3D-02) |
| Ferroviário | 4 | `rail-locomotive`, `rail-flatcar`, `rail-track-switch`, `rail-signal` | PENDING (3D-02) |
| Data Center | 5 | `dc-rack-42u`, `dc-server-2u`, `dc-network-switch`, `dc-ups-unit`, `dc-crac-cooling` | PENDING (3D-02) |
| Ambiente | 3 | `industrial-hall`, `office-building`, `modular-road` | PENDING (3D-02) |

*(A tabela completa por família com SHA-256, triângulos LOD0/LOD1/LOD2, bytes, sockets e rigs será atualizada automaticamente na conclusão de `3D-02`.)*
