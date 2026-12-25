# Decisões arquiteturais

Os registros de 15/12/2026 são decisões de desenho. O estado de execução e os testes constam em STATUS e TRACEABILITY. Os itens prospectivos não representam entregas.

| Registro | Decisão |
|---|---|
| [001](adr/001-core.md) | Fronteiras do monólito |
| [002](adr/002-iam.md) | Identidade e contexto |
| [003](adr/003-transactions.md) | Consistência |
| [004](adr/004-jobs.md) | Publicação e confirmação |
| [005](adr/005-units.md) | Unidades e tempo |
| [006](adr/006-simulation.md) | Isolamento de cenário |
| [007](adr/007-scenes.md) | Geografia e cena |
| [008](adr/008-runtime.md) | Execução local |
| [009](adr/009-stock.md) | Ledger, reservas, contagem e cursor |
| [010](adr/010-network.md) | Rede operacional e revisões |
| [011](adr/011-stock-risk.md) | Consumo interno e indicadores |
| [012](adr/012-delegation.md) | Autoridade e revogação de vínculos |
| [013](adr/013-export-storage.md) | Arquivos CSV e armazenamento local |
| [014](adr/014-orders.md) | Reserva comercial e entrega de eventos |
| [015](adr/015-procurement.md) | Compras, custos e atrasos de fornecedores |
| [016](adr/016-demand.md) | Demanda, média móvel e consumo de previsão |
| [017](adr/017-materials.md) | Composição, unidades e ciclos por vigência |
| [018](adr/018-mrp.md) | Explosão, validação e histórico do MRP |
| [019](adr/019-material-purchasing.md) | Encaminhamento ao comprador e integridade do vínculo |
| [020](adr/020-scheduling.md) | CP-SAT, referência EDD e validação de capacidade |
| [021](adr/021-factory.md) | Recursos, turnos locais, ordens e revisão de cronogramas |
| [022](adr/022-production-release.md) | Aprovação independente, liberação e reservas por lote |
| [023](adr/023-production-execution.md) | Apontamentos, genealogia, custo padrão e quarentena |
| [024](adr/024-factory-scene.md) | Histórico da fábrica, calendário, eventos e inspeção em 3D |
| [025](adr/025-production-metrics.md) | Escopo dos indicadores, perdas, calendário e OEE da ordem |
| [026](adr/026-quality-disposition.md) | Retrabalho manual, reinspeção e descarte em quarentena |
| [027](adr/027-factory-replanning.md) | Incidentes, ordens congeladas e aplicação de nova programação |
| [028](adr/028-warehouse.md) | Endereços em mm, limites de ocupação e integração com o ledger |
| [029](adr/029-putaway.md) | Tarefas por saldo, prioridade de posições e movimentação atômica |
| [030](adr/030-warehouse-scene.md) | Projeção do armazém, seleção de instâncias e interpretação visual |
| [031](adr/031-picking.md) | Grafo da planta, agrupamento de reservas e verificação de rotas |
| [032](adr/032-pick-execution.md) | Coleta, reserva em pré-expedição e ajuste de faltas por outro papel |
| [033](adr/033-handling-units.md) | Validação de volumes, QR local e reabertura com novo lacre |
| [034](adr/034-dock-preparation.md) | Capacidade da doca, janelas exclusivas e fronteira de despacho |
| [035](adr/035-warehouse-report.md) | Acurácia, produtividade, prazos e ocupação por zona |
| [036](adr/036-fleet.md) | Cadastro da frota, agenda e disponibilidade de recursos por intervalo |
| [037](adr/037-road-matrix.md) | Rede micro direcionada, bloqueios, cache e verificação de caminhos |
| [038](adr/038-transport-loads.md) | Exclusividade e invalidação dos volumes antes da viagem |
| [039](adr/039-transport-solvers.md) | VRPTW, apoio, acesso pela porta e distribuição longitudinal |
| [040](adr/040-cargo-jobs.md) | Entrada física, execução por fila e verificação no Core |
| [041](adr/041-route-geometry.md) | Trechos direcionados e reconciliação da proposta de roteamento |
| [042](adr/042-route-runs.md) | Calendário operacional, propostas de rota e mapa offline |
| [043](adr/043-trip-approval.md) | Vínculo entre arranjo, trajeto e reserva de veículo e motorista |
| [044](adr/044-domestic-dispatch.md) | Momento de baixa por expedição doméstica e integridade do ledger |
| [045](adr/045-driver-portal.md) | Vínculo do motorista, custódia e indisponibilidade por falha |
| [046](adr/046-trip-execution.md) | Execução do trajeto, entrega por volume e nova tentativa |
| [047](adr/047-simulated-telemetry.md) | Relógio, origem e ordenação de amostras de telemetria simulada |
| [048](adr/048-transport-indicators.md) | Medição de viagens, despesas e entregas por período |
| [049](adr/049-incident-review.md) | Revisão independente de reparo na base e reincidência |
| [050](adr/050-network-center.md) | Ligações da rede, amostra simulada e trajeto por pedido |
| [051](adr/051-dispatch-window.md) | Interseção das janelas de doca com a coleta planejada |
| [052](adr/052-routing-ties.md) | Prioridade, custo e desempate de capacidade na referência do ALG-04 v2 |
| [053](adr/053-route-indicators.md) | Comparação de propostas e isolamento dos indicadores de operação |
| [054](adr/054-regional-routes.md) | Participação, autorização e elegibilidade em propostas com várias origens |
| [055](adr/055-trip-schedule.md) | Revisão aprovada de horários com etapas executadas fixas |
| [056](adr/056-trip-failure.md) | Encerramento com paradas autorizadas e custódia dos volumes restantes |
| [057](adr/057-rescue-assignment.md) | Reserva de equipe de socorro e revalidação da agenda |
| [058](adr/058-rescue-travel.md) | Ponto de encontro, caminho dirigido e duração mínima do socorro |
| [059](adr/059-rescue-handover.md) | Arranjo dos volumes retidos e transferência de custódia pelos dois motoristas |
| [060](adr/060-recovery-route.md) | Replanejamento a partir do encontro e aprovação das entregas restantes |
| [061](adr/061-recovery-execution.md) | Execução pelo substituto com baixa única e comprovantes compartilhados |
| [062](adr/062-rescue-release.md) | Conferência da volta à base e liberação da equipe substituta |
| [063](adr/063-field-repair.md) | Reparo no ponto de encontro e volta do veículo original |
| [064](adr/064-depot-fault.md) | Pane na base, bloqueio da frota e substituição antes do despacho |
| [065](adr/065-incident-detour.md) | Reatribuição por atraso, interdição dirigida e retorno da missão |
| [066](adr/066-recovery-permit.md) | Tentativa frustrada, retomada autorizada e prazo da equipe |
| [067](adr/067-port-registry.md) | Cadastro portuário, capacidade nominal e isolamento por terminal |
| [068](adr/068-quay-schedule.md) | Programação de berço e guindaste com aprovação independente |
| [069](adr/069-yard-rearrangement.md) | Planejamento de pátio e rearranjos no motor |
| [070](adr/070-export-appointment.md) | Reserva de janela no portão, encaixe em contêiner e trecho marítimo |
| [071](adr/071-gate-vehicle-calendar.md) | Exclusividade do veículo na agenda de portões |
| [072](adr/072-quay-forecast.md) | Previsão de atraso de berço e impacto em recursos comuns |
| [073](adr/073-gate-route.md) | Roteamento terrestre até o portão com massa bruta do contêiner |
| [074](adr/074-gate-trip.md) | Aprovação de viagem ao portão e bloqueio de agenda |
| [075](adr/075-inland-dispatch.md) | Expedição e custódia terrestre de exportação |
| [076](adr/076-gate-arrival-queue.md) | Chegada física, fila por faixa, check-in no portão e rede campus-3 |
| [077](adr/077-port-yard-custody.md) | Gate-out, custódia de pátio 3D e integração ALG-07-YARD |
| [078](adr/078-port-multimodal-charges.md) | Execução de embarque no cais, custos portuários, travessia marítima e entrega no destino |
| [079](adr/079-integrated-planning-studio.md) | Estúdio de planejamento integrado (ALG-03 / ALG-09), separação de funções e revalidação STALE 409 |
| [080](adr/080-simulation-lab-digital-twin.md) | Laboratório de simulação discreta SimPy (ALG-08 / S00–S09) e Teatro Digital Integrado (TWIN-06) |
| [081](adr/081-finance-control-tower-ux.md) | Reconciliação financeira (FIN-01..03), Torre de Controle, alertas deduplicados e CSV sanitizado (REP-01..03) |
| [082](adr/082-hardening-security-perf-release.md) | Hardening, segurança, SBOM CycloneDX, backup/restore isolado, otimização PERF-01 e ensaio de release G10 |
