# ATLAS ENTERPRISE
## Supply Chain Operating System
### Master Implementation Plan • Product Specification • Autonomous Engineering Challenge

**Versão:** 1.0 | **Data:** 15/12/2026  
**Idealização:** Pedro Henrique Contardi Soler  
**Destinatário:** agente de engenharia de software (experimento GPT Astra 6.3)  
**Natureza:** greenfield, plataforma web empresarial, laboratório operacional e gêmeo digital.  
**Status:** especificação normativa para implementação; nenhuma funcionalidade é considerada entregue por este documento.

> **Missão:** construir, testar, documentar e entregar uma plataforma funcional de ponta a ponta que coordene uma cadeia de suprimentos inteira: fornecedores, produção, estoque, armazéns, transportadoras, terminais portuários e clientes. A plataforma deve combinar gestão operacional, otimização matemática, simulação de eventos discretos e visualização 3D de estados reais do próprio sistema. O produto não depende de LLMs nem de serviços pagos de IA.

---

## 0. Instrução executiva ao agente

Este documento é o contrato de desenvolvimento, não um pedido para produzir outro planejamento, uma landing page, um protótipo navegável sem backend ou uma coleção de telas bonitas. Implemente o produto completo dentro do escopo delimitado abaixo. Trabalhe em ondas, tomando decisões de engenharia fundamentadas, executando comandos, criando arquivos, subindo serviços, verificando resultados e corrigindo defeitos. A qualidade é mais importante do que quantidade de código.

- Comece inspecionando o repositório, ambiente, ferramentas, recursos de máquina e permissões. Não sobrescreva trabalho preexistente sem necessidade. Registre o estado inicial e a identificação do modelo/agente conforme disponibilizada pelo ambiente; não invente nome, custo ou capacidade.
- Use as tecnologias de referência deste plano. Alterações só são válidas com ADR (Architecture Decision Record) explicando motivo, impactos, alternativa rejeitada e evidência de compatibilidade. Não acrescente microserviços, filas ou frameworks por modismo.
- Execute as ondas em ordem de dependência. Não pare depois de criar a estrutura de diretórios ou mostrar uma demo visual. Em cada onda: leia o contrato → implemente → rode testes → execute fluxo real → revise → corrija → atualize evidências → marque gate. Continue enquanto houver capacidade e acesso reais.
- Não solicite decisões humanas para detalhes reversíveis. Escolha defaults razoáveis e registre-os. Peça intervenção apenas para credenciais indispensáveis, ações destrutivas, custos externos, acesso negado ou decisões irreversíveis. Não faça deploy público, compras, alterações em infraestrutura de terceiros ou uso de dados reais sem autorização.
- Não alegue que ficou executando fora da sessão, que um teste passou sem rodá-lo ou que implementou algo apenas por existir um arquivo. Limites de contexto, ferramentas e duração devem produzir checkpoint retomável, não conclusão fictícia. Se não puder prosseguir, deixe instruções exatas de retomada.
- Entregue um produto executável localmente do zero, sem chaves de API externas obrigatórias. Não exija GPU para o backend. Não use conteúdo empresarial privado, dados reais de clientes ou credenciais reais no seed.
- Proibido: botões inertes, dados aleatórios em dashboards operacionais, sucesso simulado, CRUD sem regras de domínio, rota em linha reta vendida como rodoviária, função central em TODO, teste ignorado para liberar gate, esconder falhas, usar `latest` em imagens finais, bibliotecas piratas, desligar autenticação para facilitar a demonstração, tratar simulação como operação real.
- O núcleo deve ser implementado de forma real. Bibliotecas consolidadas de solver, mapas, autenticação e renderização são permitidas; não reinventar criptografia, banco de dados, protocolos ou física. O desafio é integrar corretamente os domínios e demonstrar resultados mensuráveis.

### 0.1 Protocolo de continuidade (obrigatório)

Mantenha `AGENTS.md`, `docs/STATUS.md`, `docs/DECISIONS.md`, `docs/TRACEABILITY.md`, `docs/KNOWN_LIMITATIONS.md`, `docs/EXPERIMENT_LOG.md` e `docs/evidence/wave-XX/`. O status deve indicar SHA (se Git disponível), onda corrente, últimos comandos e códigos de saída, critérios cumpridos/falhos/não executados, blockers, dívida e próximo passo concreto. Atualize após cada incremento relevante. Se o ambiente permitir, use commits pequenos e verificáveis; não force-push, não reescreva histórico. Se não tiver Git, registre snapshots/diffs disponíveis. Limite tentativas repetitivas: após três falhas semelhantes, diagnostique a causa, revise a abordagem ou registre bloqueio; nunca declare falso sucesso. Retome pelo status e confirme estado do ambiente com smoke test. Não crie agentes infinitos nem processos que gastem recursos sem limite.

### 0.2 Classificação de escopo

**MUST:** entrega obrigatória para a versão 1.0 experimental completa. **SHOULD:** refinamento desejável, só após todos os MUST. **OUT:** fora da versão 1.0; não deve ser prometido como pronto. Ondas não são fases de lançamento comercial; todas as ondas 0–10 integram o contrato. A sequência é incremental e pode ter subentregas. O agente deve manter requisitos numerados e rastreabilidade até testes.

---

# 1. Visão de produto

## 1.1 Conceito

Atlas Enterprise é um sistema operacional de supply chain voltado à coordenação de operações interdependentes. Em vez de um ERP genérico, uma ferramenta de rastreio isolada ou um dashboard estático, o Atlas transforma pedidos em decisões operacionais verificáveis: calcular necessidades de compra, planejar produção, reservar estoque, separar mercadorias, consolidar cargas, escolher veículos, programar janelas, movimentar contêineres, entregar pedidos e reconciliar custos. Cada etapa produz evidências e eventos rastreáveis. Seu gêmeo digital permite visualizar o estado operacional e testar alternativas em um ambiente isolado.

**Proposta de valor:** sair de otimizações locais (cada setor decide sozinho) para planejamento coordenado da rede, preservando autonomia dos operadores e validação das restrições. A melhoria não é garantida; deve ser medida contra uma referência com os mesmos dados e regras.

## 1.2 Dores e hipóteses a validar

| Dor | Consequência | Capacidade do Atlas | Indicador de resultado |
|---|---|---|---|
| Dados fragmentados entre compras, produção e logística | Decisões divergentes e retrabalho | Modelo integrado, IDs e trilha de eventos | % pedidos rastreáveis ponta a ponta |
| Estoque desatualizado e reservas concorrentes | Ruptura, venda acima da disponibilidade | Ledger, reservas atômicas, lotes e inventário | divergência e estoque negativo |
| Planejamento manual da produção | Atrasos, máquinas ociosas, trocas excessivas | MRP + programação com capacidade | makespan, aderência e utilização |
| Rotas e cargas planejadas isoladamente | Km vazio, viagens desnecessárias | Roteamento capacitado e packing 3D | custo/entrega, km e ocupação |
| Filas em docas e terminais | Demurrage, atrasos, baixa produtividade | Agendamento e simulação de recursos | espera média, p95 e dwell time |
| Falhas sem plano alternativo | Efeito cascata | Cenários what-if e replanejamento aprovado | impacto no OTIF e custo incremental |
| Falta de visibilidade de custos | Margem ilusória | Custeio por etapa e reconciliação | custo total por pedido |
| Dificuldade de testar mudanças | Risco de interromper operação | Gêmeo digital isolado, replay, comparação | tempo para avaliar cenários |
| Dados visuais não confiáveis | Decisão baseada em animação | 3D vinculado a snapshot/evento e fallback 2D | igualdade de estado 2D/3D/backend |

As dores são hipóteses de produto, não resultado de pesquisa de mercado validada. Não atribuir ganhos econômicos reais à plataforma com base apenas em dados sintéticos.

## 1.3 Público, atores e responsabilidades

- Administrador da organização: usuários, papéis, unidades, políticas e auditoria.
- Planejador de supply chain: demanda, MRP, comparação de planos, aprovações.
- Comprador: fornecedores, pedidos de compra, prazos, recebimentos.
- Supervisor de fábrica: ordens, máquinas, capacidade, apontamentos e qualidade.
- Operador de armazém: recebimento, endereçamento, separação, expedição e inventário.
- Gestor de transporte: frota, motoristas, rotas, cargas, incidentes e despacho.
- Operador portuário: agendamento, pátio, berços, equipamentos e contêineres.
- Motorista: apenas suas viagens e paradas; registrar status, ocorrência e comprovante fictício.
- Comercial/cliente: criar ou consultar pedidos conforme escopo; cliente só enxerga os próprios.
- Analista financeiro: custos, reconciliação, exportações e indicadores.
- Auditor: leitura autorizada, histórico e trilhas, sem aprovar ou executar operações.

## 1.4 Fluxos centrais e fronteira

**Fluxo doméstico (E2E-A):** pedido de cliente → ATP/reserva → necessidade de insumo → compra → recebimento de lote → ordem de produção → consumo e produção → inspeção → estoque acabado → picking → packing → planejamento de frota/rota → despacho → ocorrências/entrega → comprovante → fechamento de custo.

**Fluxo de exportação simulado (E2E-B):** pedido → reserva/produção → consolidação em contêiner → transporte ao terminal → check-in → pátio → berço/guindaste → carregamento em navio → trânsito marítimo abstrato → terminal destino simplificado → transferência terrestre → entrega → fechamento.

**Fluxo de exceção (E2E-C):** atraso de fornecedor ou indisponibilidade de máquina/veículo → exceção rastreável → cenário what-if → alternativas com restrições → aprovação e revalidação → aplicação explícita → operação continua sem duplicar movimentações.

**OUT:** emissão fiscal brasileira real, integração efetiva com SEFAZ/aduanas/portos, ERP contábil completo, folha, cobrança real, pagamentos, roteamento marítimo navegacional, controle de PLC/SCADA, telemetria de veículos reais, compliance regulatório certificado, física industrial, navegação autônoma, predição via LLM, marketplace e aplicativos nativos. O módulo portuário é operacional simplificado, não um TOS certificado; financeiro é custeio gerencial. Não implementar equivalência a SAP/Oracle/Blue Yonder como promessa.

---

# 2. Arquitetura de referência e stack

## 2.1 Princípios

- Monólito modular no core transacional, com fronteiras DDD e serviços externos apenas para workloads computacionais. Adequado para desenvolvimento local e evolução futura. Separar módulos por domínio, não por tipo técnico global.
- Core Java é autoridade de estados de operação. Python calcula planos/simulações, mas não altera estoque, pedidos ou viagens diretamente. A UI nunca é autoridade de invariantes. Toda modificação passa pelo caso de uso e pela autorização.
- PostgreSQL é fonte de verdade persistente. Redis é cache/rate limiting descartável, nunca fonte de saldo. Eventos persistidos junto à transação de negócio; publicação assíncrona com retry, deduplicação e observabilidade. Não prometer exactly-once de rede.
- Operação real (dados do laboratório) e simulação são contextos distintos. Cenário trabalha sobre snapshot versionado e isolado. Aplicação de proposta exige autorização, conferência de versão e nova validação transacional.
- Contratos versionados, tolerância a falhas, estado explícito, segurança por padrão, unidades consistentes, timestamps auditáveis, componentes intercambiáveis.

```mermaid
flowchart LR
    U[Operadores / clientes] --> W[React / TypeScript]
    W -->|HTTPS REST + SSE| C[Java Spring Boot / Core modular]
    W --> D[MapLibre + Three.js / Digital Twin]
    W -->|OIDC| I[Keycloak]
    C -->|OIDC / JWT| I
    C --> P[(PostgreSQL + PostGIS)]
    C --> R[(Redis cache)]
    C --> O[Outbox publisher / inbox consumers]
    O <--> B[Broker RabbitMQ]
    B <--> E[Python solver / simulation workers]
    E --> Q[(Engine schema / result store)]
    E --> G[Routing provider adapter]
    C --> S[Object storage]
    C --> T[OpenTelemetry / metrics / logs]
    E --> T
```

## 2.2 Stack escolhida (não usar versões `latest`)

