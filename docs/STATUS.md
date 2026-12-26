# Atlas Enterprise · Aceite parcial

Em 26/12/2026 foi reaberta a **Onda 3D-01**. A matriz conserva a auditoria G3D-00 e exige nova verificação das ondas 01 a 18. O parecer de aprovação integral de 86c7cf2d foi retirado. O histórico da base registra G10 parcial.

A V70, o Core e o Web foram atualizados em laboratório separado para corrigir acesso por unidade, perda de atualizações na reconexão e a origem dos indicadores do teatro. Não assumir que a instalação padrão contém as correções. Consultar o [checkpoint](3d/EXECUTION_STATE.md), [matriz por requisito](3d/TRACEABILITY.md), [revalidação](evidence/3d-01/revalidation.md) e [parecer parcial](3d/RELEASE_REPORT.md).

---

## Histórico Base — Release 1.0 Lab (G0–G9 PASS · G10 Rehearsal PASS)

Em 25/12/2026, o **ensaio unificado de release G10 em clone limpo (`scripts/accept-g10`) passou em `51ea0fa` (exit 0, 4m45s)**. A [matriz](TRACEABILITY.md) registra **10/11 gates PASS (G0–G9)** + **G10 PARTIAL** (rehearsal PASS, com `PERF-06` em GPU dedicada classificado `BLOCKED` pela ausência de GPU no host headless e itens históricos `IN_PROGRESS` de Ondas 1–3 documentados honestamente em [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)). Todas as Ondas 4, 5, 6, 7, 8, 9 e 10 (68/68 requisitos funcionais/transversais das Ondas 4–10), todos os 10 cenários `S00`–`S09` e 7/8 metas `PERF` estão **PASS**. Ver [Relatório Técnico Final](RELEASE_REPORT.md).

## Histórico de implementação

Base cead8b6, main. G0 PASS em 924316c, regressão no [clone f530bb3](evidence/wave-01/ci-f530bb3.txt), scripts/ci (0). [Ambiente](evidence/wave-00/initial.txt), [versões](architecture/dependencies.md). [G1 PASS](evidence/wave-01/gate-bb7c74c.txt) no recorte de aceite da seção 7, bb7c74c, scripts/browser e scripts/integration (0). [G2 PASS](evidence/wave-02/ci-b2e0781.txt) em b2e0781, scripts/accept-g2 (0). [G3 PASS](evidence/wave-03/production-118755e.txt) em 118755e, scripts/accept-production (0). [G4 PASS](evidence/wave-04/g4-57f2c38.txt) em 57f2c38, scripts/accept-warehouse (0). [G5 PASS em e37369b](evidence/wave-05/g5.md). G6–G10 sem aceite. Sem deploy.

V1–V8 aplicadas. 50 reservas, 10 aceites, 40 conflitos. 33 posições sem divergência. Leitura, gravação, exportação, arquivo, job e stream isolados nos casos de teste. [Propriedades do ledger](evidence/wave-01/ledger-properties.txt), scripts/test-ledger (0), 115 casos. [Renovação e expiração OIDC](evidence/wave-01/session.txt), scripts/browser -g IAM-01 (0). Aprovação do gate não certifica cobertura global, outros papéis, eventos ou domínio de produção. Consulte [matriz](TRACEABILITY.md) e [limites](KNOWN_LIMITATIONS.md).

A regressão [8a4108b](evidence/wave-01/ci-8a4108b.txt) confirmou reinício, arquivo e job na V8. Na pilha lite V9 e V10 aplicadas, [pedidos e broker](evidence/wave-02/orders-c4aff06.txt) em c4aff06, ADR 014. [Pedido parcial](evidence/wave-02/order-partial.png) e [portal](evidence/wave-02/order-portal.png).

V11–V13 aplicadas. Compras, custos, demanda, atrasos e riscos por SKU descritos nas ADRs 015 e 016. O aceite do G2 usou um clone limpo. Os pedidos de 12 e 8 kits ficaram com faltas explícitas e o cancelamento do terceiro liberou três componentes. As quatro verificações após recriação preservaram o histórico, valores e movimentos. Nove documentos, 70 unidades líquidas e 39.000 centavos no conjunto de testes. [Falhas e correções](EXPERIMENT_LOG.md). A aprovação do gate cobre somente os critérios da seção 7.

Retomar em main com git status, make doctor smoke e make verify. Caso a pilha esteja parada, make up seed. Em clone novo, make bootstrap antes. Para realm dev antigo usar scripts/upgrade-realm. Para reproduzir G2 executar timeout 1200 scripts/accept-g2 em clone novo sem .env ou .local. V14 aplicada e [lista de materiais](evidence/wave-03/materials-fa7fbfc.txt) validada em fa7fbfc. [ADR 017](adr/017-materials.md). MFG-01 segue em execução. V15 aplicada. [MRP](evidence/wave-03/mrp-fea4ef6.txt) em fea4ef6, [ADR 018](adr/018-mrp.md). V16 aplicada. [Compras por MRP](evidence/wave-03/needs-778c6ec.txt) em 778c6ec, [ADR 019](adr/019-material-purchasing.md). V17 aplicada. [Programação da fábrica](evidence/wave-03/factory-acf0038.txt) em acf0038, [Gantt](evidence/wave-03/factory-gantt.png), ADRs 020 e 021. PERF-03 em 33a764c. V18 aplicada, [liberação de produção](evidence/wave-03/release-25cf359.txt) em 25cf359, ADR 022.

