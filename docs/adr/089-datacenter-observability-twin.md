# ADR 089 — Data Center Digital Twin e Adaptador Somente Leitura de Métricas (Onda 3D-12)

- **Data:** 2026-12-26
- **Status:** Aceito
- **Requisitos cobertos:** `DC-01`–`DC-05`, `SEC3D-03`, `E3D-14`, `DT-S09`

## Contexto

O contrato `DC-01`–`05` exige modelagem lógica de racks 42U com validação de colisão de unidades U, equipamentos (servidores, switches, UPS, CRAC), vínculos a serviços do próprio Atlas, adaptador **somente leitura** com allowlist de métricas reais observadas (Micrometer/Actuator/Engine/DB/Broker) sem expor Docker socket, shell ou credenciais ao navegador, distinção clara entre `OBSERVED`, `ESTIMATED`, `SIMULATED` e `STATIC`, tratamento honesto de `N/A` quando uma métrica está indisponível e isolamento multi-tenant rigoroso.

## Decisão

1. **Módulo Spring Modulith `com.atlas.datacenter` + migração `V69__datacenter_twin.sql`**:
   - Tabelas tenant-scoped: `dc_rack` (42U, corredor frio/quente conceitual), `dc_equipment` (`u_start`, `u_height`, profundidade, potência nominal W, `service_key`, trigger/validação anti-colisão de intervalo `[u_start, u_start + u_height - 1]` no mesmo rack!), `dc_link` (grafo de dependências entre equipamentos).
   - Seed automático de 1 rack 42U de referência com 8 equipamentos lógicos mapeando `atlas-core`, `atlas-engine`, `atlas-db`, `atlas-broker`, `atlas-auth`, `atlas-web`, `tor-switch-01` e `ups-main-01` (explicitamente rotulados como inventário lógico sintético).
2. **Adaptador somente leitura com allowlist (`DcMetricsAdapter.java`)**:
   - Consulta exclusivamente `MeterRegistry` (Micrometer JVM CPU, heap, HTTP latency, Hikari pool active/max) + consulta SQL agregada leve de saúde do banco + sonda HTTP interna allowlisted do `engine /health`, retornando cada leitura com `provenance: "OBSERVED"`, `unit`, `timestamp`, `freshness` (`LIVE`/`STALE`/`NA`) e `definition`.
   - Zero comandos de controle/reboot/shell, zero montagem de Docker socket, zero vazamento de IP/hostname/credenciais.
   - Cenários térmicos/energia (`DT-S09`) rodam em camada separada estritamente marcada `provenance: "SIMULATED"` sem contaminar métricas `OBSERVED`.
