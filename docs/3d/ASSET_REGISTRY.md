# Registro de Assets 3D — `ASSET_REGISTRY` (`ASSET-01`–`ASSET-08`)

Gerado automaticamente a partir de `assets/3d/manifest/catalog.json` (`atlas-3d-v1`, gerador `atlas-procedural-glb/1.0.0`).

- **Famílias verificadas:** 40 (mínimo obrigatório: 38)
- **Total de binários GLB (LOD0/LOD1/LOD2):** 120
- **Tamanho total do catálogo:** 2152.3 KiB (orçamento: ≤ 250 MiB)
- **Licença:** MIT (Atlas Enterprise Original Procedural Asset)
- **Unidade / Eixo / Pivô:** metros (`m`), `Y-up`, mão direita, pivô `[0, 0, 0]`

## Catálogo completo

| Família | Grupo | Nome | Dimensões (m) | Tris LOD0 / LOD1 / LOD2 | LOD0 KiB | Juntas | Sockets | Clips | SHA-256 (LOD0) |
|---|---|---|---|---|---:|---|---|---|---|
| `robot-6axis` | INDUSTRIAL | Robô Articulado 6 Eixos | 2.105 × 2.185 × 1.15 | 432 / 276 / 204 | 37.0 | base_turret, shoulder_link, elbow_link, wrist_pitch | grip | pick_place_cycle | `12c11dc4ca18` |
| `cnc-mill` | INDUSTRIAL | Centro de Usinagem CNC Enclausurado | 3.61 × 3.07 × 2.335 | 300 / 228 / 204 | 28.1 | door_left, door_right, spindle_head | load | machining_cycle | `e65caad5295f` |
| `hydraulic-press` | INDUSTRIAL | Prensa Hidráulica Industrial | 3.12 × 3.04 × 2.2 | 240 / 144 / 144 | 21.9 | ram_slide | load | press_stroke | `813a4aefcaa8` |
| `conveyor-straight` | INDUSTRIAL | Esteira de Roletes Reta | 4 × 0.81 × 1.19 | 788 / 288 / 196 | 54.6 | roller_drive | infeed, outfeed | — | `096c7752324b` |
| `conveyor-curved` | INDUSTRIAL | Esteira Curva 90° | 2.21 × 0.87 × 2.21 | 432 / 288 / 216 | 27.2 | — | infeed, outfeed | — | `e0ac0602a4e1` |
| `inspection-station` | INDUSTRIAL | Estação de Inspeção Óptica | 2.24 × 2.65 × 1 | 156 / 116 / 116 | 15.6 | scanner_head | inspect | — | `7563883fcb9a` |
| `assembly-workbench` | INDUSTRIAL | Bancada de Montagem Industrial | 2.1 × 2.08 × 0.95 | 168 / 168 / 108 | 15.3 | — | load | — | `baa6747ec382` |
| `control-panel` | INDUSTRIAL | Painel CLP e Sensor Industrial | 0.84 × 2.33 × 0.54 | 116 / 104 / 24 | 12.5 | — | — | — | `fd0e741f978c` |
| `pallet-rack` | WAREHOUSE | Rack Porta-Paletes 3 Níveis | 2.88 × 4.6 × 1.28 | 336 / 288 / 144 | 23.2 | — | slot_1, slot_2, slot_3 | — | `2f2dd87db9a2` |
| `euro-pallet` | WAREHOUSE | Palete Padrão EPAL/PBR | 1.2 × 0.145 × 1 | 204 / 180 / 12 | 14.2 | — | load | — | `e978a3a4bf51` |
| `shipping-box` | WAREHOUSE | Caixa de Expedição / Volume HU | 0.605 × 0.557 × 0.457 | 36 / 36 / 12 | 6.3 | — | top | — | `d9cc73dc2781` |
| `forklift-counterbalance` | WAREHOUSE | Empilhadeira Contrabalançada | 1.52 × 2.955 × 3.47 | 588 / 276 / 276 | 47.0 | carriage_lift, wheel_fl | load | lift_pallet | `e0154ec108a5` |
| `amr-carrier` | WAREHOUSE | Robô Móvel Autônomo (AMR) | 1.122 × 0.37 × 1.41 | 288 / 120 / 120 | 25.0 | lift_deck | load | deck_lift | `4765ac45a3e4` |
| `agv-tugger` | WAREHOUSE | AGV Rebocador Industrial | 1.136 × 1.16 × 1.95 | 408 / 168 / 168 | 32.2 | — | tow | — | `7038f3d8181d` |
| `asrs-stacker-crane` | WAREHOUSE | Transelevador AS/RS Stacker Crane | 1.18 × 7.55 × 2.8 | 84 / 84 / 72 | 11.5 | elevator_platform, telescopic_fork | load | asrs_retrieve | `6940af220531` |
| `loading-dock` | WAREHOUSE | Doca com Porta Seccional e Niveladora | 4.2 × 4.575 × 2.76 | 120 / 96 / 96 | 13.4 | overhead_door, dock_leveler | dock_bay | door_open | `78facf59d5a8` |
| `utility-van` | ROAD | Furgão Utilitário de Entregas | 2.204 × 2.42 × 5.43 | 456 / 168 / 168 | 34.6 | rear_door_left | cargo_bay | — | `57c32a32a8ba` |
| `rigid-truck` | ROAD | Caminhão Rígido Baú | 2.578 × 3.805 × 7.96 | 468 / 180 / 180 | 36.2 | rear_rollup | cargo_bay | — | `c7c1cd9d84f4` |
| `tractor-unit` | ROAD | Cavalo Mecânico 6×4 | 2.676 × 3.79 × 6.2 | 768 / 264 / 216 | 55.4 | — | fifth_wheel | — | `5d229843aafe` |
| `semi-trailer` | ROAD | Semirreboque Carga Seca 13,6 m | 2.676 × 4.055 × 13.66 | 648 / 216 / 216 | 47.5 | rear_doors | kingpin, cargo_bay | — | `6c60c8b77e68` |
| `road-signal` | ROAD | Semáforo e Sinalização Viária | 2.1 × 5 × 0.65 | 164 / 116 / 48 | 16.1 | — | — | — | `1710272bd8dd` |
| `iso-container` | PORT | Contêiner ISO 20' / 40' | 6.098 × 2.591 × 2.498 | 420 / 84 / 84 | 26.6 | — | twistlock_top, twistlock_bottom | — | `e0ff4281430b` |
| `container-vessel` | PORT | Navio Porta-Contêineres | 42.89 × 16.3 × 12.19 | 140 / 140 / 96 | 13.7 | — | deck_bay_1, deck_bay_2, deck_bay_3 | — | `7ef9331a6e59` |
| `sts-quay-crane` | PORT | Guindaste Portuário STS | 10.6 × 22.725 × 28 | 276 / 276 / 264 | 22.6 | trolley_car, spreader_beam | grip | sts_cycle | `8304c78e7445` |
| `rtg-yard-crane` | PORT | Pórtico RTG de Pátio | 15.9 × 12.575 × 7.6 | 292 / 228 / 228 | 23.9 | rtg_trolley, rtg_spreader | grip | rtg_stack | `b03677f1f332` |
| `terminal-tractor` | PORT | Terminal Tractor Portuário | 2.516 × 3.005 × 4.9 | 408 / 168 / 168 | 32.2 | — | tow | — | `4859fe54f4b0` |
| `rail-locomotive` | RAIL | Locomotiva Diesel-Elétrica de Carga | 3.05 × 4.165 × 15.55 | 1272 / 408 / 408 | 89.7 | bogie_front, bogie_rear | coupler_front, coupler_rear | — | `c65ab98ed978` |
| `rail-flatcar` | RAIL | Vagão Plataforma Intermodal | 2.68 × 1.33 × 14.52 | 748 / 268 / 268 | 55.1 | bogie_front, bogie_rear | coupler_front, coupler_rear, load | — | `c36ab7778535` |
| `rail-track-switch` | RAIL | Trilho Ferroviário com AMV (Desvio) | 4.4 × 0.49 × 12 | 240 / 156 / 156 | 18.2 | switch_blade | track_in, track_main, track_diverge | — | `06356b12727c` |
| `rail-signal` | RAIL | Sinal Ferroviário de Bloco | 0.82 × 5.275 × 0.72 | 152 / 104 / 48 | 15.4 | — | — | — | `183a488c67fe` |
| `dc-rack-42u` | DATACENTER | Rack de Data Center 42U | 0.62 × 2.1 × 1.08 | 132 / 132 / 108 | 13.4 | front_door | u01 | rack_door_open | `9704cd95e761` |
| `dc-server-2u` | DATACENTER | Servidor Rackmount 2U | 0.482 × 0.088 × 0.761 | 120 / 120 / 24 | 11.8 | — | — | — | `15c0eefaa461` |
| `dc-network-switch` | DATACENTER | Switch Top-of-Rack 1U | 0.482 × 0.05 × 0.476 | 48 / 48 / 24 | 7.5 | — | — | — | `eb56dff12097` |
| `dc-ups-unit` | DATACENTER | Unidade UPS Modular | 0.85 × 1.96 × 0.97 | 84 / 84 / 36 | 9.4 | — | — | — | `c600698c6872` |
| `dc-crac-cooling` | DATACENTER | Unidade de Refrigeração CRAC | 1.65 × 2.925 × 0.975 | 116 / 76 / 76 | 12.5 | — | — | — | `1491cb5048cb` |
| `industrial-hall` | ENVIRONMENT | Galpão Industrial Modular | 24.8 × 10.38 × 16.6 | 168 / 168 / 156 | 14.3 | — | — | — | `9bfc234bcf3c` |
| `office-building` | ENVIRONMENT | Edifício Administrativo / Torre | 14.5 × 11.45 × 11.25 | 96 / 96 / 72 | 11.0 | — | — | — | `e2d50596d00d` |
| `modular-road` | ENVIRONMENT | Via Rodoviária e Calçada Modular | 12 × 6.3 × 20 | 156 / 156 / 108 | 14.4 | — | lane_in, lane_out | — | `8b7146175dd3` |
| `amr-charger` | WAREHOUSE | Estação de Recarga AMR | 1 × 0.94 × 1.12 | 48 / 48 / 48 | 7.5 | — | dock | — | `8a5f16725895` |
| `operator-avatar` | INDUSTRIAL | Operador Industrial Sintético | 0.66 × 1.77 × 0.304 | 252 / 156 / 36 | 22.3 | arm_left, arm_right | — | — | `7e4d0ef79088` |