[Regressão do clone V17](evidence/wave-03/ci-acf0038.txt), scripts/ci (0). V19 aplicada. [Apontamentos e inspeção](evidence/wave-03/execution-23bc66d.txt) em 23bc66d, [ADR 023](adr/023-production-execution.md). [KIT-A em clone limpo](evidence/wave-03/production-1826f5c.txt) em 1826f5c com timeout 900 scripts/accept-production (0). O ensaio cobre compras, consumo, custo padrão, quarentena, aprovação, reservas e reinício. G3 segue em validação.

V20 aplicada na pilha lite. [Aceite do KIT-A, Gantt, fábrica 3D e indicadores](evidence/wave-03/production-b3d0fec.txt) em b3d0fec, scripts/accept-production (0), ADRs 024 e 025. V21 exercitada em ambiente isolado com retrabalho e descarte, ADR 026. Em 1ef3c44 foram incluídas verificações da atualização dos totais na cena. [Regressão V21](evidence/wave-03/quality-1ef3c44.txt) com make doctor smoke verify test-resilience (0). V22 aplicada na lite, [ADR 027](adr/027-factory-replanning.md). O [aceite G3](evidence/wave-03/production-118755e.txt) em clone limpo conferiu compras, consumo, quarentena, alocações, indicadores, replanejamento, histórico e reinício. A aprovação cobre a seção 7. [PERF-08](evidence/wave-03/factory-latency-0151778.json) medido com uma máquina, três séries de 100 eventos.

Retomada da Onda 4 em WMS-01. Antes da V23 foi feito backup local. Preservar os saldos e as reservas anteriores. Rodar git status, make doctor smoke e conferir a matriz antes de avançar. Para reproduzir G3 usar timeout 900 scripts/accept-production em clone limpo.

V23 aplicada na lite. [WMS-01](evidence/wave-04/layout-9d45d4b.txt) em 9d45d4b, [ADR 028](adr/028-warehouse.md). Em Estoque, selecionar uma fábrica ou CD e abrir Planta do armazém. Testes de capacidade, edição e eventos executados. Próximo incremento em WMS-02. Conferir o resultado da regressão em .local/ci-9d45d4b.exit. G4 ainda sem aceite integrado.

V24 aplicada. [WMS-02](evidence/wave-04/putaway-aacbbec.txt) em aacbbec, [ADR 029](adr/029-putaway.md). Para operar, abrir Endereçar recebimentos na planta da unidade. Seguir com TWIN-03 e depois WMS-03 e ALG-06. Os percursos de coleta, packing, docas e G4 continuam pendentes.

[TWIN-03](evidence/wave-04/twin-90888a5.txt) em 90888a5, [armazém 3D](evidence/wave-04/warehouse-3d.png) e ADR 030. Conferidos clique, evento, estoque, recarga, perda de contexto e início sem WebGL. Faltam as movimentações de picking. Próxima dependência em ALG-06 e WMS-03.

V25 aplicada, [ALG-06](evidence/wave-04/picking-8248a5f.txt) em 8248a5f. O planejamento por reserva compara percursos e desenha a proposta em duas vistas, ADR 031. Próximo passo em WMS-03 com execução da coleta e divergência. [Regressão 9d45d4b](evidence/wave-04/ci-9d45d4b.txt) concluída com código 0. Verificar .local/ci-1290a8e.exit.

V26 aplicada. [WMS-03](evidence/wave-04/execution-d03734d.txt) em d03734d, [conferência](evidence/wave-04/pick-execution.png), [aprovação](evidence/wave-04/short-pick.png) e [ADR 032](adr/032-pick-execution.md). Na planta, abrir Planejar separação por reserva e selecionar o cálculo viável. [Clone V24](evidence/wave-04/ci-1290a8e.txt) concluído com código 0. Seguir em TWIN-03 e WMS-04. G4 continua NOT_RUN.

[TWIN-03](evidence/wave-04/travel-17d499a.txt) em 17d499a, [prévia do trajeto](evidence/wave-04/travel-17d499a.png). Ver trajeto na separação e abrir 3D. A reprodução é ilustrativa. A coleta real atualiza as posições pelos eventos de inventário. Próximo incremento em WMS-04. Conferir .local/ci-17d499a.exit. G4 permanece em aberto.

V27 aplicada. [WMS-04](evidence/wave-04/packing-398fe03.txt) em 398fe03 e [ADR 033](adr/033-handling-units.md). Abrir Embalagem e etiquetas na planta. O ensaio de 12 unidades de dois SKUs é independente do futuro aceite de 12 kits de G4. Prosseguir em WMS-05 com preparação nas docas. A baixa de despacho exige a verificação de carga de G5. Conferir o clone 17d499a.

V28 aplicada. [Docas em dccf8e5](evidence/wave-04/docks-dccf8e5.txt), [ADR 034](adr/034-dock-preparation.md). Abrir Docas e fila de carregamento na planta. [Clone 17d499a](evidence/wave-04/ci-17d499a.txt) concluído (0). Preparação mantém reserva e saldo. A baixa única aguarda a validação da carga na Onda 5. Próximos passos em WMS-06 e aceite isolado de G4.

[WMS-06 em 8347fcc](evidence/wave-04/metrics-8347fcc.txt) e [ADR 035](adr/035-warehouse-report.md). Indicadores do armazém disponíveis na planta. [Roteiro de operação](runbooks/warehouse.md).

G4 aprovado no recorte da seção 7. Em clone novo executar `timeout 1200 scripts/accept-warehouse`. [Amostra de KIT-A](evidence/wave-04/g4-57f2c38.json) e [pré-expedição em 3D](evidence/wave-04/g4-57f2c38.png). A preparação na doca preservou o estado ALLOCATED e as reservas de 12 e 8 kits após o reinício. G4 não inclui despacho, entrega nem o E2E-04 completo.