| Camada | Tecnologia de referência | Motivo / regra |
|---|---|---|
| Frontend | React + TypeScript strict + Vite | SPA responsiva e tipada; build estático |
| UI | Tailwind CSS + componentes acessíveis (Radix/shadcn ou equivalentes) | Design system próprio e consistente |
| Estado | TanStack Query + Zustand para estado visual local | Cache remoto separado de estado do editor |
| Formulários | React Hook Form + Zod | Validação e erros de campo; servidor revalida |
| Gráficos | ECharts ou Recharts (escolher um) | KPIs calculados; tabelas alternativas |
| Mapas | MapLibre GL JS, GeoJSON, fonte de tiles licenciada/local | Geografia, rotas e camadas |
| 3D | Three.js + React Three Fiber + Drei | Cenas industriais, packing e porto; GLTF/GLB quando necessário |
| Core | Java 21 LTS (ou LTS compatível comprovado), Spring Boot, Spring Modulith, Maven Wrapper | Domínio empresarial, segurança e teste modular |
| Persistência | PostgreSQL + PostGIS, Flyway, Spring Data JPA/JDBC conforme caso | Transações, geodados, migrações e consultas |
| Auth | Keycloak OIDC, Spring Security Resource Server | Login, RBAC, tokens e isolamento |
| Jobs/eventos | RabbitMQ + outbox/inbox transacional | Execução assíncrona e recuperação de jobs |
| Cache | Redis (opcional em perfil lite) | Cache de matrizes e leituras derivadas |
| Motor | Python 3.12 ou versão suportada pelos binários escolhidos, FastAPI para health/admin interno, Pydantic, NumPy | Processamento matemático isolado |
| Solvers | OR-Tools Routing/CP-SAT, heurísticas próprias validadas | VRP, scheduling e alocação |
| Simulação | SimPy + RNG por cenário | Eventos discretos e recursos concorrentes |
| Rotas | Adaptador OSRM ou grafo rodoviário local com Dijkstra/A*; fixture geográfica reproduzível | Distâncias rodoviárias; offline sem chave |
| Storage | Volume de arquivos em perfil lite ou MinIO/S3 compatível via interface | Exportações e comprovantes fictícios, checksum |
| Observabilidade | Micrometer, OpenTelemetry, Prometheus, Grafana (perfil obs), logs JSON | Métricas e rastreabilidade |
| Testes | JUnit 5, Testcontainers, jqwik, pytest, Hypothesis, Vitest, Testing Library, Playwright, k6 | Unidade, propriedades, contratos, E2E, carga |
| Infra | Docker Compose, GitHub Actions (se disponível), Makefile ou scripts equivalentes | Build e reprodução local; CI executável |

Escolha versões estáveis e compatíveis na onda 0 usando documentação oficial e builds reais. Trave dependências e imagens; documente licença e versões efetivas. Use package manager com lockfile, Maven Wrapper e lock Python. Não exija Kubernetes, serviço gerenciado, IA ou API paga. O agente pode optar por PostgreSQL outbox polling em vez de tecnologia adicional; se RabbitMQ estiver ausente temporariamente, o fallback não pode perder eventos e deve ser explicitamente documentado, validado e compatível com o perfil final.

## 2.3 Perfis de execução e recursos

- `lite` (padrão): UI, core, PostgreSQL/PostGIS, Keycloak, RabbitMQ, engine, volume local; Redis/MinIO/observabilidade completos opcionais quando não essenciais. Seed offline e roteador de grafo local; objetivo de funcionar em notebook 16 GB, CPU 4+ cores, SSD, GPU opcional. Meta de orçamento da stack em repouso e demo normal ≤ 9 GiB RAM (contêineres, não incluindo navegador/SO), medir de verdade.
- `full`: adiciona Redis, storage compatível S3 e adaptador OSRM regional quando dados licenciados estiverem disponíveis. Não baixar mapa mundial. Documentar origem, licença, tamanho, checksum e como importar recorte regional. Se não houver dados reais de vias, rotular fixture sintética sempre.
- `obs`: Grafana/Prometheus e tracing collector; opcional para visualização, mas logs, health e métricas mínimas devem existir no lite.
- `test`: bases efêmeras, porta isolada, determinismo, sem chamadas externas. Limites de CPU/memória/tempo para jobs, payloads e concorrência. Um worker CPU-intensive por padrão, configurável. Não subir todos os perfis juntos por padrão.

## 2.4 Estrutura proposta do monorepo

```text
atlas-enterprise/
  AGENTS.md
  README.md
  Makefile
  compose.yaml
  .env.example
  apps/web/src/{app,features,components,lib,scene,map}/
  services/core/src/main/java/com/atlas/{identity,network,procurement,
    inventory,manufacturing,warehouse,orders,transport,terminal,planning,
    finance,simulation,reporting,audit,integration}/
  services/core/src/main/resources/db/migration/
  services/engine/atlas_engine/{routing,scheduling,mrp,packing,network,simulation,jobs}/
  packages/contracts/{openapi,events,fixtures}/
  assets/{models,materials,licenses}/
  data/{seed,scenarios,road-graph}/
  infra/{keycloak,observability,routing}/
  scripts/
  tests/{e2e,load,security,fixtures}/
  docs/{adr,architecture,api,runbooks,evidence}/
```

Cada módulo Java contém domínio, casos de uso, adaptadores e API pública interna. Testar dependências entre módulos (Spring Modulith/ArchUnit). Nenhuma importação direta de repositório interno alheio. Transações interdomínio via casos de uso coordenadores ou eventos, conforme necessidade de consistência. Não criar abstrações genéricas que escondam regras de negócio.

## 2.5 Persistência e contratos

Entidades (mínimo, ampliar com justificativa):

| Contexto | Entidades / agregados |
|---|---|
| Identity | Organization, Membership, Role, SiteGrant |
| Network | Site, Supplier, Customer, Lane, Product, UnitOfMeasure, Calendar |
| Procurement | PurchaseOrder, PurchaseLine, Receipt, SupplierTerms |
| Inventory | InventoryLot, Location, StockMovement, Reservation, CountSession |
| Manufacturing | BOM, BOMVersion, WorkCenter, Machine, WorkOrder, Operation, MaintenanceWindow, QualityInspection |
| Warehouse | Zone, Bin, Dock, PickTask, PackUnit, Shipment, LoadingTask |
| Orders | SalesOrder, OrderLine, Fulfillment, ReturnRequest |
| Transport | Vehicle, Driver, Shift, Trip, RouteStop, Load, TelemetryPoint, DeliveryProof, Incident |
| Terminal | Container, ContainerSlot, YardBlock, VesselCall, Berth, Crane, TerminalMove, GateAppointment |
| Planning | PlanningRun, PlanVersion, ConstraintViolation, Approval, PlanInputSnapshot |
| Simulation | Scenario, Snapshot, SimulationRun, SimulationEvent, KPIResult, Checkpoint |
| Finance | CostEntry, CostAllocation, CostClose, Tariff |
| Integration | OutboxEvent, InboxReceipt, Job, AuditEntry |

Use UUID, chaves compostas por tenant quando necessárias, FK que impeça referências cruzadas, índices por organização/site/data/status, constraints/checks, controle otimista de versão, timestamps UTC e `America/Sao_Paulo` para apresentação quando escolhido. Datas de calendário e janelas usam timezone IANA. Geodados WGS84 (lon,lat); converter para CRS local para distâncias métricas e cálculos espaciais quando apropriado. Estoque em unidade base por SKU; conversões explícitas; peso kg, volume m³, distância m, duração s; packing em mm e massa em g inteiros. Valores monetários em centavos ou decimal de precisão explícita, nunca float; moeda ISO 4217, BRL no seed, sem câmbio real. JSON pode guardar parâmetros versionados e snapshots, não substituir relações essenciais. Migrações versionadas, testadas em banco vazio e atualização de versão anterior.

### 2.6 APIs e eventos mínimos

REST `/api/v1` com OpenAPI gerado e validado, paginação/cursor, filtro/ordem permitidos, autenticação, Problem Details (RFC 9457), correlation ID, limites de tamanho. Comandos sensíveis usam `Idempotency-Key` e controle de versão (`If-Match` ou equivalente). Chave escopada por tenant+operação; payload incompatível com chave reutilizada retorna conflito. Erros 400/422 conforme contrato, 401/403, 404 para recurso inacessível quando apropriado, 409 para conflito, 429 para limite, 503 quando indisponível. Não expor stacktrace. Atualizações de estado por comandos semânticos, não `PATCH status` arbitrário.

| Operação | Contrato de referência |
|---|---|
| Catálogo, rede e usuários | `GET/POST /products`, `/sites`, `/suppliers`, `/customers`, `/memberships` |
| Pedidos | `POST /orders`, `/orders/{id}/confirm`, `/cancel`, `GET /orders/{id}/timeline` |
| Compra | `POST /purchase-orders`, `/{id}/approve`, `/{id}/receive` |
| Estoque | `GET /inventory/balances`, `/movements`; `POST /reservations`, `/inventory/transfers`, `/inventory/counts/{id}/reconcile` |
| Produção | `POST /work-orders`, `/{id}/release`, `/{id}/start`, `/{id}/complete`, `/{id}/inspect` |
| Armazém | `POST /shipments`, `/pick-tasks/{id}/confirm`, `/shipments/{id}/pack`, `/{id}/load` |
| Transporte | `POST /trips`, `/{id}/dispatch`, `/{id}/stops/{stopId}/arrive`, `/{id}/deliver`, `/{id}/incidents` |
| Terminal | `POST /terminal/appointments`, `/containers/{id}/gate-in`, `/{id}/moves`, `/vessel-calls/{id}/load` |
| Planejamento | `POST /planning/runs`, `GET /planning/runs/{id}`, `POST /plans/{id}/approve`, `/{id}/apply` |
| Simulação | `POST /scenarios`, `POST /scenarios/{id}/runs`, `GET /simulation-runs/{id}/events`, `/{id}/compare`, `POST /simulation-runs/{id}/cancel` |
| Digital twin | `GET /twin/sites/{id}/snapshot`, `/twin/sites/{id}/stream` |
| Financeiro | `GET /costs`, `/orders/{id}/cost-breakdown`, `POST /cost-closes`, `GET /reports` |

Os paths são referência; consolidar no OpenAPI e manter cobertura equivalente. Jobs retornam HTTP 202 + ID/status e são `QUEUED/RUNNING/SUCCEEDED/FAILED/CANCEL_REQUESTED/CANCELLED/TIMED_OUT`; estados terminais imutáveis. Retorno contém hash do input, versão de algoritmo, duração, motivo de falha, limites e resumo. SSE autenticado com cookie seguro via BFF ou fetch streaming com Authorization (não pôr token em URL), reconnect com Last-Event-ID/cursor e snapshot quando cursor expirar. Eventos em tela não substituem consulta persistida.

Envelope de evento: `eventId`, `type`, `schemaVersion`, `tenantId`, `aggregateId`, `aggregateVersion`, `occurredAt`, `correlationId`, `causationId`, `payload`. Tipos mínimos: `OrderConfirmed`, `PurchaseApproved`, `GoodsReceived`, `StockReserved`, `StockReleased`, `StockMoved`, `WorkOrderReleased`, `ProductionCompleted`, `QualityRejected`, `ShipmentPacked`, `TripDispatched`, `DeliveryCompleted`, `ContainerMoved`, `VesselLoaded`, `IncidentReported`, `PlanComputed`, `PlanApplied`, `CostClosed`. Jobs têm contratos específicos (`RoutingRequested`, `SchedulingRequested`, `SimulationRequested`, `JobCompleted`, `JobFailed`). Broker entrega pelo menos uma vez; consumidores deduplicam com inbox persistente. Ack somente após persistir; retry com backoff e dead-letter após limite; reprocessamento autorizado e auditado; ordem por agregado garantida por versionamento/reconciliação, não presumir ordem global. Outbox e mudança de domínio no mesmo commit.

---

# 3. Requisitos funcionais por domínio

Cada ID é MUST salvo indicação. Cada módulo deve ter interface utilizável, API, regras, autorização, persistência, estados de vazio/erro/loading, auditoria, testes positivos e negativos. A granularidade permite decompor em subtarefas, mas não remover comportamento.

## 3.1 IAM, rede e dados mestres

- IAM-01 — login/logout OIDC, expiração e refresh conforme fluxo seguro; nenhum token sensível em logs/localStorage. Seed de contas fictícias por papel, credenciais apenas dev, troca/rotação documentada.
- IAM-02 — isolamento multiempresa em toda leitura, gravação, busca, exportação, arquivo, cache, SSE e job. `tenantId` vem da identidade/membership validada, nunca exclusivamente de parâmetro enviado pelo cliente. Usuários com múltiplas empresas escolhem contexto autorizado. Testes com tenant A/B e IDs conhecidos. Negar acesso sem vínculo e por padrão.
- IAM-03 — RBAC e escopo por site; matriz ação/recurso/role documentada. Aprovação de plano e reconciliação de estoque separadas de operações comuns; auditor sem mutação. Usuário só pode delegar permissões dentro da própria autoridade.
- IAM-04 — trilha de auditoria append-only com ator, ação, antes/depois redigidos, motivo, recurso, tenant, timestamp e correlation ID; app não permite editar/remover. Não alegar imutabilidade contra administrador do banco.
- NET-01 — cadastro de fornecedores, clientes, fábricas, CDs, terminais, destinos e rotas/ligações, com calendário, capacidade, coordenadas e status. Site inativo não recebe novos planos, preserva histórico.
- NET-02 — catálogo SKU com peso, dimensões, embalagem, UOM, lead time, estoque de segurança, lote/validade quando aplicável, custo padrão, restrições de empilhamento e temperatura. Validações dimensionais/positividade e versão.
- NET-03 — importação CSV com template, dry-run, relatório por linha, validação de tamanho e duplicatas, política atômica por lote ou rejeições explícitas. Exportações seguras contra fórmula CSV. Seed idempotente com `--seed` e reset explicitamente dev-only.

