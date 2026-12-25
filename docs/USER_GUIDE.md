# Manual do Operador — Atlas Enterprise 1.0

Este guia cobre a operação local do **Atlas Enterprise — Supply Chain Operating System** (dados 100% fictícios).

## 1. Acesso e Perfis (RBAC)

Suba a pilha com `make up` e acesse `http://localhost:8180` (ou a porta definida em `.env`). A senha local padrão está em `DEMO_PASSWORD` no `.env` gerado por `scripts/bootstrap`.

| Conta | Papel | Principais responsabilidades |
|---|---|---|
| `admin.demo` | `ADMIN` | Administração, cadastros, aprovações com separação de funções, financeiro, Torre de Controle |
| `planejamento.demo` | `PLANNER` | MRP, Estúdio de Planejamento (`ALG-03`/`ALG-09`), Laboratório de Simulação (`S00`–`S09`), reabertura financeira |
| `compras.demo` | `BUYER` | Cotações, solicitação e recebimento de compras |
| `producao.demo` | `SUPERVISOR` | Programação da fábrica, apontamentos, inspeção e qualidade (`TWIN-02`) |
| `estoque.demo` | `WAREHOUSE` | Armazém, putaway, picking `ALG-06`, packing, docas (`TWIN-03`) |
| `transporte.demo` | `TRANSPORT` | Frota, consolidação, packing 3D `ALG-05` (`TWIN-04`), roteamento `ALG-04` (`TWIN-01`), despacho e socorro |
| `motorista.demo` / `motorista2.demo` | `DRIVER` | Portal móvel (390px): custódia, paradas, comprovantes e ocorrências |
| `porto.demo` | `PORT_OPERATOR` | Terminal portuário, agenda de portão, pátio 3D `ALG-07-YARD`, cais `ALG-07`, travessia e `TWIN-05` |
| `cliente.demo` | `CUSTOMER` | Portal restrito de acompanhamento de pedidos e comprovantes próprios |
| `auditor.demo` | `AUDITOR` | Consulta somente leitura e exportação autorizada de relatórios CSV/JSON |
| `admin.lab` | `ADMIN` (Tenant B) | Organização isolada para testes de segregação multi-tenant |

## 2. Fluxos Essenciais

### Fluxo Doméstico (E2E-A · `KIT-A`)
1. **Pedidos / Compras / Produção**: gerar pedido de 20 `KIT-A`, executar MRP (`30 COMP-A` e `15 COMP-B`), aprovar/receber insumos, produzir e inspecionar os 20 kits (`TWIN-02`).
2. **Armazém (`TWIN-03`)**: endereçar recebimentos, planejar e executar coleta (`ALG-06`), embalar volumes (`WMS-04`) e agendar doca (`WMS-05`).
3. **Transporte (`TWIN-01` / `TWIN-04`)**: consolidar carga, validar arranjo 3D (`ALG-05`), roteirizar (`ALG-04`), aprovar viagem, despachar e concluir entregas no portal do motorista (`390px`).

### Fluxo Exportação Multimodal (E2E-B · 8 kits `KIT-A`)
1. Agendar janela no portão (`PORT-01`) e roteirizar trecho `FAB-01 → PORT-01` (`campus-3`).
2. Registrar chegada física, fila, check-in e `GATE_OUT` para slot 3D no pátio (com validação de suporte inferior e `ALG-07-YARD`).
3. Executar içamento sequencial `AT_BERTH → ON_VESSEL`, registrar encargos (`HANDLING`/`STORAGE`/`WAITING`), emitir manifesto fictício, navegar `PORT-01 → PORT-02` e liberar no destino concluindo o pedido em `DELIVERED` (`TWIN-05`).

### Planejamento Integrado (`Planejamento`)
1. Como `planejamento.demo`, definir horizonte, congelamento (`freezeDays`), passes, seed e lanes bloqueadas (para incidente) e clicar em **Gerar proposta**.
2. Inspecionar comparação `Baseline vs Proposta`, aviso de decomposição e diagnóstico de gargalos.
3. Como `admin.demo` (separação de funções), clicar em **Aprovar plano** e **Aplicar plano aprovado**. Caso o estoque/pedido tenha mudado concorrentemente, o sistema retorna `409 STALE` e exige nova rodada.

### Laboratório de Simulação (`Simulação` · `TWIN-06`)
1. Confirmar o banner permanente **MODO SIMULAÇÃO** (zero escrita operacional).
2. Selecionar cenário (`S00`–`S09`), seed (`42`) e réplicas pareadas, executar e utilizar os controles **Reproduzir/Pausar**, **Step**, **Seek** (por checkpoint) e **Velocidade (0.5x–20x)**.
3. Comparar `Baseline` vs `Alternativa` e, quando desejado em cenário viável, converter proposta para `Planejamento` (sempre sujeita a aprovação humana).

### Reconciliação Financeira & Torre de Controle (`Financeiro` e `Torre`)
1. Em **Financeiro**, consultar tarifas versionadas, lançar custos `PLANNED` ou `ACTUAL`, executar rateio conservando centavos e fechar escopo (`ORDER`/`TRIP`/`PERIOD`). Para corrigir um escopo fechado, outro papel deve **Reabrir** e lançar `ADJUSTMENT`.
2. Em **Torre**, acompanhar OTIF, lead time médio/P95 + censurados, pedidos/estoques em risco, avaliar/reconhecer/resolver alertas deduplicados e gerar exportações CSV (sanitizadas) ou JSON com expiração.