V29 aplicada. [TMS-01](evidence/wave-05/fleet-428ad53.txt) em 428ad53, `timeout 900 scripts/accept-fleet` (0) em clone limpo. Em Transporte, selecionar uma base e consultar a disponibilidade atual ou contínua de veículos e motoristas. [ADR 036](adr/036-fleet.md). Em realm dev antigo usar `scripts/upgrade-realm` e `make seed` se faltar a conta de transporte. Backup pré-V29 guardado localmente.

Em 16c8fce, [matriz de vias sintéticas micro](evidence/wave-05/roads-16c8fce.txt) no engine, [ADR 037](adr/037-road-matrix.md). `make lint test-unit test-contract` (0). TMS-03 e ALG-04 parciais, G5 NOT_RUN. Sem despacho ou entrega.

V30 aplicada em lite. Em a0bc06c, [consolidação](evidence/wave-05/loads-a0bc06c.png) com exclusividade e invalidação, VRPTW e packing no engine. [Oito fluxos e verificação geral](evidence/wave-05/transport-a0bc06c.txt) (0), [PERF-02 e PERF-04](evidence/wave-05/performance-a0bc06c.json) (0). ADRs 038 e 039. Retomada com `make up doctor smoke` (0). Próxima etapa em G5, ligar ALG-05 ao rascunho pelo outbox, validar e visualizar o resultado. A baixa de WMS-05 aguarda a viagem aprovada.

V31 aplicada. [Cálculo de carga no Core em a87edd7](evidence/wave-05/cargo-a87edd7.txt), [ADR 040](adr/040-cargo-jobs.md). Última repetição de TMS-02, integração e contratos (0). Retomar por `git status -sb` e `make doctor smoke`. Próximo passo em TWIN-04, comparar a cena e a tabela com os resultados armazenados. G5 NOT_RUN.

Em 8b41476, [Estúdio de carga](runbooks/cargo.md), [desktop](evidence/wave-05/cargo-8b41476.png) e [390 px](evidence/wave-05/cargo-mobile-8b41476.png). [Smoke, oito casos e integração](evidence/wave-05/studio-8b41476.txt) (0). Verificar o ensaio isolado com ATLAS_CARGO_GATE=1 em b27004f. TMS-03 ainda requer ligação aos recursos reais do Core. Não há aprovação de viagem ou despacho.

[Clone b27004f](evidence/wave-05/kit-b27004f.txt) concluído (0), inclusive recriação dos serviços. [Parcial](evidence/wave-05/kit-partial-b27004f.png), [completa](evidence/wave-05/kit-full-b27004f.png) e [matrizes de 12 kits](evidence/wave-05/kit-b27004f.json). Cálculo físico preservado sem baixa. Em c99c16c, [contratos de rota e validação no Core](evidence/wave-05/routing-c99c16c.txt) (0), [ADR 041](adr/041-route-geometry.md). Próximo passo em TMS-03, criar o pedido operacional com janelas de doca e de destino, turno, recursos e grafo versionado e conectá-lo ao motor. G5 continua NOT_RUN.

TWIN-04 aprovado no escopo do estúdio retangular da ADR 040. [Interações e fallback em f41609c](evidence/wave-05/controls-f41609c.txt). `make lint test-unit test-contract test-integration doctor smoke` (0). Benchmark GPU e G5 seguem pendentes. A matriz detalha os demais MUST.

V32 aplicada. [Propostas](adr/042-route-runs.md), [ensaio isolado em 85cecbf](evidence/wave-05/kit-85cecbf.txt) e [mapa em dee4995](evidence/wave-05/map-dee4995.txt) com as duas alternativas conferidas (0). [Operação](runbooks/routes.md). Acompanhar o ensaio em clone dee4995 com envio pelo formulário. Próximo passo em TMS-04 e TMS-05, ligar a proposta ao arranjo completo e reservar veículo e motorista na aprovação. G5 NOT_RUN.

[Clone dee4995](evidence/wave-05/kit-dee4995.txt) concluído (0). V33 aplicada. [Aprovação manual](evidence/wave-05/trips-8654d9d.png), [validação geral](evidence/wave-05/trips-8654d9d.txt), [persistência e concorrência](evidence/wave-05/kit-trips-177bb63.txt) (0). Repetição em clone limpo 177bb63 com ATLAS_TRIP_GATE=1 em andamento. Retomar com git status -sb e make doctor smoke. G5 NOT_RUN. Próximo incremento em WMS-05 e TMS-05, confirmação de despacho idempotente com revalidação e reconciliação do ledger. [ADR 043](adr/043-trip-approval.md).

[Clone 177bb63](evidence/wave-05/kit-177bb63.txt) (0). V34 aplicada. Despacho doméstico em [30f86f1](evidence/wave-05/kit-dispatch-30f86f1.txt), [recibo](evidence/wave-05/dispatch-30f86f1.json), [tela](evidence/wave-05/dispatch-30f86f1.png) e [armazém](evidence/wave-05/dispatch-warehouse-30f86f1.png). Leitura e reinício conferidos. [ADR 044](adr/044-domestic-dispatch.md). Ensaio combinado em andamento com ATLAS_TRIP_GATE=1 ATLAS_DISPATCH_GATE=1 timeout 1200 scripts/accept-warehouse em clone novo 30f86f1. G5 NOT_RUN. Próxima etapa em TMS-05 e TMS-06, execução das paradas, acesso do motorista e entrega parcial. Não há entrega ou comprovação nesta revisão.

[Clone 30f86f1 com despacho](evidence/wave-05/kit-30f86f1.txt) concluído (0). V35 aplicada. [Portal restrito](adr/045-driver-portal.md) e [verificação local até d4adaf2](evidence/wave-05/portal-d4adaf2.txt) (0). Ensaio em clone d4adaf2 com ATLAS_TRIP_GATE=1 ATLAS_DRIVER_GATE=1 em execução. Retomar com git status -sb, make doctor smoke e conferir o resultado em .local/kit35.exit. G5 NOT_RUN. Próxima etapa, partida, paradas e comprovantes por volume.