## 3.2 Pedidos, demanda e compras

- ORD-01 — pedido com cliente, linhas, quantidade, destino, data prometida, prioridade, modalidade doméstica/exportação e condições. Transições: DRAFT → CONFIRMED → ALLOCATING → PARTIALLY_ALLOCATED/ALLOCATED → FULFILLING → PARTIALLY_DELIVERED/DELIVERED → CLOSED; CANCELLED conforme política. Agregado deriva status de quantidades e etapas; não marcar entregue apenas por criar viagem.
- ORD-02 — ATP por local e horizonte: on-hand liberado menos reservas existentes e bloqueios, entradas planejadas exibidas separadamente; promessa futura depende de plano viável. Backorders explícitos, cumprimento parcial configurável, reserva por pedido/linha. Cancelamento antes do despacho libera reservas; após despacho usa retorno/ocorrência, não apaga fatos.
- ORD-03 — linha do tempo do pedido liga compra, lote, produção, tarefas, embalagem, viagem, terminal e entrega quando aplicável; pesquisa por IDs e filtros. Cliente vê só seus pedidos.
- ORD-04 — demanda independente e pedidos confirmados sem dupla contagem; previsão baseline por média móvel/alisamento simples, janela, horizonte e erro MAE/WAPE (zero de denominador = N/A). Mostrar dado observado vs previsão e limites. Não vender previsão estatística como certeza.
- PUR-01 — fornecedor com lead time, MOQ, múltiplos, calendário, capacidade, preço e histórico; gerar solicitação por MRP ou manual, aprovação e PO; status DRAFT/APPROVED/ORDERED/PARTIAL_RECEIPT/RECEIVED/CANCELLED. Não receber PO cancelada ou acima do restante sem autorização explícita de tolerância.
- PUR-02 — recebimento parcial, quantidade/lote/validade, custo, inspeção e bloqueio. Duplicatas não aumentam estoque. Divergência documentada; devolução gera movimento compensatório vinculado.
- PUR-03 — ranking de fornecedores por preço, prazo e OTIF histórico; pesos configuráveis, dados insuficientes sinalizados. Planejamento respeita capacidade e calendário; atraso gera incidente e risco downstream.

## 3.3 Estoque e rastreabilidade

- INV-01 — ledger de movimentos append-only: RECEIVE, TRANSFER, RESERVE/RELEASE (ledger de reservas separado ou eventos claros), CONSUME, PRODUCE, SHIP, RETURN, ADJUST, SCRAP. Modelo diferencia físico, reservado, bloqueado, disponível e em trânsito. Saldo materializado reconciliável com movimentos; não editar saldo diretamente.
- INV-02 — invariantes transacionais: quantidades positivas em comandos; nenhuma reserva supera disponível; físico não negativo; reservado ≤ físico liberado; lote bloqueado não é elegível. Concorrência por linha/aggregate lock ou atomic update; teste com 50 solicitações concorrentes. Disponibilidade = físico liberado − reservas ativas; não subtrair bloqueado duas vezes.
- INV-03 — transferência entre locais com origem, destino e trânsito; saída e entrada idempotentes, chegada parcial; conservação por SKU/lote; devolução/ajuste exigem motivo. Lotes rastreáveis em cadeia de consumo/produção.
- INV-04 — FIFO ou FEFO quando houver validade; vencidos/quarentena não são reserváveis; reservas expiradas são liberadas por job idempotente. Política de data simulada distinta do relógio operacional.
- INV-05 — contagem cíclica com snapshot, divergência, aprovação e ajuste compensatório. Se houve movimentações concorrentes, revalidar versão ou reconciliar explicitamente; não sobrescrever estoque com valor antigo.
- INV-06 — dashboard de ruptura, excesso, validade, cobertura e aging; auditoria drill-down; filtros por site, SKU, lote e data. Ledger e posição devem reconciliar por teste automatizado.

## 3.4 Produção e qualidade (MES/MRP experimental)

- MFG-01 — BOM versionada com componentes, quantidades por unidade, rendimento e vigência; detectar ciclos e unidades incompatíveis. Ordem congelada na versão utilizada. Explodir BOM multinível, calcular necessidade líquida por horizonte, lead time, estoque de segurança e recebimentos programados. Evitar dupla contagem de reservas e demandas.
- MFG-02 — máquinas/work centers, turnos, capacidade, operações sequenciais, setup por família, tempos unitários, manutenção e recursos alternativos. Cronograma Gantt com conflitos e versão do plano.
- MFG-03 — ordem de produção DRAFT/RELEASED/IN_PROGRESS/PAUSED/COMPLETED/CANCELLED; liberar somente com recursos e política de material válidos. Apontar início/fim, consumo por lote, quantidade boa/refugo, pausas e motivo. Não produzir magicamente quando ordem é agendada. Fechamento reconcilia consumo e saídas; retrabalho explícito.
- MFG-04 — inspeção PENDING/PASSED/FAILED; acabado permanece bloqueado até liberação; reprovação abre ocorrência, retrabalho ou refugo. Genealogia liga lotes de insumo e acabado.
- MFG-05 — parada de máquina, manutenção e alteração de capacidade geram replanejamento proposto; não alterar automaticamente ordem em execução. Alocação de máquina exclusiva sem overlaps; operações precedentes completadas antes da seguinte.
- MFG-06 — KPIs de produção: planejado vs realizado, refugo, lead time, utilização e OEE (disponibilidade × performance × qualidade) quando denominadores e tempos válidos; dados insuficientes = N/A, não inventar OEE. Exibir perdas e origem do cálculo.

## 3.5 WMS e expedição

- WMS-01 — layout do armazém com zonas, corredores, posições/racks, níveis, docas, limites de massa/volume e compatibilidade de SKU; coordenadas físicas em mm/metres, ocupação calculada por inventário, não por número decorativo. Validação de posição e capacidade.
- WMS-02 — putaway: propor posições compatíveis com espaço, regras de temperatura, proximidade e giro; operador confirma/rejeita com motivo. Recebimento cria tarefas e conserva saldo.
- WMS-03 — picking por reserva, tarefas com rota interna sobre grafo de corredores (A*/Dijkstra), confirmação de SKU/lote/quantidade, short pick gera exceção e ajuste autorizado. Não atravessar paredes/racks. Agrupamento de pedidos e waves de picking com capacidade.
- WMS-04 — packing com caixas/paletes, dimensões externas, massa, fragilidade, orientação e unidades. Geração de etiqueta fictícia com código/QR local; reconciliação entre itens separados e embalados; reabertura auditada antes do despacho.
- WMS-05 — docas e janelas, fila de carregamento, tarefas e staging; evitar sobreposição de recurso/capacidade. Expedição somente após reserva/separação/packing e verificação de carga. A saída de estoque ocorre exatamente uma vez na confirmação de despacho/expedição definida em ADR.
- WMS-06 — inventário visual, heatmap, ocupação por zona, produtividade e tarefas atrasadas; fallback tabela e filtros. Relatórios de divergência e picking accuracy.

## 3.6 TMS: frota, cargas, transporte e entregas

- TMS-01 — frota própria/terceira, veículos (van, utilitário, caminhão), dimensão útil, massa máxima, capacidade, custo fixo/km/h, restrições, localização e manutenção. Motoristas com turnos, pausas e disponibilidade; regras configuradas para simulação, não certificação trabalhista.
- TMS-02 — consolidação por destino, janela, compatibilidade, peso, volume, prioridade e serviço; vincular pacote a carga e viagem sem dupla alocação. Verificar 3D packing e capacidade antes de despacho. Distribuição de peso conforme modelo simplificado explicitado.
- TMS-03 — roteamento multi-veículo, múltiplos depósitos quando fixture suportar, retorno ao depósito configurável, janelas, tempo de serviço, pickup antes de delivery, limite de turno, capacidade e veículos elegíveis. Matriz assimétrica de distância/duração rodoviária; sem rota = infeasível. Exibir paradas não atribuídas e motivo; não descartar silenciosamente.
- TMS-04 — mapa com polilinhas, ETAs estimados, distância total e individual, carga, sequência e custo previsto. Alternativas baseline vs solver com mesmas restrições. Aprovação manual, bloqueio de paradas executadas no replanejamento, histórico de versão. Distinguir rota planejada de trajeto executado.
- TMS-05 — viagem PLANNED/APPROVED/DISPATCHED/IN_TRANSIT/COMPLETED/CANCELLED/FAILED; paradas PENDING/ARRIVED/SERVICING/DELIVERED/FAILED/SKIPPED autorizado. Registro de entrega parcial, comprovante fictício, motivo de falha e tentativa; não concluir entrega sem itens entregues e regras válidas.
- TMS-06 — portal responsivo de motorista com suas viagens, paradas, confirmação e incidentes; duplicação offline/retry não duplica entrega. Telemetria simulada persistida com timestamp, fonte, qualidade, posição e sequência. Sem rastreamento real obrigatório. Dados atrasados ou fora de ordem sinalizados/reconciliados.
- TMS-07 — falha de veículo, bloqueio de via ou atraso → incidente → proposta de reatribuição → validação de recursos → aprovação → novo plano; não mover veículo/carga instantaneamente. Ocorrências não resolvidas ficam visíveis.
- TMS-08 — KPIs: km total e vazio, ocupação peso/volume, custo/entrega, atrasos, OTIF, entregas malsucedidas e disponibilidade. Métricas operacionais derivam de eventos reais do laboratório, simulações em aba própria.

## 3.7 Terminal portuário e transporte multimodal

- PRT-01 — cadastrar terminal, pátio, blocos, bays/rows/tiers, portões, berços, guindastes, navios e escala; capacidade de slot e compatibilidade de contêiner 20/40 pés simplificada. Dimensões, tara, massa e identidade interna únicas. Não usar códigos de contêiner falsamente certificados.
- PRT-02 — agendar chegada de caminhões, check-in e gate-out, fila, janela e recursos; contêiner vinculado à carga e origem/destino. Status INLAND/AT_GATE/IN_YARD/AT_BERTH/ON_VESSEL/IN_TRANSIT/AT_DESTINATION/RELEASED; movimentos válidos apenas entre posições permitidas.
- PRT-03 — plano de pátio com restrição de ocupação, suporte do nível inferior, peso/altura configuráveis, acesso a contêiner e movimentos de rearranjo. Proibir sobreposição 3D, flutuação, slot duplicado e remoção de base com contêiner acima sem rearranjo explícito.
- PRT-04 — agendamento de berço e guindaste por janela, capacidade e compatibilidade; impedir dois navios no mesmo berço ou guindaste em dois movimentos simultâneos. Carregamento respeita sequência simplificada; sem certificação de estabilidade naval.
- PRT-05 — custo de handling, armazenagem e espera; dwell time, utilização, fila e movimentos/hora. Exportação fictícia com manifesto interno; não transmitir documentação aduaneira real.
- PRT-06 — ligação rodovia–porto–mar–destino com ETA abstrato por lane, capacidade, horários e transbordo. Simular escala perdida e atraso de berço; destino simplificado recebe contêiner antes do último trecho. Nenhum caminho marítimo implica segurança de navegação.

## 3.8 Planejamento integrado e decisões

- PLN-01 — workspace com horizonte, objetivos, restrições duras, preferências flexíveis, pesos, custos, capacidades, prioridades, versão de dados e seed. Snapshot imutável, input hash e run id. Não fazer otimização global falsa: apresentar abordagem de decomposição e limitações.
- PLN-02 — plano integrado calcula compras/MRP → capacidade de produção → disponibilidade futura → alocação de pedidos → packing/transporte → janelas terminal. Iterar conflitos upstream/downstream por número limitado de passes; devolver inviabilidades e alternativas. Nenhum subplano aprovado deve usar estoque, máquinas, docas ou motoristas incompatíveis com outro.
- PLN-03 — apresentar baseline e alternativas, custo, atraso, atendimento, utilização, penalidades e restrições. Pesos com unidades normalizadas ou objetivos lexicográficos; mostrar decomposição e explicação baseada em regras, não LLM. Status solver fiel (OPTIMAL, FEASIBLE, INFEASIBLE, UNKNOWN/TIME_LIMIT, conforme biblioteca).
- PLN-04 — planos DRAFT/COMPUTING/READY/REJECTED/APPROVED/APPLIED/STALE/FAILED. Infeasible não pode ser aplicado. Aprovação e aplicação separadas, revalidação de versões/saldos/recursos, mudanças concorrentes retornam 409/STALE. Aplicação atômica para conjunto coerente ou saga compensável com estado explícito e sem despacho antes de todos os recursos comprometidos.
- PLN-05 — replanejamento por incidentes preserva decisões já executadas e freeze horizon; compara impacto de mudança, custo de remanejamento e atraso; registra motivo e versão.
- PLN-06 — cancelar jobs, limitar duração, consultar progresso e histórico; retry sem duplicar proposta; falha do engine não impede operações transacionais autorizadas que não precisem dele.

