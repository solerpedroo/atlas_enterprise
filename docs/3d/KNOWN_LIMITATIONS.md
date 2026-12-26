# Limitações Conhecidas — Atlas Digital Twin Engine (`3D-00`–`3D-18`)

## Bloqueios para o aceite em 26/12/2026

- P0 reproduzido em 86c7cf2d. A projeção v2 e os layouts permitiam acesso fora da unidade concedida. Os endpoints cobertos foram corrigidos e validados em laboratório. Revisar os demais controladores e a revogação durante sessão ativa. Pilhas antigas ainda precisam de atualização.
- P1. O fluxo KIT-A entre ambientes e a ligação das métricas do teatro a execuções persistidas ainda exigem comprovação. A fábrica usa indicadores sintéticos. Os testes de comparação se limitam às entradas descritas na [ADR 092](../adr/092-theater-measurement.md).
- P1. O catálogo atual usa v2. Recuperação de layouts com modelos históricos, importação segura e integridade de vínculos por versão continuam abertas. Revalidar a idempotência de cada comando, inclusive repetição após resposta perdida.
- Medições históricas de GPU, memória e cronômetro não aprovam a revisão atual. Ver [matriz](TRACEABILITY.md).

## Limites gerais

1. **Fronteira científica e industrial (Seção 0.3):** o Atlas Digital Twin Engine é uma plataforma experimental de engenharia de software e simulação operacional. Não realiza controle real de CLP/robôs/trens/guindastes, certificação mecânica/elétrica/naval/ferroviária, homologação de amarração de carga, CFD térmico, FEA estrutural ou condução autônoma real.
2. **Dados sintéticos e de laboratório:** mapas regionais (Campinas–Terminal), inventário de racks físicos do Data Center (salvo métricas observadas via adapter read-only), cargas e tempos ferroviários são sintéticos e rotulados como tal.
3. **Ausência de Blender no host de build:** Blender não está instalado no ambiente local. Conforme `ASSET-06` e [ADR 083](../adr/083-3d-engine-architecture.md), os binários `.glb` das ≥38 famílias são gerados por scripts procedurais determinísticos em Node.js (`scripts/3d/build_assets.mjs`), garantindo reprodutibilidade sem dependência externa.
4. **GPU em testes headless:** o Playwright padrão usa software renderer (`SwiftShader`), o que não representa FPS real de GPU. A medição acelerada por hardware neste host utiliza Intel Mesa EGL (`ANGLE / Intel RPL-P`) com flags explícitas, registrada separadamente das execuções SwiftShader de CI.
5. **Determinismo numérico:** logs lógicos normalizados (L0/L1) são determinísticos por seed/versão; poses de simulação física WASM (L2) entre arquiteturas distintas são comparadas por tolerâncias documentadas em `PHYSICS_MODEL.md`, não igualdade bit-a-bit IEEE-754.