V36 aplicada na pilha lite. [Validação local em 599c29a](evidence/wave-05/execution-599c29a.txt) (0). [Execução e entrega](adr/046-trip-execution.md). A primeira tentativa do portal em d4adaf2 (1) parou no seletor de ocorrência. Consultar .local/kit35b.exit (clone 8cd36bb), .local/kit36.exit (599c29a) e .local/regression36.exit. A regressão detectou buscas de FAB-01 restritas à primeira página. Telemetria V37 em desenvolvimento, ensaio de migrações (0). G5 NOT_RUN. Retomar por git status -sb, make doctor smoke e validar resultados dos clones antes de atualizar a matriz.

V38 aplicada até 0b1c2d0. [Portal e pane em clone novo](evidence/wave-05/kit-8cd36bb.txt), [entrega em duas etapas](evidence/wave-05/kit-599c29a.txt) e [repetição nos dois bancos preservados](evidence/wave-05/kit-upgrade-0b1c2d0.txt) (0). A regressão V36 retornou 2 com 37 de 39 testes. As duas buscas por FAB-01 foram corrigidas e a repetição dirigida passou (0). [Testes locais e build](evidence/wave-05/local-0b1c2d0.txt). [Portal bloqueado](evidence/wave-05/blocked-0b1c2d0.png), [pedidos e entrega](evidence/wave-05/complete-d1f70ed.png), [telemetria](evidence/wave-05/telemetry-0b1c2d0.png). G5 NOT_RUN. Repetição em andamento de timeout 1350 make doctor smoke verify e do clone 0b1c2d0 com ATLAS_DELIVERY_GATE=1. Conferir .local/verify38.exit e .local/kit38.exit. Próximas etapas em TMS-08, despesas e KPIs operacionais, e TMS-07, resolução de incidentes e replanejamento.

A [regressão V38](evidence/wave-05/verify-0b1c2d0.txt) e o [clone limpo](evidence/wave-05/kit-0b1c2d0.txt) terminaram com 0. V39 até 2e6b259 com [despesas e indicadores](adr/048-transport-indicators.md). [Migração de clone existente](evidence/wave-05/kit-upgrade-2e6b259.txt) com lançamento, auditoria, isolamento e persistência (0). Conferir .local/build39.exit e .local/kit39.exit antes da conclusão. A etapa seguinte é o tratamento das ocorrências sem movimentar a carga. G5 NOT_RUN.

## Retomada de 19 de dezembro

A pilha lite passou da V40 à V44 em 19/12. Não há migração adicional para as janelas ou o desempate. G0 a G4 aprovados. G5 em validação segundo a [conferência por critério](evidence/wave-05/g5.md). G6 a G10 não executados. A [matriz](TRACEABILITY.md) separa os requisitos das ondas dos critérios do gate.

- V39 e V40 em clones limpos com [entrega](evidence/wave-05/kit-2e6b259.txt), [indicadores](evidence/wave-05/performance-2e6b259.png), [revisão de reparo e nova pane](evidence/wave-05/kit-1009017.txt) e [tela de aprovação](evidence/wave-05/incident-1009017.png), comandos com saída 0.
- [Rede e viagem](adr/050-network-center.md), [caminho do pedido](evidence/wave-05/kit-order-c95b689.txt) e [interseção das janelas das docas](adr/051-dispatch-window.md). Após dois erros em produção e compras, a [regressão](evidence/wave-05/verify-1bc8e08.txt) passou nos 40 casos de navegador (0). O [retorno à base](evidence/wave-05/kit-return-1bc8e08.txt) confirmou 240 m totais e 120 m vazios (0).
- [ALG-04 v2](adr/052-routing-ties.md) em 6cfac62. [Doctor, smoke e contrato](evidence/wave-05/local-6cfac62.txt) (0). Primeira tentativa com duas vans (1) na referência v1. [Repetição e reinício](evidence/wave-05/kit-replay-6cfac62.txt) (0). Conservou a execução anterior para comparação, duas aprovações e estoque intacto.
- [Regressão do ALG-04 v2](evidence/wave-05/verify-6cfac62.txt) em 6cfac62 com 40 testes de navegador (0). [Duas vans em clone limpo](evidence/wave-05/kit-double-f65a657.txt) em f65a657 com 22 kg, duas viagens aprovadas e R$ 249,08 por alternativa (0). [Planta 3D](evidence/wave-05/kit-shape-4573075.txt) e [OTIF positivo no PostGIS isolado](evidence/wave-05/otif-a3f62ba.txt) (0).
- Em 4c6c514, [38 testes unitários do Core, oito integrações e quatro fluxos de navegador](evidence/wave-05/quality-4c6c514.txt), [19 testes de algoritmo](evidence/wave-05/algorithms-4c6c514.txt) e [releitura do histórico v1](evidence/wave-05/kit-cost-history-4c6c514.txt) (0).
- Em 844e488, [TMS-08](adr/053-route-indicators.md) separa operação e simulações. [Build, lint da web, 34 testes, doctor, smoke, contrato e quatro fluxos na lite](evidence/wave-05/simulations-844e488.txt) e [cinco cenários com entrega preservada](evidence/wave-05/kit-simulations-844e488.txt) (0). Verificações dirigidas após a última execução integral de make verify. [Registro de falhas e correções](EXPERIMENT_LOG.md).

- V41 e [roteamento regional](adr/054-regional-routes.md). [Clone limpo e32136c](evidence/wave-05/kit-regional-e32136c.txt), timeout 900 scripts/accept-depots (0), 41 testes unitários do Core, duas origens e aprovações preservadas após reinício. [Validação da lite](evidence/wave-05/regional-e32136c.txt) (0).