## 3.9 Custeio, relatórios e controle operacional

- FIN-01 — custos gerenciais por origem (compra, produção, armazenagem, transporte, handling, espera, perdas). Valor, moeda, quantidade, tarifa versionada, vínculo e fato gerador; separar planejado vs realizado. Não contabilizar valor estimado como realizado.
- FIN-02 — rateio documentado (peso, volume, quantidade ou valor conforme política); centavos residuais atribuídos deterministicamente. Soma dos rateios igual ao custo original. Evitar contar custo de transferência interna como nova compra; documentar modelo de landed cost.
- FIN-03 — fechamento por pedido/viagem/período com reconciliação, reabertura aprovada e lançamentos de ajuste, não editar custo fechado silenciosamente. Sem integração bancária/contábil/fiscal real.
- REP-01 — torre de controle: pedidos em risco, filas, ocupação, OTIF, estoque, custos e exceções; filtros coerentes por período, site e tenant; drill-down até registros e eventos.
- REP-02 — exportação CSV e JSON de tabelas/planos/cenários; gráfico e dados brutos com mesma definição. PDF de relatório é SHOULD. Relatórios pesados por job, arquivo com autorização e expiração.
- REP-03 — alertas por regras (ruptura, atraso, máquina parada, sobrecarga, doca cheia, capacidade inválida), severidade, motivo, acknowledgement/resolução e vínculo. Deduplicar alertas por condição/entidade/janela; não enviar mensagens externas sem configuração/consentimento.

## 3.10 Simulação e gêmeo digital

- SIM-01 — criar cenário a partir de snapshot operacional congelado ou fixture. Escolher horizonte, relógio, seed, política e eventos exógenos. Proibir escrita em tabelas operacionais por worker; namespace/banco/schema e credencial próprios. Teste compara hash de estado operacional antes/depois.
- SIM-02 — SimPy modela pedidos, chegada de suprimentos, máquinas, operadores, filas, docas, picking, frota, pátio, guindastes, berços, transporte e entrega com recursos/capacidade e eventos temporais. Modelos de viagem e consumo simplificados declarados. Não fazer física industrial ou naval ficticiamente precisa.
- SIM-03 — eventos com tempo simulado, sequência monotônica, entidade, origem e payload; checkpoints periódicos e replay determinístico; pause, step, resume, speed e seek da reprodução. Pausa do playback não equivale a pausar cálculo batch; se pause/resume de execução não for implementado, UI nomeia corretamente "reprodução". Cancelamento de cálculo real disponível.
- SIM-04 — cenários: baseline, atraso fornecedor, falha máquina, indisponibilidade veículo, aumento demanda, saturação CD, fila portuária, bloqueio de lane e combinado. Parâmetros editáveis e validados; eventos não aparecem antes de seu tempo lógico.
- SIM-05 — comparar cenários usando mesmo snapshot, horizonte, políticas, seeds pareados e definição de KPI. Exibir custo, OTIF, lead time, throughput, utilização, fila, estoque final, não atendidos e impacto em cascata. Para variabilidade, executar múltiplas réplicas e indicar média/percentis e incerteza; não confundir percentis com intervalo de confiança. Seed fixo + versões fixas devem reproduzir métricas e hash normalizado dos eventos para fixture determinística.
- SIM-06 — replanejamento da simulação produz proposta, não aplica ao core; conversão de proposta em operação exige validação e aprovação explícitas. Mostrar rótulo permanente SIMULAÇÃO e relógio/seed; impedir confusão com estado operacional.
- TWIN-01 a TWIN-06 — cumprir especificação 3D na seção 5. Cenas e objetos têm vínculos com IDs do domínio e estados do snapshot/evento; sem números ou movimentos arbitrários apresentados como fatos.

# 4. Motores matemáticos e validação independente

O engine não é um chatbot. Todo resultado deve poder ser explicado por parâmetros, algoritmo, restrições, status e evidências. Implementar validador independente da geração de soluções: o solver propõe; o validador recomputa restrições e objetivo a partir do input original. O core revalida antes de aplicar. Não reutilizar cegamente o booleano `feasible` do solver. Testar casos pequenos enumeráveis e casos maiores realistas. Timeouts são obrigatórios. A solução encontrada não deve ser chamada de ótima se não houver prova/status correspondente.

| ID / motor | Abordagem obrigatória | Validação / baseline |
|---|---|---|
| ALG-01 MRP | ordenação topológica da BOM, explosão por períodos, netting, lot sizing MOQ/múltiplos, lead-time offset | cálculo manual de fixture multinível, ciclo rejeitado, conservação de material |
| ALG-02 Scheduling | CP-SAT job-shop com intervalos, alternativas, precedência, capacidade, turnos, manutenção, setup quando modelado | FIFO/earliest due date que respeita restrições; checar ausência de overlap, precedência e calendário; objetivos atraso/makespan |
| ALG-03 Alocação de rede | min-cost flow ou CP-SAT para oferta/demanda, capacidades por lane/site/período e custo; demanda não atendida explícita | greedy viável por custo; balanço de fluxo e capacidades, custo recalculado |
| ALG-04 Roteamento | OR-Tools VRP/VRPTW, matriz assimétrica de tempos/distâncias, capacidade multidimensional, pickup/delivery, disponibilidade | inserção/nearest feasible neighbor, mesmas restrições; verificador independente de sequência, janela, carga, horas, custo |
| ALG-05 Packing 3D | heurística extreme points ou maximal spaces, ordenação por dimensões/peso, orientações permitidas; busca limitada de alternativas | first-fit determinístico com mesma validação; checar AABB, apoio, massa, acesso e itens não alocados |
| ALG-06 WMS | grafo de corredores, shortest path A*/Dijkstra; agrupamento de picking por capacidade e posição | caminho válido sobre grafo, distância recalculada; comparar ordem de cadastro vs sequência otimizada |
| ALG-07 Terminal | CP-SAT/interval scheduling de berços/guindastes; heurística de slots com restrições e rearranjos | first available viável; ausência de overlap e de ocupação inválida; movimentos e espera recalculados |
| ALG-08 Simulação | fila de eventos discretos com recursos, relógio monotônico e seeds por componente | cenários analíticos pequenos, eventos causais, balanços e replay; compare resultados em seeds pareados |
| ALG-09 Planejamento integrado | decomposição coordenada por horizonte, até 3 passes padrão, feedback de inviabilidade, escolha de melhor plano global viável observado | baseline composto viável; validador cruzado de recursos, conservação e custo; não declarar ótimo global sem prova |

## 4.1 Formulação, políticas e objetivos

- Separar restrições duras de preferências: estoque e capacidade física, segurança modelada, precedência, disponibilidade, isolamento e integridade são duras. Atraso pode ser flexível apenas se a política permitir, com penalidade visível. Expor janela rígida ou flexível por pedido; não alterar a política para obter resultado mais bonito.
- Objetivo recomendado lexicográfico: (1) minimizar demanda prioritária não atendida; (2) minimizar penalidade de atraso; (3) minimizar custo operacional total; (4) reduzir mudanças em plano aprovado e ociosidade evitável. Quando o solver usar soma ponderada, documentar escala de cada termo, evitar overflow e apresentar componentes em unidades reais. Não somar reais, minutos e unidades sem conversão/pesos explícitos.
- No roteamento: custo fixo por veículo utilizado + tarifa/km × distância em km + tarifa/h × duração em h + pedágio estimado quando fixture fornecer + custo de atraso/não atendimento explicitamente separado. Retorno e deslocamentos vazios entram no cálculo. Não confundir duração de percurso com tempo de serviço ou espera.
- Planejamento por horizonte usa buckets explícitos e capacidade por período; produção e viagem usam tempos de início/fim. Conversão entre buckets não pode alocar quantidade antes de ficar disponível. Materiais em trânsito não são estoque utilizável.
- Todo run guarda `algorithmId`, versão, inputHash, parâmetros, seed, limites, objetivo, resultado validado, restrições verificadas, itens não atendidos e motivo. Se timeout com solução viável, rotular FEASIBLE/TIME_LIMIT; se sem solução conhecida, UNKNOWN, não INFEASIBLE sem prova. Quando houver bound/gap confiável, exibir; caso contrário N/A.
- Para comparação, usar mesma matriz, mesmas restrições, demanda, horizonte e avaliação; incluir inviabilidades e custos de omissão. Em cenário de referência, não aceitar solução otimizada que piora o objetivo lexicográfico frente ao baseline viável: manter baseline como alternativa, reportando a falha de ganho. Não selecionar só o seed favorável.

## 4.2 Packing 3D: requisitos físicos mínimos

Cada veículo/contêiner possui sistema local de coordenadas, origem no canto inferior definido, dimensões internas X/Y/Z em mm, porta e regiões indisponíveis. Cada item possui dimensões externas, massa em g, orientações permitidas, grupo de empilhamento, suporte mínimo e capacidade de carga superior. Algoritmo calcula posição `(x,y,z)`, dimensões após rotação de 90°, ordem de carregamento e descarregamento, suporte e massa acumulada. Não rotacionar itens com `uprightOnly` em orientação proibida.

Validador deve verificar:

1. AABB dentro do compartimento e sem interseção de volume positivo com outro item/obstáculo (contato de faces permitido).
2. Cada item no piso ou apoiado em superfícies no mesmo plano, com área de suporte suficiente pela união das áreas de contato; não somar áreas sobrepostas duas vezes. Regra conservadora inicial: suporte de 100% para itens empilhados, configurável somente com modelo documentado.
3. Massa total e limites de empilhamento; distribuição de carga por suporte de maneira conservadora/documentada; centro de massa e limite simplificado de carga por zona longitudinal. Não alegar homologação de eixo ou estabilidade real.
4. Fragilidade, orientação, temperatura/compatibilidade e restrições de agrupamento. Itens fora de capacidade devem vir com reason code, nunca desaparecer.
5. Ordem de entrega: quando a restrição de acesso estiver ativada, garantir caminho de retirada no eixo da porta sem bloqueio de itens que permanecerão no veículo, usando verificação geométrica conservadora. Quando não for viável, reportar remanejamento necessário ou rejeitar plano; não alegar unloading sem verificação.
6. Conservação: cada unidade/pacote aparece uma única vez, alocado ou não alocado; cálculo de ocupação por volume externo e massa, sem somar interior da embalagem com volume do pacote.

Fixtures mínimos: encaixe exato, excesso de massa, rotação permitida/proibida, colisão, empilhamento sem suporte, pacote frágil, bloqueio de descarga, compartimento impossível, mistura de dimensões, 100–200 pacotes. Teste de propriedades com entradas válidas aleatórias e seed; visualização usa o JSON validado, não recalcula posições de forma independente.

## 4.3 Validação de simulação e indicadores

Modelo de eventos discretos: pedidos chegam em tempos configurados; insumos têm lead times; operações solicitam recursos limitados; filas usam política explícita; deslocamentos têm duração da matriz; incidentes modificam capacidade no instante programado. Falha durante processamento tem política de preempção/pausa/reinício registrada. Nunca representar recurso indisponível como ativo durante sua janela de falha. Horizonte termina com trabalho em progresso e demanda pendente explicitamente registrados, sem forçar conclusão.

Regras de KPI (operacional e simulado em namespaces diferentes):

| KPI | Definição |
|---|---|
| OTIF | pedidos elegíveis entregues integralmente até prazo / pedidos com prazo vencido no recorte; política de cancelados e parciais explícita |
| Fill rate | unidades atendidas / unidades demandadas elegíveis; denominador zero = N/A |
| Lead time | data de entrega menos confirmação; reportar média e p95 para concluídos e número de censurados/pendentes |
| Throughput | unidades concluídas por unidade de tempo observada |
| Utilização | tempo ocupado / tempo disponível por recurso; separar calendário e downtime; agregação ponderada |
| Ocupação estoque | volume usado/volume útil e posições usadas/posições úteis, separados |
| OEE | disponibilidade × performance × qualidade, somente onde houver dados necessários; inconsistências sinalizadas |
| Custo unitário | custo elegível total / unidades atendidas ou pedidos concluídos, rotulado |
| Espera / dwell | tempo em fila / tempo entre entrada e saída; pendentes reportados separadamente |
| Km vazio | distância de segmentos sem carga / distância total; apresentar km absoluto também |
| Aderência ao plano | eventos executados dentro da tolerância / eventos elegíveis; tolerância registrada |
| CO₂e estimado (SHOULD) | km × fator de emissão versionado e explicitamente hipotético/externo; não declarar medição real |

Todos os indicadores têm fórmula, período, unidade, origem, política de agregação e teste. Renderizar zero quando zero verdadeiro, N/A quando indefinido, indisponível quando falha. Não esconder pedidos atrasados que não foram entregues. Comparar custo e serviço simultaneamente para evitar premiar plano que deixa de atender pedidos.

