# Registro de Assets 3D — `ASSET_REGISTRY` (`ASSET-01`–`ASSET-08`)

Gerado automaticamente a partir de `assets/3d/manifest/catalog.json` (`atlas-3d-v2`, gerador `atlas-procedural-glb/2.0.0`).

- **Famílias verificadas:** 40 (mínimo obrigatório: 38)
- **Total de binários GLB (LOD0/LOD1/LOD2):** 120
- **Tamanho total do catálogo:** 5142.6 KiB (orçamento: ≤ 250 MiB)
- **Licença:** MIT (Atlas Enterprise Original Procedural Asset)
- **Unidade / Eixo / Pivô:** metros (`m`), `Y-up`, mão direita, pivô `[0, 0, 0]`

## Catálogo completo

| Família | Grupo | Nome | Dimensões (m) | Tris LOD0 / LOD1 / LOD2 | LOD0 KiB | Juntas | Sockets | Clips | SHA-256 (LOD0) |
|---|---|---|---|---|---:|---|---|---|---|
| `robot-6axis` | INDUSTRIAL | Robô Articulado 6 Eixos | 2.22 × 2.261 × 1.18 | 2800 / 384 / 240 | 190.4 | base_turret, shoulder_link, elbow_link, wrist_pitch | grip | pick_place_cycle | `d742242b003d` |
| `cnc-mill` | INDUSTRIAL | Centro de Usinagem CNC Enclausurado | 4.285 × 3.22 × 2.36 | 1420 / 420 / 260 | 103.3 | door_left, door_right, spindle_head | load | machining_cycle | `ece79170bf45` |
| `hydraulic-press` | INDUSTRIAL | Prensa Hidráulica Industrial | 3.14 × 3.63 × 2.24 | 1044 / 168 / 168 | 72.4 | ram_slide | load | press_stroke | `7597dc1cd2b3` |
| `conveyor-straight` | INDUSTRIAL | Esteira de Roletes Reta | 4 × 0.865 × 1.252 | 1384 / 348 / 216 | 94.2 | roller_drive | infeed, outfeed | — | `668a4af98b50` |
| `conveyor-curved` | INDUSTRIAL | Esteira Curva 90° | 2.022 × 0.835 × 2.022 | 708 / 320 / 218 | 43.1 | — | infeed, outfeed | — | `0d30e9c956b1` |
| `inspection-station` | INDUSTRIAL | Estação de Inspeção Óptica | 2.28 × 2.65 × 1.02 | 736 / 120 / 120 | 54.1 | scanner_head | inspect | — | `da8020a17a1a` |
| `assembly-workbench` | INDUSTRIAL | Bancada de Montagem Industrial | 2.12 × 2.08 × 0.96 | 448 / 192 / 108 | 32.9 | — | load | — | `41eb3a642899` |
| `control-panel` | INDUSTRIAL | Painel CLP e Sensor Industrial | 0.84 × 2.33 × 0.54 | 336 / 240 / 24 | 28.2 | — | — | — | `72801f153e70` |
| `pallet-rack` | WAREHOUSE | Rack Porta-Paletes 3 Níveis | 2.88 × 4.6 × 1.28 | 1008 / 480 / 144 | 62.2 | — | slot_1, slot_2, slot_3 | — | `0ba70a103a9a` |
| `euro-pallet` | WAREHOUSE | Palete Padrão EPAL/PBR | 1.2 × 0.15 × 1 | 216 / 180 / 12 | 16.2 | — | load | — | `0f264de767ac` |
| `shipping-box` | WAREHOUSE | Caixa de Expedição / Volume HU | 0.6 × 0.557 × 0.46 | 80 / 80 / 12 | 10.6 | — | top | — | `b86ca890fa91` |
| `forklift-counterbalance` | WAREHOUSE | Empilhadeira Contrabalançada | 1.536 × 3.01 × 3.545 | 3500 / 504 / 376 | 226.2 | carriage_lift, wheel_fl | load | lift_pallet | `16bee1f439c9` |
| `amr-carrier` | WAREHOUSE | Robô Móvel Autônomo (AMR) | 1.167 × 0.392 × 1.462 | 1704 / 232 / 168 | 114.7 | lift_deck | load | deck_lift | `cf5de88763b2` |
| `agv-tugger` | WAREHOUSE | AGV Rebocador Industrial | 1.178 × 1.16 × 1.99 | 2148 / 264 / 168 | 139.1 | — | tow | — | `4cbf8a1825e8` |
| `asrs-stacker-crane` | WAREHOUSE | Transelevador AS/RS Stacker Crane | 1.2 × 7.84 × 2.86 | 660 / 108 / 84 | 47.8 | elevator_platform, telescopic_fork | load | asrs_retrieve | `279c2be0af8e` |
| `loading-dock` | WAREHOUSE | Doca com Porta Seccional e Niveladora | 4.28 × 4.58 × 2.77 | 544 / 96 / 96 | 42.1 | overhead_door, dock_leveler | dock_bay | door_open | `ece02132347e` |
| `utility-van` | ROAD | Furgão Utilitário de Entregas | 2.438 × 2.42 × 5.42 | 2700 / 328 / 200 | 169.9 | rear_door_left | cargo_bay | — | `fadddf166fc4` |
| `rigid-truck` | ROAD | Caminhão Rígido Baú | 2.882 × 3.805 × 8.07 | 2876 / 352 / 224 | 181.7 | rear_rollup | cargo_bay | — | `128530d0d570` |
| `tractor-unit` | ROAD | Cavalo Mecânico 6×4 | 2.958 × 3.79 × 6.34 | 4252 / 528 / 272 | 264.9 | — | fifth_wheel | — | `e468860689f9` |
| `semi-trailer` | ROAD | Semirreboque Carga Seca 13,6 m | 2.706 × 4.055 × 14.08 | 3660 / 456 / 264 | 228.7 | rear_doors | kingpin, cargo_bay | — | `4a1836c52a33` |
| `road-signal` | ROAD | Semáforo e Sinalização Viária | 2.105 × 5 × 0.65 | 304 / 180 / 48 | 26.4 | — | — | — | `4156068c1d63` |
| `iso-container` | PORT | Contêiner ISO 20' / 40' | 6.133 × 2.626 × 2.511 | 1164 / 84 / 84 | 71.6 | — | twistlock_top, twistlock_bottom | — | `2fb57e543250` |
| `container-vessel` | PORT | Navio Porta-Contêineres | 44.44 × 17.13 × 12.88 | 1004 / 144 / 96 | 65.9 | — | deck_bay_1, deck_bay_2, deck_bay_3 | — | `a8bf7ff34eba` |
| `sts-quay-crane` | PORT | Guindaste Portuário STS | 9.85 × 23.28 × 28.025 | 1964 / 480 / 300 | 128.7 | trolley_car, spreader_beam | grip | sts_cycle | `aa0a675b013d` |
| `rtg-yard-crane` | PORT | Pórtico RTG de Pátio | 16.045 × 12.59 × 8.2 | 4644 / 384 / 288 | 288.3 | rtg_trolley, rtg_spreader | grip | rtg_stack | `e9091af9cf71` |
| `terminal-tractor` | PORT | Terminal Tractor Portuário | 2.546 × 3.2 × 4.94 | 2436 / 276 / 180 | 155.9 | — | tow | — | `94b448bb8919` |
| `rail-locomotive` | RAIL | Locomotiva Diesel-Elétrica de Carga | 3.1 × 4.42 × 15.64 | 4312 / 780 / 780 | 280.5 | bogie_front, bogie_rear | coupler_front, coupler_rear | — | `59d39cd024d1` |
| `rail-flatcar` | RAIL | Vagão Plataforma Intermodal | 2.72 × 1.645 × 14.54 | 1404 / 428 / 428 | 95.5 | bogie_front, bogie_rear | coupler_front, coupler_rear, load | — | `607d1108936b` |
| `rail-track-switch` | RAIL | Trilho Ferroviário com AMV (Desvio) | 4.6 × 0.53 × 12 | 320 / 156 / 156 | 23.9 | switch_blade | track_in, track_main, track_diverge | — | `c1650fb745fc` |
| `rail-signal` | RAIL | Sinal Ferroviário de Bloco | 0.84 × 5.29 × 0.74 | 280 / 168 / 48 | 24.6 | — | — | — | `b36f4d2534cd` |
| `dc-rack-42u` | DATACENTER | Rack de Data Center 42U | 0.62 × 2.125 × 1.102 | 904 / 192 / 108 | 62.5 | front_door | u01 | rack_door_open | `8422e4bb160c` |
| `dc-server-2u` | DATACENTER | Servidor Rackmount 2U | 0.482 × 0.088 × 0.783 | 228 / 144 / 24 | 19.3 | — | — | — | `d7fdd8be8926` |
| `dc-network-switch` | DATACENTER | Switch Top-of-Rack 1U | 0.482 × 0.05 × 0.477 | 120 / 120 / 24 | 12.6 | — | — | — | `f5ec1aed3e34` |
| `dc-ups-unit` | DATACENTER | Unidade UPS Modular | 0.86 × 1.96 × 0.984 | 348 / 96 / 36 | 26.2 | — | — | — | `bb59c9e5c67d` |
| `dc-crac-cooling` | DATACENTER | Unidade de Refrigeração CRAC | 1.66 × 2.95 × 0.995 | 456 / 84 / 84 | 34.8 | — | — | — | `15076cfeaa36` |
| `industrial-hall` | ENVIRONMENT | Galpão Industrial Modular | 24.8 × 10.41 × 16.6 | 348 / 180 / 168 | 27.7 | — | — | — | `5a2a6ff8ada0` |
| `office-building` | ENVIRONMENT | Edifício Administrativo / Torre | 14.5 × 11.45 × 11.3 | 340 / 96 / 72 | 26.1 | — | — | — | `ce4654de2170` |
| `modular-road` | ENVIRONMENT | Via Rodoviária e Calçada Modular | 12 × 6.3 × 20 | 276 / 156 / 108 | 22.4 | — | lane_in, lane_out | — | `eb5ed8c927e7` |
| `amr-charger` | WAREHOUSE | Estação de Recarga AMR | 1 × 0.94 × 1.12 | 144 / 144 / 24 | 14.4 | — | dock | — | `d47fcfd61d55` |
| `operator-avatar` | INDUSTRIAL | Operador Industrial Sintético | 0.66 × 1.805 × 0.276 | 500 / 272 / 36 | 36.3 | arm_left, arm_right | — | — | `293ed56254ca` |