- V42 em 99999be. [Revisão de horário](adr/055-trip-schedule.md) com 43 s de espera aprovada, coleta imutável e serviço antecipado bloqueado. [Pilha lite](evidence/wave-05/schedule-99999be.txt) e [circuito do KIT-A com reinício](evidence/wave-05/kit-schedule-99999be.txt) (0). [Histórico no navegador](evidence/wave-05/schedule-99999be.png).
- V43 em ba37407. [Custódia](adr/056-trip-failure.md) e [testes da pilha local](evidence/wave-05/failure-ba37407.txt) (0). [Clone isolado](evidence/wave-05/kit-failure-ba37407.txt) com falha terminal após partida (0). Uma parada pulada, dois volumes retidos e saldo preservado após reinício.
- V44 em 3783672. [Reserva de socorro](adr/057-rescue-assignment.md) e [testes locais de Core, web e contrato](evidence/wave-05/rescue-3783672.txt) (0). [Atualização do banco isolado](evidence/wave-05/kit-rescue-3783672.txt) e [make verify](evidence/wave-05/verify-3783672.txt) (0). Nesse incremento a recuperação terminava na reserva da equipe.
- Interface em 1bf3cb3. [Pilha lite](evidence/wave-05/scope-1bf3cb3.txt) com lint, testes, build, make doctor smoke test-contract, quatro testes dirigidos e integração (0). [Escopo da equipe substituta](evidence/wave-05/kit-scope-1bf3cb3.txt) após reinício (0).
- A partir de efe4b89, make test-traceability e python3 -B scripts/check_traceability.py --history (0). A matriz cobre 141 IDs e indica 24 PASS em 93 requisitos no produto. G0 a G4 são aceites históricos com escopo delimitado. Permanecem 31 requisitos iniciados e 38 sem início.

- [Circuito de socorro](evidence/wave-05/kit-rescue-1bf3cb3.txt) em clone limpo 1bf3cb3 com ATLAS_RESCUE_GATE=1 timeout 1200 scripts/accept-warehouse (0). Houve SIGKILL no encerramento do Core. [Paradas ordenadas e releitura](evidence/wave-05/kit-stop-cb5de12.txt) em cb5de12 (0), sem SIGKILL. Na retomada, make doctor smoke test-traceability e scripts/integration (0).

- V45 em 265f496. [Trajeto de socorro](adr/058-rescue-travel.md), [testes locais](evidence/wave-05/travel-265f496.txt) e [clone limpo](evidence/wave-05/kit-travel-265f496.txt) com saída 0. [Portal](evidence/wave-05/travel-265f496.png) com 50 m de acesso e chegada após 9 s. A chegada não alterou o titular dos volumes.
- V46 em d2d09f3. [Transferência de custódia](adr/059-rescue-handover.md), [testes locais](evidence/wave-05/handover-d2d09f3.txt) e [clone limpo](evidence/wave-05/kit-handover-d2d09f3.txt) com saída 0. Após o reinício, dois volumes permaneceram com a [equipe substituta](evidence/wave-05/handover-d2d09f3.png) sem nova baixa ou entrega.
- V47. [Plano a partir do encontro](adr/060-recovery-route.md), [testes de cálculo e web](evidence/wave-05/recovery-0574a37.txt), [migração a partir da V45](evidence/wave-05/kit-migration-ce9b480.txt) e [aprovação em base V46 atualizada](evidence/wave-05/kit-plan-c6e78e9.txt) com saída 0. Revisão 4, mais 70 m e dois volumes, sem despachar novamente. [Tela móvel](evidence/wave-05/plan-0882608.png) [verificada após reinício](evidence/wave-05/kit-screen-0882608.txt) em 0882608.
- A primeira regressão da lite V46 falhou em três testes de navegador. [Repetição dirigida dos três casos e mais três seleções consecutivas](evidence/wave-05/regressions-04a7f9d.txt) com saída 0. A atualização do MapLibre está na [lista de dependências](architecture/dependencies.md).

## Retomada de 20 de dezembro

Os serviços pendentes de 19/12 terminaram com saída 0. [Regressão V47](evidence/wave-05/verify-0574a37.txt) com 47 testes do Core, 8 de integração, 82 do motor, 34 da web e 41 do navegador. [Clone limpo 36fa079](evidence/wave-05/kit-recovery-36fa079.txt) com transferência dos dois volumes e aprovação do plano. A conferência independente recalculou 120 m e 25.646 centavos em 319 s. [Regional em 70fe07f](evidence/wave-05/kit-regional-70fe07f.txt) com duas origens e verificação após reinício.

Na retomada em 70fe07f a main estava limpa e os seis serviços da lite estavam saudáveis. make doctor smoke test-traceability, scripts/integration e python3 -B scripts/check_traceability.py --history terminaram com 0. Antes da V48 foi feito um dump local com índice legível pelo pg_restore. A restauração completa continua pendente.

A V48 introduz a [execução pelo substituto](adr/061-recovery-execution.md). [Testes locais](evidence/wave-05/recovery-execution-3b3d4b9.txt) e [janela vencida](evidence/wave-05/kit-expired-3b3d4b9.txt) com saída 0. A partida foi recusada com 409 e o plano manteve a versão zero e dois volumes pendentes.

A [execução completa do socorro](evidence/wave-05/kit-relief-3b3d4b9.txt) e a [entrega parcial](evidence/wave-05/kit-partial-3b3d4b9.txt) terminaram com 0 em clones limpos de 3b3d4b9. A primeira regressão terminou com 2 por consulta da primeira página em INV-04. [Correção e repetição dirigida](evidence/wave-05/inventory-4ec93c0.txt) em 4ec93c0 com 0.