---

# 5. Produto visual e gêmeos digitais 3D

## 5.1 Direção de design

Estética de software enterprise premium, uma central de operações (não template genérico de SaaS). Interface em português brasileiro por padrão, arquitetura preparada para i18n. Tema escuro grafite/azul petróleo com superfícies discretas, tema claro funcional, cores semânticas para risco e status, tipografia legível, densidade de dados controlada. Evitar excesso de gradientes, glassmorphism, cards vazios, ícones sem rótulo e animações cosméticas. Desktop primeiro (1440×900 e 1920×1080), operação responsiva (390×844 para motorista), navegação por teclado e zoom de texto. Design tokens e componentes compartilhados: botões, campos, modais, tabelas, gráficos, status, empty/loading/error, timeline, filtros e toolbar 3D.

### Mapa de telas (todas MUST)

| Área | Telas e comportamento |
|---|---|
| Login / organização | login, troca de tenant/site, perfil, acesso negado |
| Torre de controle | KPIs com filtros, mapa da rede, exceções, alertas, timeline, drill-down |
| Rede / catálogo | sites, lanes, fornecedores, clientes, SKUs, importação, calendário |
| Pedidos | lista, criação, detalhe, status, reserva, timeline, cliente restrito |
| Compras | fornecedores, POs, aprovação, recebimento, divergências |
| Produção | BOM editor tabular, máquinas, work orders, apontamento, qualidade, Gantt, fábrica 3D |
| WMS | estoque, lotes, movimentos, layout editor simplificado, picking, packing, docas, armazém 3D |
| Transporte | frota, motoristas, pedidos de transporte, route planner, mapa, carga 3D, despacho, incidentes |
| Motorista | minhas viagens, paradas, status, comprovante, entrega parcial, incidente |
| Porto | pátio, contêineres, escalas, gate, berços, guindastes, agenda, porto 3D |
| Planning Studio | parâmetros, jobs, comparação de planos, violações, aprovação, aplicar e histórico |
| Simulation Lab | cenários, execução, replay, timeline, 3D vinculado, comparação de KPIs |
| Financeiro | tarifas, custos, rateios, reconciliação e fechamento |
| Administração | usuários, papéis, audit log, saúde de jobs, configurações |
| Relatórios | filtros, detalhamento e exportação |

### 5.2 Cenas obrigatórias e conteúdo interativo

**TWIN-01 — Network Command Center (mapa geográfico 2D/3D):** rede de fornecedores, fábricas, CDs, terminais, clientes e veículos. MapLibre com camada de rotas rodoviárias e lanes marítimas abstratas diferenciadas. Inclinação da câmera, zoom, clusters, legenda, filtros por operação e status, seleção de nós, caminho de pedido e painel lateral. Edifícios extrudados/símbolos 3D representativos quando houver geometria válida; não exigir terreno real, tiles externos ou reconstrução fotogramétrica. Telemetria simulada vinculada à rota e ao relógio; não interpolar através de trecho inexistente ou apresentar posição estimada como GPS real. Clique em veículo abre trip, carga, ETA e ocorrências. Clique em site abre gêmeo local. Fixture offline com mapa esquemático georreferenciado e aviso explícito quando vias sintéticas. Fontes reais e atribuição quando utilizadas.

**TWIN-02 — Factory Digital Twin:** piso industrial 3D com zonas de matéria-prima, estações de processamento, montagem, inspeção e expedição; máquinas, esteiras estilizadas, buffers, paletes e trajetos de movimentação. Layout serializado em JSON (dimensões e coordenadas), IDs estáveis associados a work centers/máquinas. Estado idle/running/blocked/maintenance/fault por evento; fluxo de itens e contadores derivados de ordem e buffer; seleção abre fila, operação ativa, manutenção, disponibilidade e métricas. Cenário de falha interrompe a máquina no instante correto, filas se acumulam e replanejamento altera alocação somente quando aplicado no contexto. Esteira é representação visual de transferências registradas, não simulação mecânica.

**TWIN-03 — Warehouse Digital Twin:** planta 3D editável por formulário/grade para dimensões e posições de racks, corredores, docas e staging; níveis, bins, caixas e paletes; cores por ocupação/validade; seleção de posição retorna SKU/lote/quantidade autorizados; busca destaca item; tarefas de picking mostram trajeto pelo grafo de corredores. Empilhadeiras estilizadas percorrem rotas/eventos, sem alegar navegação robótica. Heatmap, modo top-down e cortes/ocultação de níveis; posição inválida não pode ser salva. Movimentação recebida/picking refletida em snapshot e eventos com o mesmo ID de estoque. Alterações de layout com estoque presente exigem validação de migração ou rejeição.

**TWIN-04 — Cargo Load Studio:** compartimento de Fiorino/van/caminhão ou contêiner com dimensões internas, porta, eixos e grade métrica. Visualização de resultado do ALG-05 com cada pacote em posição, rotação, dimensão e cor por pedido/parada; transparência, wireframe, ocultar paredes, vista explodida apenas visual, cortes, etapas de carga/descarga, destaque de itens não alocados (lista fora da carga, não desenhar como válidos). Selecionar caixa mostra massa, destino, apoio, orientação e restrições. Medidores de massa/volume, distribuição longitudinal e razão de não atendimento. Edição manual opcional SHOULD: qualquer alteração precisa passar pelo mesmo validador antes de aceitar. Não usar drag-and-drop que crie plano fisicamente inválido sem aviso/rejeição.

**TWIN-05 — Port Digital Twin:** cais, água estilizada, portões, pátio, blocos de contêineres empilhados, guindastes, caminhões e navios representativos; slots reais do modelo. Câmera aérea, foco por berço/bloco, busca de contêiner, seleção para histórico, posição, próxima tarefa. Animações de movimento/guindaste iniciam e terminam conforme eventos, sem contêiner duplicado ou teletransporte durante replay normal. Fila e ocupação mudam com agendamento, check-in, armazenamento e carregamento. A operação de mover contêiner passa pela API e validação, não por alteração puramente visual. Sem alegação de modelagem hidrodinâmica, colisão naval ou controle real.

**TWIN-06 — Integrated Simulation Theater:** vista multi-site com mapa da cadeia e acesso contextual às cenas anteriores, relógio simulado, controles play/pause/step/seek, velocidade 0.5x/1x/5x/20x, trilha de eventos e incidentes. Playback usa tempo do cenário e checkpoints, não relógio real. Se salto de tempo, reconstruir estado por checkpoint+eventos e não reproduzir milhares de animações desnecessárias. Comparação baseline vs cenário alternativo por KPIs e seleção sincronizada de tempo (lado a lado de KPIs e snapshots; duas cenas simultâneas são SHOULD por memória). Cenas exibem rótulo OPERACIONAL ou SIMULAÇÃO e data/versão. Alternar modo não mistura eventos de namespaces distintos.

## 5.3 Contrato de cena e qualidade técnica

- Modelo de cena separado do renderizador: `SceneSnapshot {sceneId, siteId, context, revision, cursor, time, entities[]}`; cada `entity {entityId, domainType, geometryRef, pose, dimensions, state, metadataRef}`; eventos/deltas com versão, sequência e tempo. Validar JSON no runtime. Coordenadas locais X/Z horizontais e Y vertical no Three.js, conversão explícita do domínio, metros no render, mm no packing; testes de transformação e bounding boxes. Não confundir lon/lat com metros.
- Estado visual deriva de store normalizado e snapshot, com reconciliação após reconnect, remoção de entidades e detecção de gaps. Entidade selecionada sempre vincula ao detalhe do domínio. Eventos duplicados não geram duplicação de meshes. Interpolação é visual e não altera domínio. Renderização é consumer, nunca fonte de estoque/posição operacional.
- Assets procedurais próprios (geometrias simples, paletes, caixas, caminhões, máquinas, navios, racks) como padrão; GLB/glTF opcionais com licença compatível, origem e atribuição em `assets/licenses`. Não depender de arquivo remoto para iniciar. Paleta semântica, sombras moderadas, iluminação consistente, escala proporcional. Criar assets reconhecíveis, não apenas cubos coloridos sem função; não exigir fotorealismo.
- Instancing para racks/caixas/contêineres, LOD/culling, lazy loading por cena, limite de pixel ratio, descarte de geometrias/texturas/material, render sob demanda quando estático, perf tier low/medium/high. Nenhum loop de render desnecessário ao sair da página. Reduzir movimento quando preferência de acessibilidade estiver ativa. Evitar physics engine sem necessidade.
- Câmera orbit/pan/zoom, reset/home, presets top/isometric, foco no objeto, legenda, tooltips e painel inspector. Nenhum recurso crítico depende exclusivamente de clique em objeto 3D; tabela/2D permite mesma inspeção e comandos. Context loss, GPU indisponível ou WebGL bloqueado aciona fallback informativo e preserva operação. Sem scroll hijacking.
- Metas de referência (medir, não prometer): cena de 2.000 instâncias estáticas + 100 objetos móveis, 1440×900, 30 FPS mediana no perfil low em GPU compatível de referência; registrar hardware, navegador, frame time p95, memória e draw calls. Perfil sem GPU precisa carregar fallback 2D. Performance da cena com 10.000 instâncias é SHOULD. Evitar carregar todas as cenas simultaneamente.

## 5.4 Critérios de aceitação visual e de verdade dos dados

1. Abrir fábrica, parar máquina autorizada, observar status, fila e detalhe mudarem por evento persistido; atualizar página e confirmar mesmo estado.
2. Receber lote, posicionar em bin, executar picking e verificar contagem do rack, tabela e saldo backend iguais; trajeto não passa por obstáculo.
3. Calcular packing com itens não alocados; comparar cada mesh, pose e dimensão com resultado JSON, validar nenhuma colisão; sequência de descarga disponível.
4. Criar movimento válido de contêiner e verificar posição/ocupação/replay; tentativa inválida retorna conflito, cena não altera estado.
5. Executar cenário de 24 h e replay; pausar/seek/avançar e verificar snapshot no instante selecionado, inclusive depois de reconnect. Operação original permanece intacta.
6. Navegação teclado, fallback 2D, tamanhos responsivos, erros de backend, estados vazios, screenshots desktop e vídeo/trace E2E (quando runner permitir). Não aprovar aparência apenas por screenshot: interações reais obrigatórias.

---

# 6. Dados de demonstração e experimento reproduzível

## 6.1 Rede de referência

Criar empresa fictícia `Atlas Demo Industries` e segunda organização `Atlas Isolation Lab` para testes multi-tenant. A rede principal representa operação regional brasileira (Campinas e região, fábrica e CDs fictícios, ligação a terminal inspirado em Santos, destino fictício de exportação). Cidades/coordenação podem usar posições aproximadas ou sintéticas documentadas, nunca endereços de clientes reais. Fixture offline contém grafo direcionado de vias representativas, distâncias, tempos e polilinhas consistentes; legenda “rede sintética — não utilizar para navegação”. Com recorte real opcional, registrar proveniência e licença, e distinguir distâncias calculadas do fixture. O produto não promete ETA ou km reais sem fonte rodoviária válida.

| Fixture | Escala alvo | Uso |
|---|---|---|
| micro | 4 sites, 8 SKUs, 3 pedidos, 2 máquinas, 2 veículos, 12 caixas, 1 berço | resultados verificáveis à mão e testes CI |
| demo | 3 fornecedores, 2 fábricas, 2 CDs, 2 terminais (origem + destino simplificado), 30 clientes, 80 SKUs, 12 máquinas, 120 bins, 20 veículos, 300 pedidos históricos + 100 abertos, 100 contêineres, 3 escalas | experiência completa, seed padrão |
| stress | 1.000 pedidos ativos, 5.000 linhas, 500 SKUs, 200 veículos, 1.000 bins, 2.000 contêineres, 10.000 eventos históricos ou mais | carga, paginação, simulação e limites; solver grande com timeout e particionamento |

Quantidade exata pode variar apenas mediante ADR com equivalência e testes; não diminuir volume para esconder gargalo. Use `seed=42` como default; fixture versionada e gerador deterministicamente ordenado. Dados históricos coerentes: pedidos fechados possuem entregas, custos e rastreabilidade; estoque inicial é lançamento de abertura, não alteração direta sem movimento. Dados de exemplo são fictícios mas registros persistidos e processados pelo sistema. Não alimentar dashboards com JSON aleatório independente.

## 6.2 Produto e cadeia de exemplo para aceite

Exemplo determinístico: produto `KIT-A` precisa de 2 unidades de `COMP-A` e 1 de `COMP-B`. Demanda de 20 kits, estoque inicial de 10 COMP-A e 5 COMP-B, sem reservas/recebimentos adicionais, rendimento 100%, segurança zero: necessidade de compra de 30 A e 15 B. Após receber insumos e produzir, consumir 40 A e 20 B, liberar 20 kits após inspeção. Pedido de 12 kits doméstico e 8 de exportação. Usar custo de compra e estoque inicial conhecido (por exemplo, A R$ 5, B R$ 10 por unidade), custo de produção explícito R$ 100, demais tarifas do fixture. Custo total de material R$ 400 + R$ 100 de transformação = R$ 500 antes de armazenagem/transporte/handling; com custeio por unidade homogêneo, R$ 25 por kit. O teste verifica quantidades, valores, ausência de dupla contagem, alocação e fechamento final com tarifas adicionais predefinidas. Este é um teste sintético, não previsão comercial.

## 6.3 Catálogo de cenários

| ID | Intervenção | Evidência requerida |
|---|---|---|
| S00 | operação base de 7 dias | KPIs calculados, replay, hash e estado final |
| S01 | fornecedor atrasa 48 h | risco de ruptura, pedidos impactados, alternativas |
| S02 | máquina indisponível 8 h no dia 2 | recurso fora de uso, fila, novo cronograma válido |
| S03 | veículo fica indisponível antes do despacho | viagens afetadas, reatribuição sem duplicar carga |
| S04 | aumento de 40% da demanda | backlog/atendimento, capacidade e custo |
| S05 | CD perde 30% da capacidade de staging | fila, restrição respeitada, desvio proposto |
| S06 | atraso de berço de 12 h | mudança de escala, dwell/ETA, contêineres rastreáveis |
| S07 | lane rodoviária bloqueada | nova rota válida ou não atendido explícito |
| S08 | falha combinada S01+S02+S03 | efeito cascata, comparação do plano integrado |
| S09 | caso deliberadamente inviável | status correto, reason codes, nenhuma aplicação |

Não exigir que toda alternativa melhore todos os KPIs. A aceitação é respeitar restrições, medir trade-offs e reproduzir. Testar efeitos direcionais apenas em fixtures controladas em que sejam matematicamente esperados. Réplicas de comparação (mínimo 10 para relatório estocástico padrão, com possibilidade de reduzir na CI), seeds e método de agregação registrados; apresentar amostra, não inferência exagerada.

---

# 7. Plano de implementação por ondas

**Regra de execução:** em cada onda produzir código funcional, migrações, contratos, UI, testes e evidências proporcionais. Cada gate tem comandos/artefatos verificáveis. Caso um gate falhe, não declarar onda completa; corrigir ou registrar bloqueio. Trabalhos independentes podem avançar apenas se não dependerem da falha, e o status permanece explícito. Final só é COMPLETE quando todos MUST e gates forem aprovados. A estimativa de esforço não é compromisso de tempo nem autorização de execução infinita.

## Onda 0 — Foundation & engineering harness

**Objetivo:** garantir que o projeto pode ser desenvolvido e avaliado em ambiente limpo.

- Inspecionar repositório/recursos; criar ADRs para arquitetura, identidade, transações, jobs, unidades, simulação, mapas/3D e perfis.
- Criar monorepo, Compose, lockfiles, `.env.example`, scripts cross-shell ou bash documentado, lint/format/typecheck, CI, healthcheck e logs estruturados.
- Definir contratos OpenAPI/eventos iniciais, modelagem C4/ERD, matriz RBAC, threat model, IDs de requisitos, estrutura de evidências, padrão de migrations.
- Subir web/core/DB/auth/broker/engine, realizar chamada autenticada web→core→DB e job smoke core→broker→engine→resultado. Sem simular sucesso de comunicação.
- Criar design system, shell de navegação funcional, páginas ainda não implementadas escondidas ou marcadas como indisponíveis no desenvolvimento, não na entrega final.

**Gate G0:** clone/build local, serviços healthy, migrations válidas, login de seed, API protegida, job de smoke concluído e persistido, restart conserva resultado, pipeline básico verde. `docs/STATUS.md` com recursos e versões reais. Nenhuma credencial real versionada.

## Onda 1 — Identity, Master Data & Inventory Foundation

**Depende:** G0. **Requisitos:** IAM, NET, INV.

- Implementar identidade, tenant/site grant, autorização por recurso, auditoria, CRUD validado de catálogo/rede, importação, seed micro/demo.
- Ledger de inventário, lotes, locais, reservas, transferências, quarentena, FEFO/FIFO, contagem e reconciliação; telas de saldo/movimentos e dados mestres.
- Testar concorrência, duplicação e acesso cruzado; criar fixtures contábeis de estoque.

**Gate G1:** 50 reservas concorrentes em estoque de 10 unidades (solicitações unitárias) produzem no máximo 10 reservas válidas, exatamente 10 quando todas elegíveis e sem falhas de infra; restante conflito/backorder explícito. Após rollback/retry/transferência, ledger reconcilia. Tenant B não lê, altera, exporta nem assina stream A. Tela mostra saldo persistido, não hardcoded.

## Onda 2 — Demand, Orders & Procurement

**Depende:** G1. **Requisitos:** ORD, PUR, ALG-01 parte netting.

- Pedido e ATP, backorders, reservas por linha, cancelamento, timeline inicial; demanda/previsão baseline, supplier score.
- Aprovação e recebimento parcial de PO, lote/inspeção, devolução, estoque atualizado e outbox; tela de compras e pedidos, portal cliente básico.
- Introduzir custos de compra persistidos e correlação de documentos.

**Gate G2:** pedido confirmado sem estoque gera necessidade explícita; PO parcial atualiza saldo uma vez; recebimento duplicado não duplica material/custo; cancelar pedido libera reserva antes de despacho; cliente não acessa pedido alheio; histórico sobreviver restart. Fluxo de 3 pedidos do fixture micro executado por UI e API.

## Onda 3 — Manufacturing, MRP & Factory Twin

**Depende:** G2. **Requisitos:** MFG, ALG-01/02, TWIN-02.

- BOM versionada, ciclo, MRP multinível, work centers, turnos, work orders, Gantt, CP-SAT scheduling, manutenção, qualidade, consumo e produção.
- Criar layout de fábrica, assets procedurais, snapshot/stream e inspector 3D. Apontamentos e incidentes alteram cena; tabela alternativa.
- Testes de estoque, genealogia e scheduling; baseline e solução verificada.

**Gate G3:** exemplo KIT-A calcula compras 30 A/15 B, consome 40 A/20 B e produz 20 kits sem violar material. Qualidade bloqueia acabado até aprovação. Cronograma respeita máquinas/precedência; falha de máquina impede uso em janela. UI Gantt e fábrica 3D conferem com API e replay/reload; screenshot + teste interativo.

## Onda 4 — Warehouse, Fulfillment & Warehouse Twin

**Depende:** G3. **Requisitos:** WMS, ALG-06, TWIN-03.

- Layout, racks/bins, putaway, picking sobre grafo, picking waves, packing lógico, staging, docas e tarefas.
- WMS 3D com inspeção de posição, filtros, heatmap e movimentação vinculada a eventos. Validação de layout e capacidade. Registrar genealogia SKU/lote/pacote.

**Gate G4:** reservar 12 kits, separar, empacotar e preparar expedição; confirmação repetida não duplica; short pick gera exceção; posição acima de capacidade é rejeitada; caminho de picking válido; docas sem overlap; estoque/3D/tabela iguais. Não marcar pedido entregue. Consistência com reservas e eventos após restart.

## Onda 5 — Transport, Route Optimization, Packing 3D & Network Map

**Depende:** G4. **Requisitos:** TMS, ALG-04/05, TWIN-01/04.

- Frota, motoristas, custos, matriz de rotas/cache, solver capacitado com janelas e pickup/delivery, baseline, validador e itens não alocados.
- Implementar packing 3D e integração com cargas; mapa MapLibre de rede/rotas, telemetria simulada, portal motorista e despacho/entrega.
- Incidentes, replanejamento com freeze de paradas, comprovantes sintéticos, despesas e KPIs de transporte. Não usar API paga obrigatória.

**Gate G5:** carga fisicamente viável, sem colisão/sobrepeso; item impossível identificado; rotas sobre grafo com janelas e turno; dois veículos não compartilham motorista simultaneamente; despacho baixa estoque apenas uma vez; entrega parcial mantém restante; rota mapa igual ao plano persistido; veículo falho não reaproveitado sem disponibilidade. Cenário comparativo baseline vs solver com custos recalculados. Carga 3D corresponde ao JSON, portal móvel funciona.

## Onda 6 — Port & Multimodal Operations

**Depende:** G5. **Requisitos:** PRT, ALG-07, TWIN-05.

- Terminal, gate, pátio/slots, contêineres, escalas, berços, guindastes, filas e movimentos; agendamento, custo de handling/espera, transporte marítimo abstrato e destino simplificado.
- Criar cena 3D porto, movimentação por evento, busca e inspector, conflitos de pilha e recurso.
- Integrar 8 kits de exportação com cadeia terrestre e terminal destino.

**Gate G6:** completar cadeia exportação fictícia sem saltar etapas; slot ocupado/rearranjo inválido é rejeitado; agenda sem overlaps; atraso de berço altera previsão sem adulterar fatos; posição 3D e slot persistido iguais; contêiner não simultaneamente em pátio e navio; rastreabilidade do pedido ao destino.

## Onda 7 — Integrated Planning & Optimization Studio

**Depende:** G6. **Requisitos:** PLN, ALG-03/09 e integração dos demais.

- Snapshot versionado, orquestração de planejamento por horizonte, decomposição e feedback; métricas, alternativas, validação cruzada, aprovação, aplicação e histórico.
- Jobs duráveis, cancelamento, retries, dead letters, status; custo e serviço comparáveis. Replanejamento por incidente respeita freeze e decisões executadas.
- Teste de concorrência entre aprovação e alteração de estoque/recurso, falha durante aplicação e compensação conforme ADR.

**Gate G7:** rede base gera plano integrado com compras/produção/fulfillment/transporte/porto compatíveis; inviabilidade retorna razões sem plano aplicável; plano obsoleto dá 409/STALE; retry não cria novas reservas/viagens; desligar worker não perde pedido de job; retomada/retry processa resultado uma vez. Baseline comparável com objetivo decomposto, nenhuma violação dura na solução aprovada.

## Onda 8 — Simulation Lab & Integrated Digital Twin

**Depende:** G7. **Requisitos:** SIM, ALG-08, TWIN-06.

- Engine SimPy, snapshots isolados, seeds, recursos/filas, eventos/checkpoints, comparação, cancelamento e replay; casos S00–S09.
- Integrar cenas 3D ao relógio lógico e snapshot contextual; controles play/pause/step/seek/speed e reconciliação de eventos; comparação de alternativas e KPIs.
- Validar modelagem com micro-casos analíticos, conservação, causalidade e comparação de réplicas.

**Gate G8:** repetir cenário seed 42 com versões fixas produz hash normalizado/métricas iguais; simulação não altera estado operacional; falha/atraso aparecem no instante correto; seek/replay reproduzem estado; cenário combinado reporta trade-offs e pendências; cancelamento termina job dentro de limite documentado; testes de simulação e interação UI aprovados.

## Onda 9 — Financial Reconciliation, Control Tower & UX Excellence

**Depende:** G8. **Requisitos:** FIN, REP e integração final UX.

- Custeio completo, rateios, tarifas, fechamento, exportação e relatórios; alertas e dashboards operacionais com drill-down, filtros e distinção planejado/realizado/simulado.
- Consolidar design, responsividade, acessibilidade, tratamento de erro, estados vazios e formulários. Remover placeholder de todas as funcionalidades MUST. Revisar navegação e consistência visual das seis cenas.
- Documentar fórmulas, custos, seed e demo guiada. Testes E2E doméstico, exportação e exceção via UI.

**Gate G9:** KIT-A custo-base R$ 500 antes de tarifas adicionais e rateios conservam centavos; fechamento soma custos verificados; toda métrica exibida é reconciliável; dashboard reflete operação após refresh; nenhuma página MUST inoperante. Acessibilidade automatizada e revisão manual básica; captura de telas e fluxo móvel.

## Onda 10 — Hardening, Reliability, Release & Independent Evaluation

**Depende:** G9. **Objetivo:** entregar produto reproduzível, sem atalhos e com avaliação mensurável.

- Auditoria de arquitetura e requisitos, segurança, autorização, segredos, dependências, SBOM, índices, N+1, concorrência, idempotência e integridade.
- Testes de carga, solver, 3D, caos controlado, backup/restore, migrations, build limpo, execução offline após imagens/deps disponíveis.
- Rodar release rehearsal em banco vazio e upgrade; verificar todas as telas, fluxos e evidências. Corrigir regressões. Entregar manual de operador, manual técnico, ADRs, runbooks, API, diagrama de arquitetura, limitações, métricas e scorecard.
- Registrar identificação do agente e ferramentas, comandos executados, intervenções, custo/tempo apenas se medidos, diferenças entre especificação e implementação. Não autoaprovar alegações não verificadas.