A V49 acrescentou a [liberação da equipe substituta](adr/062-rescue-release.md). [Testes locais](evidence/wave-05/release-12d7257.txt) com 0. A [regressão da V49](evidence/wave-05/integration-12d7257.txt) teve 41 testes Playwright aprovados e saída 2 por divergência com o build da V50 ao final. A integração isolada com os arquivos da V49 voltou a 0, sem divergência em 1.327 posições.

A V50 inclui [reparo no encontro e retorno do veículo original](adr/063-field-repair.md). [Atualização do clone V48](evidence/wave-05/kit-upgrade-23af30c.txt) e [testes locais da V50](evidence/wave-05/field-ded9cfd.txt) com saída 0. O clone de 23af30c inclui os comandos e os testes. Em ded9cfd foi corrigida a descrição da reserva na consulta de ocorrências já resolvidas.

### Conferência do reparo em campo

Na retomada em e16f15f terminaram com 0 a [liberação da equipe substituta](evidence/wave-05/kit-release-12d7257.txt), o [reparo em campo](evidence/wave-05/kit-field-23af30c.txt) e a [regressão da V50](evidence/wave-05/verify-ded9cfd.txt). A lite estava na V50 com 1.396 posições reconciliadas. O [ensaio de restauração](evidence/wave-05/restore-298712b.txt) cobre apenas o banco do Core. [Instruções operacionais](runbooks/check-migration-dump.md).

### Pane na base antes do despacho

A [V51](adr/064-depot-fault.md) bloqueia o veículo e cancela os vínculos antes da saída. Em 05e27a3 passaram a [troca de veículo](evidence/wave-05/kit-depot-05e27a3.txt), a [regressão após despacho](evidence/wave-05/kit-driver-05e27a3.txt) e a [suíte geral](evidence/wave-05/verify-05e27a3.txt). O [conflito concorrente](evidence/wave-05/lock-b6a5dc4.txt) foi conferido com duas sessões reais. A [atualização](evidence/wave-05/successor-586100b.txt) em 586100b referencia a ocorrência seguinte quando a substituta também fica indisponível. A [captura](evidence/wave-05/successor-586100b.png) mostra a OS antiga preservada e uma referência à nova pane.

O [circuito de panes sucessivas](evidence/wave-05/kit-successor-586100b.txt) e a [segunda regressão](evidence/wave-05/verify-586100b.txt) passaram. A [checagem da lite](evidence/wave-05/final-78a1305.txt) confirmou a V51, seis serviços saudáveis e 1.534 posições reconciliadas. O [clone instrumentado](evidence/wave-05/kit-coverage-ba4d7bb.txt) e a [repetição dos limites](evidence/wave-05/kit-limits-901440c.txt) terminaram com 0. A medição do pacote transport nessa JVM ficou em 60,13% de linhas e 40,54% de ramos. A cobertura de domínio permanece em aberto.

O [roteiro doméstico](DEMO_SCRIPT.md) usa make demo na porta 38191. A primeira execução teve [falha no lançador e recuperação](evidence/wave-05/kit-reopen-d2eb0d9.txt). A [reprodução completa](evidence/wave-05/kit-guided-d2eb0d9.txt) em clone d2eb0d9 terminou com 0. A pilha de desenvolvimento continua em 8180. Os projetos de demonstração mantêm volumes separados. Para parar ou reabrir o laboratório já preparado, use o nome Compose impresso pelo comando e o diretório do clone.

### Atraso, via bloqueada e nova tentativa

A [V52](adr/065-incident-detour.md) identifica o relato que levou ao encerramento, restringe a recuperação ao grafo acessível e exige a volta da equipe mesmo em plano original só de ida. A [V53](adr/066-recovery-permit.md) registra recusa, nova tentativa autorizada e prorrogação condicionada da equipe. A restauração do banco do Core passou nas versões [51](evidence/wave-05/restore-v51.txt) e [52](evidence/wave-05/restore-v52.txt). Os [testes da V52](evidence/wave-05/detour-ba77cdb.txt) e [testes da V53](evidence/wave-05/permit-7b0d857.txt) cobrem compilação, testes unitários, integração com PostGIS, contrato, aplicação em 8180, smoke e reconciliação. A execução integral das variantes é um aceite separado.

### Fechamento da Onda 5

A [conferência dos onze critérios](evidence/wave-05/g5.md) aprovou as dez variantes em e37369b. A [regressão isolada](evidence/wave-05/verify-ccb2e2c.txt) passou com o mesmo produto. A única diferença entre ccb2e2c e e37369b é a comparação de instantes no teste de recuperação. [Reinício ordenado](evidence/wave-05/kit-restart-0234d5d.txt) após correção do encerramento do Core. O [diário](EXPERIMENT_LOG.md) conserva os ensaios interrompidos e repetidos.

### Onda 6 · terminal

A V54 registrou o terminal, o pátio, os blocos, os equipamentos, os navios, os contêineres e as escalas da [ADR 067](adr/067-port-registry.md). [Cadastro](evidence/wave-06/terminal-cb0a99f.png), [testes](evidence/wave-06/registry-cb0a99f.txt) e [regressão isolada](evidence/wave-06/verify-cb0a99f.txt) em cb0a99f. A V55 inclui cálculo e reserva de recursos de cais com aprovação independente. [ADR 068](adr/068-quay-schedule.md), [resultados e reenvio](evidence/wave-06/quay-336ebab.txt) e [clone com reinício](evidence/wave-06/lab-336ebab.txt) em 336ebab. PRT-01 aprovado. PRT-04 e ALG-07 parciais. Em 3e4f6dd, a [proposta de pátio](adr/069-yard-rearrangement.md) passou nos [testes do motor](evidence/wave-06/yard-3e4f6dd.txt) sem conexão operacional. PRT-03 parcial. [Operação do porto](runbooks/port.md).