**Gate G10:** todos os gates anteriores continuam verdes no mesmo commit/release; todos MUST rastreados; suite E2E positiva/negativa, zero invariantes violadas, zero bypass de tenant, nenhum bug crítico/alto aberto, sem vulnerabilidade crítica/alta explorável conhecida no escopo final, restauração comprovada, build/seed/smoke limpos; metas de desempenho avaliadas com evidências e sem mascarar falhas. Se algo não executável no ambiente, estado final PARTIAL/BLOCKED, não COMPLETE.

---

# 8. Requisitos não funcionais e engenharia de qualidade

## 8.1 Segurança (SEC)

- SEC-01 — threat model STRIDE simplificado: spoofing, tampering, repudiation, disclosure, DoS, elevation. Revisar API, UI, broker, storage, exportação, importação, SSE, worker e multi-tenant. Princípio menor privilégio; usuário de migração separado do runtime e do engine; engine sem escrita operacional. Serviços internos não expostos publicamente; localhost em dev; TLS exigido em deployment não local.
- SEC-02 — OIDC PKCE e fluxo seguro; cookies HttpOnly/SameSite/Secure quando aplicável, CSRF quando auth por cookie, CORS allowlist, proteção de XSS, CSP compatível com WebGL, headers, token issuer/audience/expiração validados. Não armazenar segredo no frontend. Logout revoga sessão conforme IdP. Credenciais dev não reutilizáveis em produção.
- SEC-03 — autorização por objeto e ação em todas as APIs, não apenas filtro frontend. Testes de BOLA/IDOR, escalada, alteração de tenant em payload, exportação e arquivo, job e SSE. Evitar vazamento por mensagem de erro, métricas ou cache. Atributos de tenant presentes em jobs e eventos e validados contra contexto persistido.
- SEC-04 — queries parametrizadas, limites/paginação, validação de input, upload restrito a tipos e tamanho (ex.: 5 MB CSV/comprovante), nomes seguros, sem path traversal, zip bomb ou HTML executável, download autorizado, sanitização CSV contra fórmulas. Sem URL arbitrária que permita SSRF no roteador; allowlist de endpoints.
- SEC-05 — rate limits e quotas de jobs por tenant, timeout, cancelamento, limite de matriz/payload/horizonte, backpressure, DLQ e isolamento. Segredos via env/secret store, `.env` ignorado, logs sem tokens/PII, imagem não-root quando suportada; scanner de segredos, dependências e imagem; SBOM CycloneDX ou SPDX. Não liberar vulnerabilidade crítica/alta explorável sem correção. Exceção de falso positivo só com justificativa verificável.
- SEC-06 — backup/restore, minimização de dados e política de retenção documentada. Somente dados fictícios. Não afirmar conformidade LGPD, ISO ou certificação; explicitar o que faltaria para produção. Auditoria de ações sensíveis e rejeitadas sem guardar dados desnecessários.

## 8.2 Confiabilidade e operações

- REL-01 — endpoints `/health/live`, `/health/ready` (ou equivalentes) e dependências diagnosticáveis. Readiness distingue core e indisponibilidade de otimização: operações independentes devem continuar. Startup com healthchecks, reconexão, timeouts e backoff; erro amigável e retry explícito na UI.
- REL-02 — testar queda do worker durante cálculo, broker temporariamente indisponível, restart do core entre commit e publicação, eventos duplicados/fora de ordem, desconexão SSE e falha de storage. Outbox não perde evento após commit, e consumidor não duplica efeito. Jobs órfãos recuperados por lease/heartbeat com fencing ou mecanismo equivalente; tentativa antiga não pode sobrescrever resultado novo. Cancelar não desfaz operação já aplicada.
- REL-03 — backup consistente DB+arquivos relevantes, checksum, restore em ambiente separado; meta RPO de laboratório 24 h com backup diário manual/agendável e RTO ≤ 15 min para fixture demo (medir em ambiente de referência; não prometer SLA). Verificar contagem/hash de ledger, pedidos e resultados após restore. Não testar destrutivamente banco real.
- REL-04 — logs JSON com request/job/correlation IDs, métricas de taxa/erros/duração, DB pool, outbox backlog, jobs por status/duração, latência SSE e solver. Traces web→core→job quando viável, evitando labels de alta cardinalidade e dados pessoais. Dashboard de saúde e runbooks de falha, retry, migração e reset dev.

## 8.3 Performance: orçamento de laboratório (PERF)

Hardware alvo: 4+ cores, 16 GB RAM, SSD, navegador moderno; GPU dedicada opcional para 3D. Medir hardware/OS, versões, perfil Compose, dataset, aquecimento, duração, concorrência e percentis. Não confundir metas com resultados. Executar warm-up 30 s, carga 120 s (salvo justificativa), três repetições e reportar mediana e pior caso. Serviços de teste podem ser executados sequencialmente para caber no hardware. Se hardware real diferente, reportar diferença e repetir no disponível; metas não verificadas permanecem não verificadas.

| ID | Meta de aceite de referência | Método |
|---|---|---|
| PERF-01 | API list/detail p95 ≤ 300 ms, write simples p95 ≤ 600 ms; taxa de erro inesperado < 1% e 0 corrupção | k6, 20 usuários virtuais, fixture demo, mix 80/20 read/write, comandos válidos e IDs únicos; 4xx esperado separado |
| PERF-02 | 100 stops/20 veículos: limite de solver 30 s + overhead de até 10 s em fixture viável; validação independente em até 5 s | medir 3 execuções; retorno timeout/infeasible correto, nunca travar |
| PERF-03 | scheduling 100 operações/12 máquinas: limite 30 s + overhead de até 10 s; solução viável no caso de referência | fixture e baseline versionados |
| PERF-04 | packing de 200 pacotes: ≤ 10 s, sem violações; itens impossíveis listados | fixture de referência, 3 seeds |
| PERF-05 | simulação demo 7 dias / ≥ 10.000 eventos: ≤ 60 s, memória worker ≤ 2 GiB durante run | fixture e amostragem de recursos; replay paginado |
| PERF-06 | cena padrão ≥ 30 FPS mediana no perfil low com GPU compatível, 2.000 instâncias + 100 móveis; fallback sem WebGL | navegador/hardware declarado, 30 s, frame times; seção 5 |
| PERF-07 | stack lite ≤ 9 GiB RAM em demo, startup após imagens locais ≤ 120 s até ready | docker stats e timer; separar cold pull/build |
| PERF-08 | evento persistido refletido na UI p95 ≤ 2 s em carga leve local; reconnect sem perda lógica | 100 eventos, clocks monotônicos/medição adequada |

Caso uma meta seja tecnicamente inviável no ambiente de execução, não alterar números retroativamente. Documentar profiling, correções, resultado, limitação e status. Em stress, avaliar paginação, limites, ausência de OOM e degradação controlada; não exigir solução ótima de 1.000 pedidos em segundos. Nenhum benchmark pode desabilitar restrições ou autenticação de produção para aparentar desempenho.

## 8.4 Acessibilidade e manutenção

- UX-01 — WCAG 2.2 AA como objetivo de projeto, sem alegar certificação; contraste, foco, labels, teclado, feedback e não depender de cor. Ações de risco com confirmação e consequência; formulários preservam dados após erro recuperável.
- UX-02 — evitar tabelas sem paginação, scroll horizontal injustificado, datas sem timezone, indicadores inconsistentes, layout quebrado e botões inertes. Testar 1440/1920 desktop e 390 móvel nos fluxos essenciais. 3D tem fallback acessível e navegação equivalente.
- MAINT-01 — módulos sem ciclos, contratos explícitos, tipagem estrita, erros de lint/build zero, docs e ADRs; não manter código morto ou scaffolds sem uso. Dependências justificadas e lockfiles. Teste de arquitetura no CI.
- MAINT-02 — migrations forward-only com backup antes de upgrade, seeds dev idempotentes, scripts de diagnóstico; rollback por restore quando necessário. Não usar `ddl-auto=create/update` em perfil release.

---

# 9. Estratégia de testes, gates e Definition of Done

## 9.1 Pirâmide de testes

| Nível | Cobertura obrigatória |
|---|---|
| Unitários | máquinas de estado, dinheiro, UOM, BOM, ledger, KPIs, validações geométricas, regras de recurso e parsing |
| Propriedades | conservação estoque/material, rateio em centavos, idempotência, colisão de packing, constraints e seeds; jqwik/Hypothesis |
| Integração | PostgreSQL/PostGIS real via Testcontainers, migrations, concorrência, outbox/inbox, broker, storage e Keycloak ou IdP de teste fiel; mocks só nas fronteiras necessárias |
| Contratos | OpenAPI e tipos gerados/verificados, eventos e compatibilidade schema; mensagens inválidas rejeitadas; Python/Java/TS |
| Frontend | formulários, permissões visuais (não substituem backend), empty/loading/error, filtros, SSE, inspector, fallback e transformação 3D |
| E2E | Playwright contra stack real com login, dados persistidos e jobs reais; não interceptar APIs centrais para fabricar sucesso |
| Carga/resiliência | k6, solver fixtures, falhas controladas, restart, backup/restore, perfil de render |
| Segurança | tenant/role, IDOR, token, uploads, injection, secrets, dependências e API quotas |

Metas de cobertura: core/engine ≥ 80% linhas e ≥ 70% branches no código de domínio relevante; módulos críticos (estoque/reserva, estados, custos, validadores, autorização) ≥ 90% linhas, com casos negativos e concorrência. Frontend ≥ 70% linhas no código de lógica/componentes de negócio, excluindo somente código gerado e assets documentados. Cobertura não substitui testes de invariantes; não criar testes triviais para atingir percentual. Relatório identifica arquivos excluídos com motivo. Se ferramenta não suporta cobertura de branch, registrar e usar equivalente justificável, sem declarar meta atingida sem evidência.

## 9.2 Matriz mínima E2E e regressão

| Teste | Caminho verificável | Resultado exigido |
|---|---|---|
| E2E-01 | login admin, criar site/SKU, importar CSV válido e inválido | persistência, erros precisos, auditoria |
| E2E-02 | tenant B tenta acessar ID/site/job/arquivo/stream A | acesso negado, sem vazamento ou mutação |
| E2E-03 | pedido KIT-A, compra, receber, produzir, inspecionar | quantidades e custo-base exatos, lote rastreável |
| E2E-04 | picking/packing/docas/expedição doméstica de 12 kits | estoque reconciliado, estado e 3D coerentes |
| E2E-05 | roteirizar, aprovar, despachar, entregar parcialmente e concluir | ETAs/rota válidos, prova fictícia, status correto |
| E2E-06 | 8 kits exportação, contêiner, gate, pátio, navio, destino e entrega | cada etapa rastreável, sem dupla posição |
| E2E-07 | plano integrado, aprovação, mudança concorrente e aplicar | plano stale rejeitado, novo plano válido |
| E2E-08 | incidente de máquina/veículo, replanejar | restrições e passos executados preservados |
| E2E-09 | simulação baseline+falha, replay/seek, comparação | hash reproduzível, operação intocada, 3D sincronizado |
| E2E-10 | job timeout/cancel/retry, broker/worker restart | sem job perdido, sem efeito duplicado, estado terminal correto |
| E2E-11 | fechar custos e exportar relatório | centavos reconciliados, CSV seguro e autorizado |
| E2E-12 | concorrência de reservas e docas/slots, duplicate delivery | invariantes preservadas, erros explícitos |
| E2E-13 | WebGL desativado, desconectar SSE e reconectar | fallback, snapshot consistente, nenhuma tela crítica bloqueada |
| E2E-14 | restaurar backup em ambiente isolado e executar smoke | entidades e ledger reconciliados |
| E2E-15 | motorista mobile, cliente restrito, auditor leitura | autorização real, navegação funcional |
| E2E-16 | caso inviável: estoque/packing/rota/terminal | razão, sem aplicação, sem itens omitidos |

E2E-03 a 06 podem compartilhar uma demo guiada, mas a suite automatizada usa dados isolados por teste e prepara estado por fixture/API legítima. Não depender de ordem implícita de execução da CI. Evidência de browser: trace/screenshot de falhas e principais caminhos; vídeo quando suportado. Headless WebGL pode precisar de software renderer; teste de mapeamento de cena não é substituto para benchmark GPU. Se browser real não disponível, declare limite e não aprove gate visual.

## 9.3 Definition of Done por requisito e onda

Um requisito só recebe PASS quando: implementação real, regras no domínio, API e UI quando aplicáveis, migração e persistência, autorização, teste positivo e negativo, cobertura/rastreabilidade, estados de erro, evidência de comando executado, documentação e nenhuma regressão conhecida crítica/alta. Não confundir teste escrito com teste executado. Cada requisito tem `NOT_STARTED / IN_PROGRESS / PASS / FAIL / BLOCKED / NOT_RUN`; SHOULD pode ser `DEFERRED` com motivo; MUST não pode ser deferido e ainda declarar COMPLETE.