### Onda 6 · agendamento e previsão

A [regressão de 3e4f6dd](evidence/wave-06/verify-3e4f6dd.txt) terminou com 0. Em c60efa2, o [clone limpo da V56](evidence/wave-06/export-c60efa2.txt) ligou oito kits em dois volumes ao contêiner seco, janela, caminhão e trecho marítimo. [ADR 070](adr/070-export-appointment.md). A [V57 em clone limpo](evidence/wave-06/export-035ea8a.txt) incluiu a exclusividade do veículo no calendário da frota. [ADR 071](adr/071-gate-vehicle-calendar.md), [restaurações e testes](evidence/wave-06/setup-035ea8a.txt), [reserva em UTC](evidence/wave-06/export-appointment-035ea8a.png) e [leitura no fuso do porto](evidence/wave-06/port-schedule-035ea8a.png).

Em 26ab564 o [cálculo de atraso](adr/072-quay-forecast.md) projeta a perda da janela e o impacto nos recursos comuns sem alterar a escala aprovada. [Teste dirigido](evidence/wave-06/forecast-26ab564.txt) e [comparação na tela](evidence/wave-06/forecast-26ab564.png). A [continuação dirigida com oito kits](evidence/wave-06/eta-26ab564.txt) confirmou a chegada prevista, o limite da escala e a reprodução após reinício. PRT-02 e PRT-06 parciais. Permanecem sete requisitos sem aceite na Onda 6. A aprovação de G6 depende da cadeia física completa.

### Onda 6 · primeira viagem de exportação

A [regressão de 26ab564](evidence/wave-06/verify-26ab564.txt) e o [clone da previsão](evidence/wave-06/export-26ab564.txt) passaram. Em 36223c4, o [circuito da viagem ao porto](evidence/wave-06/export-36223c4.txt) passou com reserva, ALG-04, aprovação concorrente, cancelamento, agenda e reinício. [ADR 073](adr/073-gate-route.md), [ADR 074](adr/074-gate-trip.md) e [roteiro](runbooks/port.md). Em 5445c34, a [V60](adr/075-inland-dispatch.md) inclui expedição, custódia e partida. [Verificação local](evidence/wave-06/setup-5445c34.txt). G6 continua aberto.

### Fechamento da Onda 6 (G6 PASS)

A expedição isolada de 5445c34 terminou com código 0 ([evidência](evidence/wave-06/export-5445c34.txt)). As migrações V61–V63 completaram chegada física, fila por faixa, check-in, gate-out, custódia 3D de pátio com suporte inferior e não-bloqueio, integração assíncrona ALG-07-YARD com validação independente no Core, execução sequencial de berço e guindaste (`AT_BERTH → ON_VESSEL`), tarifas e encargos portuários (`HANDLING`/`STORAGE`/`WAITING`), indicadores, manifesto interno fictício, travessia marítima (`PORT-01 → PORT-02`), entrega final dos 8 kits (`DELIVERED`) e gêmeo digital 3D portuário (`TWIN-05`, [captura](evidence/wave-06/port-twin.png)). [ADR 076](adr/076-gate-arrival-queue.md), [ADR 077](adr/077-port-yard-custody.md) e [ADR 078](adr/078-port-multimodal-charges.md).

O [aceite isolado G6](evidence/wave-06/g6-cfff5de.txt) rodou em clone limpo de `cfff5de` via `timeout 1800 scripts/accept-g6` (exit 0), validando lint, testes unitários (67 Core + 107 Engine + 36 Web), contratos OpenAPI/JSON Schema, `KIT-A`, `G4`, cadeia completa dos 8 kits em tempo real (`campus-3`), `port-multimodal`, `PRT-01/PRT-04`, reinício dos contêineres e `scripts/integration`.

### Fechamento da Onda 7 (G7 PASS)

A migração V64 (`V64__integrated_planning.sql`), o módulo Core `com.atlas.planning` (`PlanningValidation`, `PlanningDelivery`, `PlanningStudio`), os motores Python `ALG-03` (`network_solver.py`) e `ALG-09` (`planning_solver.py`) e a interface `PlanningStudio.tsx` completaram o Estúdio de Planejamento Integrado ([ADR 079](adr/079-integrated-planning-studio.md)). O [aceite isolado G7](evidence/wave-07/g7-2be332e.txt) rodou em clone limpo de `2be332e` via `scripts/accept-g7` (exit 0, 3m13s), validando lint, 70 testes Core (incluindo `PlanningValidationTest` e `ArchitectureTest`), 114 testes Engine (incluindo Hypothesis property tests), 36 testes Web, contratos OpenAPI/JSON Schema, fluxo completo `PLN-01..06`, separação de funções (`403`), plano inviável bloqueado (`409`), aplicação idempotente e conflito `409 STALE` sob mutação concorrente, replanejamento com horizonte congelado, cancelamento real com worker parado + fencing pós-restart e integridade SQL (`scripts/integration`).

### Fechamento da Onda 8 (G8 PASS)

A migração V65 (`V65__simulation_lab.sql`), o módulo Core `com.atlas.simulation` (`SimulationValidation`, `SimulationDelivery`, `SimulationLab`), o motor discreto Python em SimPy 4.1.2 (`simulation_engine.py`, `simulation_benchmark.py`) e o Teatro Digital (`SimulationTheater.tsx`, `TWIN-06`) completaram a Onda 8 ([ADR 080](adr/080-simulation-lab-digital-twin.md)). O [aceite isolado G8](evidence/wave-08/g8-460429c.txt) rodou em clone limpo de `460429c` via `scripts/accept-g8` (exit 0, 3m11s), validando lint, 73 testes Core, 128 testes Engine, 36 testes Web, contratos OpenAPI/JSON Schema, catálogo `S00`–`S09` determinístico em `seed=42`, benchmark `PERF-05` (10.769 eventos em ~0,10 s e ~37 MiB RSS), busca por checkpoint (`seek`), comparação em réplicas pareadas, conversão para proposta em `planning_run` sem aplicação operacional direta, zero mutação de tabelas operacionais, cancelamento real com worker parado e `scripts/integration`.

### Fechamento da Onda 9 (G9 PASS)

A migração V66 (`V66__finance_control_tower.sql`), os módulos Core `com.atlas.finance` (`CostAllocator`, `FinanceController`) e `com.atlas.reporting` (`CsvSanitizer`, `ControlTowerController`), e as interfaces `Finance.tsx` e `ControlTower.tsx` completaram a Onda 9 ([ADR 081](adr/081-finance-control-tower-ux.md)). O [aceite isolado G9](evidence/wave-09/g9-99155ca.txt) rodou em clone limpo de `99155ca` via `scripts/accept-g9` (exit 0, 3m03s), validando lint, 79 testes Core (incluindo `CostAllocatorTest` com 500 casos aleatórios e `KIT-A` R$ 500 / R$ 25 por kit, `CsvSanitizerTest` e `ArchitectureTest`), 128 testes Engine, 36 testes Web, contratos OpenAPI/JSON Schema, fechamento imutável, reabertura com separação de funções (`403`), exportação CSV sanitizada contra fórmulas e JSON com isolamento de tenant (`404`), alertas deduplicados, responsividade `1440/1920/390` e `scripts/integration`.

### Fechamento da Onda 10 (Release Rehearsal `51ea0fa` PASS · Status Geral `PARTIAL`)

A Onda 10 entregou `THREAT_MODEL.md`, `ARCHITECTURE.md`, `USER_GUIDE.md`, `runbooks/operations.md`, `DEMO_SCRIPT.md`, `scripts/sbom` (CycloneDX 1.5, 441 componentes), `scripts/security-scan`, `scripts/backup`, `scripts/restore-test`, `scripts/perf-bench`, `perf3d-hardening.spec.ts`, `scripts/accept-g10` e [ADR 082](adr/082-hardening-security-perf-release.md). A otimização CTE + pool Hikari 20 em `ControlTowerController` reduziu `readP95` sob 20 VUs de `307,1 ms` para `106,27 ms` na pilha `lite` e `47,69 ms` no clone limpo (`writeP95 = 47,43 ms`, 0% erros). O [ensaio de release em clone limpo](evidence/wave-10/g10-51ea0fa.txt) (`51ea0fa`, `scripts/accept-g10`, exit 0, 4m45s) validou integralmente lint, 79 testes Core, 128 Engine, 36 Web, contratos, segurança, SBOM, todos os solvers (`S00`–`S09` + `PERF-05`), E2E Ondas 6–10, restauração isolada (`RTO = 5 s`), `PERF-01` e `PERF-07` (`1,463 GiB RAM`, startup `24,51 s`).

### Próxima implementação (fechamento para COMPLETE)

Para promover o status final de `PARTIAL` para `COMPLETE` em hardware adequado:
1. Executar `PERF-06` em estação com GPU dedicada compatível (atualmente bloqueado por software renderer SwiftShader no host headless).
2. Executar auditoria de fechamento dos itens históricos `IN_PROGRESS` das Ondas 1–3 (`IAM-01..04`, `NET-01..03`, `INV-01/03..06`, `ORD-01..03`, `PUR-02..03`, `MFG-01..03/06`, `ALG-01/02`, `TWIN-02`) e rodar revisão independente (Seção 10.3).

## Incremento de design sobre 96b36dc

Implementação local na main, incluindo o incremento b21d3c5. [Auditoria](../VISUAL_AUDIT.md) · [Comparações](evidence/product-design/README.md) · [Testes, falhas e repetições](../QUALITY_REPORT.md) · [Retomada](../EXECUTION_STATE.md). Build, lint, 38 testes web, 79 Java, repetição isolada dos 128 Python, recortes Playwright e smoke final com saída 0. Testes de integração em pilha local adaptada. O resultado do benchmark com geometria em SwiftShader foi de 2,6 FPS medianos. Estado parcial mantido. A nova interface ainda precisa de validação de hardware, aceite integral em isolamento e revisão independente das ramificações não visitadas.

## Expansão Atlas Digital Twin Engine (Ondas 3D-00 a 3D-18)

- **Baseline:** `a11db33` (`79` Core + `38` Web + `128` Engine + `make smoke` exit `0`).
- **Onda atual:** `3D-01` (Arquitetura do motor compartilhado e contratos `TwinSnapshotV2`).
- **Último gate 3D:** `G3D-00` (`PASS`, auditoria visual em `docs/evidence/3d-00/`, GPU Intel Mesa EGL validada no Playwright headless, [ADR 083](adr/083-3d-engine-architecture.md)).
- **Acompanhamento persistente:** [EXECUTION_STATE](3d/EXECUTION_STATE.md) · [TRACEABILITY](3d/TRACEABILITY.md) · [VISUAL_AUDIT](3d/VISUAL_AUDIT.md) · [SCENE_CONTRACT](3d/SCENE_CONTRACT.md) · [ASSET_REGISTRY](3d/ASSET_REGISTRY.md) · [PHYSICS_MODEL](3d/PHYSICS_MODEL.md) · [KNOWN_LIMITATIONS](3d/KNOWN_LIMITATIONS.md).