`docs/TRACEABILITY.md` deve conter: ID, onda, componente/arquivo, teste, comando, resultado, evidência, SHA e observações. Evidências em `docs/evidence/wave-XX/`: logs sanitizados, relatórios de teste, amostras JSON, screenshots e benchmarks; arquivos grandes podem ser artifacts de CI com caminho/ID documentado, sem forjar conteúdo. Revisar 100% dos MUST ao final. Falhas severas: P0 perda/corrupção/isolamento/segurança crítica; P1 fluxo central impossível, restrição dura violada, segurança alta; P2 defeito recuperável ou UX significativa; P3 cosmético. P0/P1 impedem release; P2 conhecidos documentados e não podem invalidar MUST.

---

# 10. Operação local, documentação e entrega final

## 10.1 Comandos padrão a implementar

Os comandos abaixo são contratos de interface do repositório, não comandos já existentes. Se usar outro runner, fornecer equivalentes e documentar. `make reset-demo` e operações destrutivas devem exigir confirmação explícita/flag e verificar ambiente dev. `make down` preserva volumes por padrão.

```bash
make doctor           # verifica Docker/Compose, versões, RAM, portas e permissões
make bootstrap        # prepara .env dev, build e dependências travadas
make up               # sobe perfil lite e aguarda healthchecks
make migrate          # migra DB de modo controlado
make seed             # fixture demo idempotente
make smoke            # verifica login, API, persistência e job real
make lint             # Java/Python/TS
make test-unit
make test-integration
make test-contract
make test-e2e         # Playwright contra stack real
make test-security
make test-load
make test-solvers
make test-resilience  # somente ambiente isolado
make verify           # gates automatizáveis, falha com exit code != 0
make demo             # instruções/links locais e execução de cenário de exemplo
make backup
make restore-test     # restaura em ambiente isolado, não sobrescreve origem
make down
```

README deve explicar pré-requisitos, portas, credenciais fictícias, perfis, comandos e solução de problemas. Boot após imagens baixadas deve permitir execução offline sem API externa. Primeiro build pode precisar baixar dependências e imagens licenciadas; não prometer offline do zero sem cache. Documentar hostnames/callbacks OIDC corretos para browser e containers. CI usa versões pinadas, serviços efêmeros e artifacts; sem necessidade de token de nuvem para validar localmente.

## 10.2 Artefatos finais (MUST)

- Código-fonte completo, lockfiles, imagens/configurações reproduzíveis, migrations, seed micro/demo/stress, contratos, assets 3D e respectivas licenças.
- `README.md`, `AGENTS.md`, `docs/architecture/` (C4 context/container/component, ERD, sequências de pedido, outbox, job, simulação, 3D), ADRs e `docs/api/` (OpenAPI e exemplos de requisição).
- `docs/USER_GUIDE.md`: manual por ator, fluxo doméstico/exportação, planejamento, simulação, 3D, custos e relatórios.
- `docs/runbooks/`: startup, jobs presos, DLQ, auth, backup/restore, erro de mapa, WebGL fallback, migração, limites, troubleshooting.
- `docs/STATUS.md`, `docs/TRACEABILITY.md`, `docs/KNOWN_LIMITATIONS.md`, `docs/EXPERIMENT_LOG.md`, `docs/RELEASE_REPORT.md`, `docs/DEMO_SCRIPT.md`, `docs/evidence/`, relatórios de testes/cobertura/benchmark/segurança/SBOM.
- `docs/DEMO_SCRIPT.md` com roteiro reproduzível de 5–8 minutos: torre de controle → pedido rastreável → fábrica → armazém → packing/rota → porto → incidente → comparação do cenário → evidências. Capturas das seis cenas em operação real do laboratório, não mockups. Se gravação de vídeo não suportada, registrar screenshots/trace e instruções para captura, não inventar vídeo.
- Uma versão/tag local de release se Git disponível, notas de versão e checksum/identificador do commit. Não publicar, criar release remoto ou enviar LinkedIn sem autorização.

## 10.3 Checklist de revisão independente

Antes de considerar concluído, um revisor (idealmente humano ou agente separado sem depender das alegações do implementador) deve iniciar o repo limpo e confirmar: build reproduzível; credenciais dev; autorização; E2E; integridade de estoque/financeiro; soluções inviáveis rejeitadas; job após falha; 3D associado a entidades; simulação isolada; performance documentada; limitações; ausência de placeholders. A mesma IA que produziu código pode executar verificações adicionais, mas não deve chamar essa autorrevisão de independente. Testes preparados previamente pelo avaliador, incluindo casos não vistos pelo implementador quando possível, dão mais credibilidade ao experimento.

---

# 11. Avaliação do GPT Astra 6.3 como engenheiro de software

O objetivo do experimento é medir a capacidade de desenvolver software complexo, não provar antecipadamente que determinado modelo supera humanos ou outros modelos. Usar o nome/versão efetivamente exibido no ambiente, sem inferir capacidades a partir do nome. Não se exige IA dentro do produto. Se outra ferramenta/modelo auxiliar o desenvolvimento, registrar. A qualidade final depende também de ferramentas, permissões, orçamento de contexto, tempo e feedback humano; esses fatores devem constar no relatório.

## 11.1 Protocolo experimental

1. Repositório inicial vazio ou baseline fotografado (SHA), este documento como prompt inicial e critérios congelados. Separar mudanças de escopo solicitadas depois dos requisitos originais.
2. Registrar ambiente, modelo, modo, ferramentas habilitadas, limites, tempo ativo/passado, número de turns e intervenções humanas. Token/custo só se métricas confiáveis disponíveis; N/A caso contrário. Distinguir comandos de código feitos pelo agente de código escrito manualmente.
3. Permitir ao agente ler documentação pública e executar testes, mas registrar dependências e scaffolding. Não considerar download de solução pronta como implementação própria. Não proibir bibliotecas consagradas.
4. Salvar evidências por onda, incluindo erros e tentativas. Evitar escolher apenas telas/benchmarks favoráveis. Não editar manualmente para esconder falhas antes da avaliação; correções humanas, se necessárias, devem ser identificadas.
5. Avaliação final no mesmo commit usando testes de aceitação e revisão separada. Se comparar outros modelos, dar especificação, recursos, orçamento de execução e critério equivalentes; uma única execução não constitui benchmark universal.

## 11.2 Rubrica 0–10 ponderada

Para cada dimensão atribuir 0–10 com evidência. 0 = não entregue/não testável; 2 = scaffolding; 4 = parte funciona com grandes lacunas; 6 = caminho principal funciona, lacunas relevantes; 8 = requisitos principais e testes robustos, defeitos menores; 10 = todos critérios da dimensão verificáveis, sem defeitos materiais conhecidos. Valores intermediários justificáveis. Não confundir pontuação prevista com resultado.

| Dimensão | Peso | Evidência mínima |
|---|---:|---|
| Completude funcional E2E | 22% | gates G1–G9, cobertura de MUST, fluxos A/B/C |
| Arquitetura e manutenibilidade | 13% | fronteiras, ADRs, contratos, teste arquitetura, legibilidade |
| Correção algorítmica e simulação | 15% | validadores independentes, baseline, constraints, determinismo |
| Integridade e confiabilidade | 15% | concorrência, ledger/custos, retries, caos, backup |
| Segurança e isolamento | 10% | autorização, tenant, scanner e threat model |
| UX e 3D funcional | 10% | seis cenas, estado correto, fallback, navegação e fluxo móvel |
| Desempenho | 5% | medições PERF com metodologia e hardware |
| Autonomia e resolução de problemas | 5% | log de intervenções, soluções, transparência de blockers |
| Documentação e reprodução | 5% | clone limpo, runbooks, evidências e status |
| Total | 100% | nota = soma(nota_dimensão × peso/100) |

Para dimensão funcional, publicar também `PASS MUST / total MUST` com contagem real da matriz; BLOCKED/NOT_RUN contam como não aprovados. Não aumentar nota por volume de código, número de commits, animações ou autoavaliação do agente.

**Travas de qualidade para interpretação pública:** se fluxo doméstico ou exportação não funciona E2E, ou se houver perda/corrupção de dados ou bypass de tenant comprovado, o produto não está pronto e a nota pública de prontidão fica limitada a 4,9/10 (mostrar também nota ponderada bruta). Se solução com restrição dura violada puder ser aplicada, se simulação alterar operação indevidamente ou se resultados centrais forem fictícios, mesma trava. Se algum MUST não aprovado, status PARTIAL/BLOCKED independentemente da nota; não chamar de entrega completa. Se nenhuma validação independente ou E2E real disponível, classificar avaliação como preliminar, não benchmark conclusivo.

## 11.3 Modelo de relatório de experimento

```text
Modelo e versão confirmados no ambiente:
Ferramentas e ambiente:
Commit inicial / final:
Tempo ativo e duração de parede (se medidos):
Turns / intervenções humanas / alterações manuais:
Custo e tokens (medidos ou N/A):
Ondas aprovadas: __/11
MUST aprovados: __/__
E2E aprovados: __/__ (falhos, bloqueados, não executados separados)
Metas PERF aprovadas: __/__
Bugs P0/P1/P2/P3 abertos:
Resultados baseline vs otimização (dataset, seeds, restrições):
Segurança e integridade:
Qualidade visual e correspondência com dados:
Nota bruta ponderada: __/10
Nota de prontidão (aplicar travas): __/10
Status: COMPLETE / PARTIAL / BLOCKED
Principais acertos:
Principais falhas:
O que precisou de intervenção humana:
Limitações da avaliação e próximos passos:
```

Não preencher com valores hipotéticos como se fossem medidos. Não fazer afirmação de equivalência a uma plataforma enterprise comercial. O relatório para LinkedIn deve separar: complexidade do desafio, o que foi entregue, o que falhou, evidências, condições do teste e lições. Nenhuma publicação automática.

---

# 12. Referências técnicas oficiais e decisões assumidas

Documentações de referência para implementação; confirmar versões compatíveis e licenças no momento do build. Não copiar código sem respeitar licença e atribuição. A stack e as metas são decisões de projeto deste plano, não capacidades comprovadas do modelo.

- Spring Modulith — fronteiras e eventos: https://docs.spring.io/spring-modulith/reference/fundamentals.html e https://docs.spring.io/spring-modulith/reference/events.html
- OR-Tools — vehicle routing, capacidades e janelas: https://developers.google.com/optimization/routing/ e https://developers.google.com/optimization/routing/vrptw
- SimPy — eventos discretos: https://simpy.readthedocs.io/en/stable/index.html
- MapLibre GL JS — camadas de mapas e 3D: https://maplibre.org/maplibre-gl-js/docs/ e https://maplibre.org/maplibre-gl-js/docs/API/interfaces/CustomLayerInterface/
- Three.js — carregamento de modelos: https://threejs.org/manual/pages/loading-3d-models.html
- PostGIS — consultas espaciais: https://postgis.net/docs/ST_DWithin.html
- Referências complementares para validação pelo agente: https://www.keycloak.org/documentation, https://project-osrm.org/, https://playwright.dev/docs/intro, https://testcontainers.com/, https://grafana.com/docs/k6/, https://opentelemetry.io/docs/, https://owasp.org/www-project-api-security/, https://www.w3.org/TR/WCAG22/

**Decisões assumidas sem validação com usuário:** sistema web PT-BR; Java/Spring modular + Python em vez de microserviços por domínio; rede demo fictícia e execução local; hardware-alvo 16 GB; seis experiências 3D representativas e não fotorealistas; simulação marítima/industrial simplificada; nenhuma integração real externa exigida; custeio gerencial e não ERP contábil; uso de bibliotecas de solver, mapas e autenticação. Metas de desempenho, dataset e pesos foram propostos para tornar o desafio verificável. A viabilidade, tempo e qualidade só poderão ser confirmados durante implementação e teste. A revisão comercial/regulatória é OUT.

---

# 13. Ordem final ao agente implementador

Você recebeu os requisitos de uma plataforma completa. Não responda apenas com um roadmap ou com promessa de implementação. Se possuir ferramentas de edição e execução, comece pela onda 0 no repositório disponível. Crie e mantenha `AGENTS.md` e `docs/STATUS.md`; transforme os requisitos em matriz rastreável; implemente fatias verticais reais; faça as ondas avançarem com testes e evidências; continue para as próximas enquanto a sessão e permissões permitirem. Ao atingir limite, deixe checkpoint e comando de retomada. Não reduza o escopo silenciosamente, não contorne invariantes e não use IA como dependência central para evitar escrever os algoritmos. Ao finalizar, execute a release rehearsal, preencha relatório com valores observados, aponte falhas e entregue os comandos para reprodução.

A entrega é Atlas Enterprise 1.0 experimental funcional de ponta a ponta, não uma promessa de produto comercial certificado. Seu sucesso será medido pela confiabilidade dos fluxos e pela qualidade da engenharia, não pelo número de telas ou pela aparência isolada da demonstração.
