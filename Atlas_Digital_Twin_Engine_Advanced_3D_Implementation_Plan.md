# ATLAS ENTERPRISE
## Advanced 3D Digital Twin Engine
### Master Implementation Plan — expansão industrial, computação gráfica, modelagem e simulação
**Versão 1.0 | 26/12/2026**
**Idealização:** Pedro Henrique Contardi Soler  
**Destinatário:** GPT-6.3 Astra ou agente de engenharia equivalente — High Effort recomendado.  
**Repositório:** Atlas Enterprise existente (brownfield).  
**Documento complementar:** `Atlas_Enterprise_Implementation_Plan.md` (plano mestre original).  
**Status:** especificação para desenvolvimento; não comprova que qualquer software descrito esteja implementado.

> MISSÃO: transformar o Atlas Enterprise em uma plataforma industrial de gêmeos digitais 3D, com um motor gráfico e de simulação compartilhado, ambientes industriais conectados, modelos reconhecíveis e articulados, editor visual profissional, física operacional controlada, agentes autônomos simulados, rastreabilidade e conexão verificável com os módulos empresariais existentes. Entregar código, assets, testes, cenários, documentação e execução local de ponta a ponta. Não entregar um vídeo, um mockup, uma coleção de cubos estáticos ou uma demonstração desconectada do backend.

---

# 0. Contrato de execução autônoma

## 0.1 Método de trabalho

O agente assume os papéis de Principal Software Engineer, Graphics Engineer, Simulation Engineer, Technical Artist, Product Designer, SRE e QA Engineer. Trabalha no repositório existente, preservando as funcionalidades que já estiverem implementadas. Use este documento em conjunto com o plano original: a expansão adiciona capacidade gráfica e simulação experimental; não substitui as regras de segurança, estoque, produção, transporte, terminal, planejamento, custos e isolamento do Atlas.

Este plano inclui 19 ondas, numeradas 3D-00 até 3D-18. As ondas originais 0–10 continuam válidas para o core. Não confunda numeração. Se um requisito depende de uma base original ausente ou incompleta, implemente a dependência necessária com os contratos anteriores, ou registre bloqueio com evidência e avance nos incrementos realmente independentes. Não trate trabalho não executado como existente.

**MUST:** requisito obrigatório da expansão experimental. **SHOULD:** melhoria adicional, somente após MUST. **OUT:** fora desta expansão. Todos os IDs normativos são MUST salvo marcação explícita. Os targets de carga são metas a medir; falha/não execução fica visível. Não reduza metas retrospectivamente para obter aprovação.

- Faça auditoria inicial do código e do produto em execução, reúna referências dos softwares de autoria do usuário que estiverem disponíveis e examine UI, assets, modelos, dados, contratos, recursos de máquina e dependências. Não presuma que todos os módulos do plano de base já existem.
- Após a auditoria, **implemente imediatamente**. O diagnóstico é preparação, não uma entrega intermediária que exige aprovação. Corrija problemas de causa conhecida durante a auditoria, desde que não quebre dependências.
- Não pergunte ao usuário qual biblioteca, material, câmera, estilo, estrutura, algoritmo ou prioridade escolher dentro do escopo autorizado. Escolha a melhor abordagem, registre ADR quando relevante e avance. Se houver limitação externa (credenciais ausentes, custo não autorizado, permissão, operação irreversível, acesso indisponível), registre-a, continue outras tarefas possíveis e não contorne mecanismos de segurança. Não faça deploy público ou ações destrutivas não autorizadas.
- Loop permanente de engenharia: **INSPECIONAR → IDENTIFICAR → PRIORIZAR → DECIDIR → IMPLEMENTAR → EXECUTAR → TESTAR → OBSERVAR → CRITICAR → CORRIGIR → REVALIDAR → REGISTRAR → REPETIR**. A cada onda, valide os gates desta e regressões das anteriores. Não pare após uma compilação bem-sucedida ou um screenshot bonito.
- Faça entregas verticais: asset + contrato + comportamento + ligação ao domínio + interface + teste + evidência. Nunca deixe centenas de modelos sem integração para a última onda.
- Use ferramentas, bibliotecas e assets com licença compatível. Sem chave paga obrigatória, nenhum LLM necessário para rodar o produto. O modelo de IA é o implementador, não a dependência que simula a lógica.
- Se uma abordagem falhar repetidamente, investigue causa raiz, isole reproduções pequenas e mude de estratégia. Três falhas equivalentes não justificam repetir indefinidamente. Respeite limites reais de contexto, CPU/GPU, RAM, disco e ferramentas. Não inicie processos infinitos, não alegue execução em background sem mecanismo real.
- Ao atingir limite de sessão, salve checkpoint retomável, comandos executados, resultados, SHA/diff e próximo passo exato. Não declare COMPLETE. Retome pelo estado persistido, smoke test e tarefa pendente. Uma requisição de auditoria nunca é motivo para terminar voluntariamente se ainda houver trabalho realizável.

## 0.2 Arquivos persistentes e rastreabilidade

Preserve os documentos originais; acrescente seções da expansão ou arquivos em `docs/3d/` sem duplicar fontes de verdade. Mantenha:

- `AGENTS.md` — regras de engenharia e ordem de retomada.
- `docs/STATUS.md` — visão global; seção de expansão com onda atual, último gate e próximo passo.
- `docs/3d/EXECUTION_STATE.md` — checkpoint, SHA, ambiente, tarefas ativas, comandos e exit codes.
- `docs/3d/TRACEABILITY.md` — ID → onda → código/asset → teste → execução → evidência → status.
- `docs/3d/VISUAL_AUDIT.md` — inventário de cenas, dispositivos, defeitos, capturas antes/depois.
- `docs/3d/ASSET_REGISTRY.md` — modelos, versão, fonte, licença, dimensões, LOD, rig, tamanho.
- `docs/3d/SCENE_CONTRACT.md`, `PHYSICS_MODEL.md`, `BENCHMARKS.md`, `KNOWN_LIMITATIONS.md`, `DEMO_SCRIPT.md`, `RELEASE_REPORT.md`.
- ADRs em `docs/adr/`; resultados brutos em `docs/evidence/3d-XX/`; log do experimento integrado a `docs/EXPERIMENT_LOG.md`.

Status por requisito: NOT_STARTED, IN_PROGRESS, PASS, FAIL, NOT_RUN, BLOCKED; DEFERRED apenas SHOULD. Gate PASS exige evidência real e referência ao commit avaliado. P0 = corrupção, isolamento ou segurança crítica; P1 = fluxo crítico inviável, regressão severa, colisão/invariante inválida aceita, resultado fictício; P2 = defeito recuperável significativo; P3 = cosmético. P0/P1 bloqueiam release; P2 não pode invalidar MUST.

## 0.3 Fronteira científica, industrial e visual

Esta é uma plataforma de engenharia de software e simulação operacional experimental. A expansão substitui a restrição do plano original de *não exigir física industrial ou navegação autônoma* apenas por **física simplificada e navegação de agentes virtuais em ambiente fechado**. Não introduz controle de equipamentos reais, certificação mecânica/elétrica/naval/ferroviária, navegação real, homologação de carga, treinamento de operadores para segurança, projeto estrutural, CFD, FEA, dinâmica completa de fluidos, condução autônoma real, reconstrução fotogramétrica ou licenças de software proprietário.

A fidelidade deve ser maior do que cubos genéricos, mas não exige fotorealismo AAA ou replicação de instalações reais. Modelos representam classes de equipamento com dimensões plausíveis e parâmetros sintéticos claramente identificados. O estilo deve ser próprio, inspirado por padrões profissionais de engenharia visual, não uma cópia indistinguível de interfaces ou assets de terceiros. Nenhuma medida sintética é evidência de desempenho de uma indústria real.

---

# 1. Visão, dores e produto

## 1.1 Produto

Atlas Digital Twin Engine é uma expansão integrada ao Supply Chain Operating System. Ela transforma os gêmeos digitais existentes (rede, fábrica, WMS, packing, porto e Simulation Lab) em ambientes navegáveis, editáveis e operacionais 3D. Adiciona sistemas ferroviário e data center, uma biblioteca de assets industriais e um editor de cenas com versionamento. Une visualização macro de uma cadeia, inspeção micro de equipamentos e simulação temporal.

**Fluxo estrela:** um pedido de KIT-A é planejado no Atlas; recebimento de insumos → linha de produção articulada → estoque liberado → transporte por AGV/AMR/empilhadeira → packing e carregamento → rodovia/ferrovia → pátio e guindaste portuário → navio (trânsito marítimo abstrato) → terminal destino → entrega. O usuário consegue localizar a entidade, assistir às operações no tempo simulado, inspecionar os dados autorizados e comparar um incidente contra o baseline.

## 1.2 Dores e hipóteses de valor

| Dor | Resposta da expansão | Evidência de aceite |
|---|---|---|
| Dashboards escondem gargalos espaciais | Layout, filas, heatmaps e estados 3D | Estado renderizado bate com entidades/tempos persistidos |
| Equipamentos representados como ícones ou cubos | Modelos paramétricos, articulados e catalogados | Silhueta, escala, inspeção, rig e estados corretos |
| Planejamento de planta não considera conflitos espaciais | Editor + zonas/colisores + validação de circulação | Layout inválido rejeitado antes de ativação |
| Operações multimodais fragmentadas | Mundo regional com transições e cadeia de custódia | Pedido e carga não duplicados em transbordos |
| Picking e movimentação robotizada difíceis de experimentar | Navegação simulada, reservas de trechos e jobs | Trajetória válida, fila e conflitos rastreáveis |
| Packing baseado apenas em volume | Carga 3D, apoio, acesso, massa e envelope simplificado | Solução conferida por validador independente |
| Diagnóstico de falhas distante da infraestrutura | Data center 3D vinculado a métricas disponíveis | Distinção entre telemetria observada e simulação |
| Simulações não reproduzíveis | Relógio lógico, checkpoints, eventos e versão de assets | Replay e seek reproduzem estado validado |
| Qualidade gráfica custosa | LOD, instancing, streaming e orçamento de recursos | FPS, draw calls, memória e fallback medidos |

Hipóteses de utilidade, não resultados de pesquisa de mercado ou garantia de retorno financeiro.

## 1.3 Atores e experiência

Planejador explora rede, executa cenários e compara KPIs; supervisor inspeciona linhas, equipamentos e ocorrência; operador WMS acompanha bin, picking e tarefas; gestor de frota inspeciona veículo, carga e rota; operador terminal acompanha slots, berços e guindastes; gestor multimodal acompanha trem, composição e transbordo; especialista em layout edita propostas sem modificar operação; SRE vê saúde de serviços e vínculo com racks fictícios/lógicos; auditor consulta versões e histórico. Todos herdam o RBAC original. Não dê ao editor permissões de operador nem ao navegador acesso direto a administração de infraestrutura.

## 1.4 Requisitos de alto nível

- PROD-01: navegação macro/micro contínua, selecionar e focar entidade, retornar sem perder seleção, filtros e tempo.
- PROD-02: sete experiências espaciais principais — Network World, Factory, Robotized Warehouse, Cargo Engineering, Port, Rail Yard, Data Center — mais Scene Studio e Simulation Theater.
- PROD-03: cada entidade operacional de uma cena possui vínculo autorizado e fonte de estado identificada; cada objeto puramente decorativo é explicitamente classificado como tal.
- PROD-04: editor salva, valida, versiona, publica layout com aprovação e gera cenário isolado.
- PROD-05: replay de estado, incidentes, comparações e exportações; decisões propostas não alteram operações automaticamente.
- PROD-06: todos os módulos existentes continuam funcionais em fallback 2D, com igualdade entre tabela, cena e dados persistidos.

---

# 2. Arquitetura tecnológica e integração com o Atlas

## 2.1 Arquitetura e autoridade

```mermaid
flowchart LR
    WEB[React / Twin Workbench] --> VIEW[Three.js / R3F render adapter]
    VIEW --> ASSET[Asset registry + streaming + LOD]
    WEB --> EDIT[Scene Studio / command history]
    WEB --> STATE[Normalized scene store / replay controller]
    STATE --> VIEW
    STATE <-->|typed messages| WORKER[Simulation visual worker / Rapier / navigation]
    WEB -->|REST + authenticated stream| CORE[Java Spring Boot modular core]
    CORE --> DB[(PostgreSQL / PostGIS)]
    CORE --> SCENE[(Scene versions / bindings / asset metadata)]
    CORE --> BROKER[RabbitMQ outbox / jobs]
    BROKER --> ENGINE[Python SimPy / OR-Tools]
    ENGINE --> RUN[(Scenario event log / checkpoints / results)]
    CORE --> RUN
    CORE --> METRICS[Authorized metrics adapter]
    CORE --> STORE[Local volume or object storage]
    ASSET -->|authorized download| CORE
```

O core existente (Java/Spring, PostgreSQL/PostGIS) continua autoridade de regras de negócio, estados, autorização, snapshots e aprovação de propostas. Python calcula planos e simulações discretas via contratos originais. A expansão mantém estas fronteiras:

1. **Operação:** o renderizador consome snapshot/eventos; geometria não pode produzir baixa de estoque, aprovar plano, concluir pedido nem mudar carga por conta própria. Ações do usuário enviam comandos semânticos autorizados e só se tornam estado confirmado após resposta/evento.
2. **Simulação:** engine de eventos discretos é autoridade do relógio, ocupação de recursos, pedidos, capacidades e transferências. Física visual/espacial detalha transições dentro de intervalos. Resultados de conflito podem gerar evento *de cenário* via contrato determinístico; nunca efeito operacional direto. Replay não reexecuta física de forma silenciosa para fabricar fatos.
3. **Editor:** rascunho de cena é separado de layout ativo e de run congelado. Publicar exige versão, autorização, validação de espaço e dependências de estoque/recursos. IDs de ligação persistem entre versões ou têm migração explícita.
4. **Infraestrutura:** métricas são observadas pelos adaptadores autorizados; o mapa de equipamentos físicos pode ser sintético. Não executar shell, reiniciar containers ou alterar rede por clique no gêmeo. Não expor endpoint Prometheus, credencial ou API Docker ao navegador.

## 2.2 Stack de referência

| Camada | Escolha | Obrigação |
|---|---|---|
| UI existente | React + TypeScript strict + Vite, design system Atlas | Reutilizar navegação, temas e componentes; sem segundo frontend desnecessário |
| Render | Three.js + React Three Fiber + Drei | Criar adaptador de renderer, câmera, seleção, efeitos e lifecycle compartilhados |
| Compatibilidade | WebGL 2 como baseline; WebGPU SHOULD quando comprovadamente compatível | Detectar suporte real; sem exigir WebGPU para operações |
| Física | Rapier 3D via WASM | Corpos rígidos, colliders, constraints, character/query primitives; fixar versão e medir |
| Assets | Blender headless + scripts Python (bpy) + geometria procedural TS | Modelos reutilizáveis, fontes editáveis, GLB, pivôs e animações |
| Otimização de assets | glTF/GLB, Meshopt ou Draco após validar decoder; KTX2 quando necessário | Não misturar codecs sem teste; fallback local, licença e revisão |
| Navegação | A*/Dijkstra de grafo; navmesh via Recast-compatible lib se necessário | Ocupação/reserva por trechos; selecionar estratégia explicável e testada |
| Estado/cálculo | Web Workers, mensagens tipadas, arrays transferíveis, interpolação | Manter main thread responsiva; controle de memória e cancelamento |
| Geografia | MapLibre GL JS + PostGIS + grafo/OSRM existente | Offline fixture; não introduzir CesiumJS em paralelo sem ADR; Cesium opcional |
| Backend | Java 21/Spring Boot/Modulith, Flyway, PostgreSQL/PostGIS | Extensão modular do core e contratos compatíveis |
| Simulação/solver | Python, SimPy, OR-Tools | Reutilizar jobs, snapshots, validadores e cenários originais |
| Eventos | REST + SSE autenticado existente; WebSocket apenas se necessidade demonstrada | Reconnect, sequence/cursor, snapshot, tenant; tokens nunca em URL |
| Observabilidade | Micrometer/OpenTelemetry, Prometheus/Grafana existentes | Adapter limitado e autorizado; indicadores de origem/idade |
| Testes | Vitest, Playwright, JUnit/Testcontainers, pytest, property tests, benchmark browser | Cobrir comportamento, geometria e regras, não apenas screenshots |
| CI/infra | Docker Compose, lockfiles, scripts Makefile | Execução reprodutível, sem serviço pago/GPU obrigatória no core |

Verifique compatibilidade e licenças das versões realmente instaladas; consulte documentação oficial no momento da implementação. Nenhuma dependência nova por modismo. Não instalar Unity/Unreal ou engine nativo mantendo duas implementações do mesmo produto. WebGPU, pós-processamento avançado e navmesh complexo só se estáveis; o requisito funcional usa WebGL2 e grafo navegável quando necessário.

## 2.3 Divisão de código de referência

```text
apps/web/src/features/twin/
  engine/{renderer,camera,picking,math,coordinates,scene,stream,clock,workers,physics}
  assets/{registry,loaders,cache,procedural}
  editor/{commands,history,gizmos,inspector,validation,versions}
  world/{tiles,traffic,links}
  factory/
  warehouse/
  cargo/
  port/
  rail/
  datacenter/
  theater/
  ui/
packages/contracts/{openapi,events,twin-v2}
services/core/.../{twin,rail,telemetry,simulation}
services/engine/atlas_engine/{spatial,traffic,rail,simulation}
assets/3d/{source,generated,materials,manifest,licenses}
scripts/3d/{build_assets,validate_assets,profile}
data/{scenes,scenarios,road-graph,rail-graph}
tests/{3d,e2e,load,fixtures}
docs/3d/
```

Adaptar ao estado real do repositório. Não duplicar scenes ou stores antigos; migrar antigas interfaces gradualmente com teste de regressão e feature flag de rollout local se necessário. Remova código morto só após equivalência funcional. Evite um componente gigante com milhares de linhas, use funções determinísticas, recursos compartilhados, contextos estreitos e testes.

## 2.4 Contratos

Estender `SceneSnapshot` original com schema versionado; oferecer conversão do schema anterior e teste. Modelo de referência (nomes podem variar via ADR):

```ts
type TwinContext = "OPERATIONAL" | "SIMULATION" | "EDITOR_DRAFT";
type Provenance = "OBSERVED" | "SIMULATED" | "ESTIMATED" | "STATIC";
interface TwinSnapshotV2 {
  schemaVersion: 2;
  sceneId: string; tenantId: string; siteId: string;
  context: TwinContext; sceneRevision: number; layoutVersion: string;
  cursor: string; logicalTimeMs: number; runId?: string;
  coordinateFrameId: string; assetManifestVersion: string;
  entities: SceneEntity[];
}
interface SceneEntity {
  id: string; domainRef?: { type: string; id: string };
  assetRef: string; assetVersion: string;
  parentId?: string; classification: "OPERATIONAL" | "DECORATIVE";
  pose: { positionM: [number,number,number]; rotationQuat: [number,number,number,number] };
  bboxM: [number,number,number]; state: string; provenance: Provenance;
  entityRevision: number; motion?: MotionSpan;
}
interface MotionSpan {
  startMs: number; endMs: number; pathRef?: string; action: string;
  resourceIds: string[]; interpolation: "LINEAR" | "PATH" | "STEP";
}
```

- INT-01: API de cenas: listar sites, snapshots pagináveis/por setor quando necessário, deltas, manifest, detalhes autorizados, rascunhos, versões, validação, aprovação/publicação, exportação e cenário a partir da versão. Usar contratos do core em `/api/v1/twin/...` e endpoints rail/metrics coerentes. OpenAPI/JSON Schema validado, não tipar como any.
- INT-02: eventos com eventId, tenant/site, aggregateId, sequence/cursor, schemaVersion, contexto, runId, logicalTime, versões e correlationId. Tipos de referência: LayoutVersionPublished, EntityAdded/Removed, PoseChanged, MotionStarted/Completed/Interrupted, ResourceStateChanged, CargoAttached/Detached, ZoneEntered/Exited, RailBlockReserved/Released, AssetVersionChanged, ScenarioCheckpointCreated. Eventos imutáveis e deduplicados; detectar gap e resync de snapshot; não assumir ordem global entre agregados.
- INT-03: scene revision otimista, drafts/commands idempotentes, autorização por tenant e objeto. Nenhuma edição do layout ativo em run congelado. Entidades e vínculos apagados com dependência ativa retornam conflito; sem órfãos.
- INT-04: distinguir `preview` local, `pending`, `confirmed`, `rejected`; ocorrência de rede não se torna sucesso. Métrica tem unidade, timestamp, origem, estado freshness e definição. Dados operacionais e de simulação não se mesclam.
- INT-05: utilizar origem geográfica WGS84 lon/lat com conversão local métrica documentada; render X/Z plano horizontal, Y vertical, origem de cada site. Para mapa macro usar transformações/chunks/origin rebasing, evitando perda de precisão de ponto flutuante em escala regional. Packing em mm e g inteiros no validador; converter m no visual. Quaternions normalizados, hierarquia local/mundo e handedness testadas. Sem escala física implícita.
- INT-06: browser ↔ worker em schema tipado, frame/run/version, cancelamento e descarte de mensagens antigas; transferir buffers quando apropriado. Não enviar snapshot gigante a cada frame. Container lifecycle, caches e assinaturas encerrados ao trocar de cena/org/run.
- INT-07: persistir layout draft/version, asset registry, bindings, parâmetros e checkpoints/results via storage/core; referências incluem checksum e versão. Schema de run congelado inclui layout, algoritmo, asset manifest, seed e modelo de constraints.
- INT-08: snapshot mínimo por área e streaming de chunks/tiles com cache por tenant/version; fallback em rede lenta. Importação/exportação não expõe segredo, credenciais, dados de outro tenant ou caminho local. Vetar GLB malformado, externos não autorizados, texturas excessivas, scripts e payloads desproporcionais. Quota e validação no servidor.

---

# 3. Motor de modelagem e pipeline de assets

## 3.1 Qualidade artística e técnica

O motor deve fornecer assets originais e reconhecíveis, não apenas caixas substituindo cada máquina. Procure geometria semanticamente correta: estrutura, componentes funcionais, detalhes próximos, juntas, rodas, braços, trilhos, tubos ou grelhas quando relevantes. PBR metálico/roughness/normal onde útil, acabamento industrial coerente, contraste e escala humana, poucas superfícies excessivamente brilhantes. Sem texturas de logotipos industriais protegidos. Sem dependencia de arquivo remoto no caminho de abertura.

Fontes Blender .blend geradas/reproduzíveis ou scripts Python parametrizados, mais GLB/implementação procedural quando adequado. Acabamentos e materiais compartilhados. Variações por dimensões do domínio sem deformar componentes mecânicos: ex.: extensão de rack muda quantidade de módulos; volume interno do caminhão é medido no collider e não pelo visual externo.

## 3.2 Catálogo mínimo de famílias

Requisito ASSET-01: implementar pelo menos 38 famílias reconhecíveis e reutilizáveis, agrupadas abaixo (os subtotais são mínimos de famílias, não de instâncias). Variações de cor/tamanho não contam como famílias diferentes. Registrar render de catálogo em três vistas, wireframe e orçamento. Para itens articulados, criar movimento verificável no viewer de assets.

| Grupo | Famílias obrigatórias |
|---|---|
| Industrial (8) | robô de 6 eixos estilizado, CNC enclausurada, prensa, esteira reta/módulo, esteira curva, estação de inspeção, bancada/assembly, painel/sensor industrial |
| Armazém (8) | rack porta-paletes, palete, caixa, empilhadeira com mast/lift, AMR, AGV rebocador, AS/RS stacker crane, doca com porta/rampa |
| Rodoviário (5) | furgão utilitário, caminhão rígido, cavalo mecânico, semirreboque, sinalização/semáforo |
| Portuário (5) | contêiner paramétrico 20/40', navio porta-contêiner, guindaste STS, RTG/RMG, terminal tractor |
| Ferroviário (4) | locomotiva, vagão plataforma, trilho com desvio, sinal ferroviário |
| Data center (5) | rack 42U/variante, servidor rackmount, switch, UPS, unidade de refrigeração |
| Ambiente (3) | galpão modular, edifício administrativo, via/calçada/infraestrutura modular |

Total mínimo: 38 famílias. SHOULD: rebocador marítimo, estação de recarga AMR, pessoa/operador rigado, carreta refrigerada e veículo de manutenção. Não usar silhuetas ou assets de jogos existentes.

## 3.3 Registro e convenções

- ASSET-02: `AssetManifest` com ID estável, versão, fonte/autor/licença, checksum, bounding box, escala original, unidade, pivot, up axis, LODs, limites de triângulos, texturas e tamanho, collider proxy, sockets (grip, tow, load, wheels, doors, track), materiais, clips, joints e regras de variação. Vincular família a tipo de domínio e variantes.
- ASSET-03: cada família estática tem LOD principal e versão simplificada funcional (geometry simplification ou modelo procedural alternativo); distant proxy/billboard para mundo onde pertinente. Articulados mantêm hierarquia e sockets críticos mesmo nos LODs próximos; distantes podem ter proxy sem simulação física individual.
- ASSET-04: scene graph de máquinas/veículos inclui subpartes nomeadas, pivôs e limites cinemáticos (ângulos, extensão, velocidade representativa). Animar transformações com valor físico/estado da operação. Portas e forks, trolley/hoist/spreader, eixos/rodas, braços e conveyors têm pontos de contato consistentes.
- ASSET-05: validar GLB/manifest automaticamente: esquema, recursos locais, arquivos, dimensões/escala, bounds finitos, licença, triângulos, textura, animações, pivots, colisores, sockets. Falha de modelo obrigatório impede gate. Fallback temporário visível (carregando/asset indisponível), nunca contar placeholder como concluído.
- ASSET-06: scripts para geração headless (Blender background ou procedural), exportação, compressão, thumbnails e reimport; versões de ferramentas fixadas. Se Blender não instalado, gerar assets equivalentes proceduralmente e manter fonte reprodutível; declarar decisão. Não exigir Blender/runtime no usuário final.
- ASSET-07: otimizar com instancing de variantes por material, atlas quando útil, cache de loader com referência/TTL, texturas 1K/2K conforme orçamento, evitar milhares de materiais, descarte de geometria/material/textura e workers ao sair. Não bakear labels únicos por entidade.
- ASSET-08: criar visual Asset Library com filtros, busca, thumbnail, preview orbitável, dimensões, variante, triângulos, status, licença, clips e botão inserir (quando autorizado). Preview não carrega todas as malhas simultaneamente.

### Orçamento inicial por asset (teto de referência, ajustar via ADR antes das medições)

| Categoria | LOD0 | LOD1 | LOD2/proxy | Texturas por asset único |
|---|---:|---:|---:|---:|
| caixa/palete/sinal | 1.500 tris | 400 | 100 | atlas compartilhado |
| rack/esteira modular | 8.000 | 2.000 | 400 | até 1K compartilhada |
| máquina/AMR/empilhadeira | 35.000 | 9.000 | 1.500 | até 2K |
| veículo/caminhão/locomotiva | 60.000 | 15.000 | 2.000 | até 2K |
| navio/guindaste/ASRS | 100.000 | 25.000 | 4.000 | até 2K |
| prédio/rack data center | 30.000 | 7.000 | 1.000 | até 2K |

Meta de catálogo compactado ≤ 250 MiB (sem fontes Blender) e carga inicial da primeira cena ≤ 30 MiB de assets cache frio, excluindo bundle e mapa opcional; medir. Carregamento progressivo com indicação real. Exceção a polígonos/tamanho pode ser válida quando justificada e orçamento global mantido. Não criar centenas de texturas 4K por padrão.

---

# 4. Física, cinemática, navegação e simulação

## 4.1 Separação de modelos

**Camada L0**: domínio transacional/eventos discretos (estoque, recurso, alocação, tempo).
**L1**: planejamento espaço-temporal (grafo/navmesh, reservas, colisões simplificadas).
**L2**: física local/operacional (Rapier, rigid bodies, constraints, queries), limitada por zona.
**L3**: interpolação/animação gráfica — apresentação, não autoridade.

- PHY-01: gravidade e unidade SI em mundo local, fixed timestep inicial 1/60 s em modo interativo físico; orçamento máximo de substeps por frame, acumulação limitada, não usar delta variável diretamente no solver. Em simulação em lote/avançada, operar eventos e reservas de L0/L1, não calcular um milhão de passos de física para cada hora simulada. Render usa interpolação entre ticks; se lag acima do orçamento, sinalizar e reduzir fidelidade, nunca avançar silenciosamente o estado incorreto.
- PHY-02: bodies STATIC/KINEMATIC/DYNAMIC; colisores simples (box/capsule/convex) separados do mesh, layer masks, broad phase do engine, sensor triggers e sleeping. Evitar collider trimesh em objetos dinâmicos. CCD em objetos rápidos selecionados quando necessário; medir tunneling no fixture. Static layout não reage a forças e bodies cosméticos não alteram recursos.
- PHY-03: joints prismatic/revolute e limites de movimento para portas, lifts, trolley, hoist, mast, braços, acoplamentos representativos. Grip/attach/detach de carga com ownership único. Não criar carga duplicada ao acoplar; só transferência confirma ownership no contexto de simulação/domínio.
- PHY-04: cinemática inversa simplificada para braço robótico (cadeia de 6 graus quando representativa, solver CCD/FABRIK/analítico conforme rig, limites de articulação e tolerância de ponta). Validar alvo alcançável; rejeitar posição fora do envelope e solução com interferência conhecida. O solver não controla robôs reais.
- PHY-05: simulação local de contato, apoio, desprendimento e colisão em cenas de demonstração, com massa/fricção/restituição sintéticas configuráveis. Modelo de frenagem/curva para carga é ilustrativo, não análise de risco de transporte. Eventos possuem origem SIMULATED e parâmetros/versão.
- PHY-06: teste estático/analítico: objeto apoiado permanece dentro da tolerância medida, colisão proibida não é salva como layout válido, objeto em queda tem comportamento coerente com g/dt modelado, junta respeita limites, agarrador não duplica objetos, step/cancelamento preserva consistência. Fixar seeds e versões quando possível, mas não prometer bit-identical WASM/GPU floating point entre máquinas. Hash do log lógico normalizado deve ser determinístico; poses visuais comparadas por tolerância documentada.
- PHY-07: painel de debug opcional para body/collider/joint, hit ranges, nav graph e origem; desligado por padrão e sem dados proibidos. Execução de physics worker isolada, mensagens de erro informativas, fallback cinemático rotulado.

## 4.2 Navegação espacial e tráfego

- NAV-01: grafo dirigido por zona (corredores, faixas, interseções, docas, trilhos), nós/arestas com largura, sentido, capacidade, custo/duração, tipo de agente elegível e posição. Navmesh opcional para áreas abertas delimitadas; grafo é referência determinística. Sem atravessar racks, paredes, obstáculos ou áreas interditadas.
- NAV-02: busca A*/Dijkstra com heurística admissível quando A* proposto como ótimo; validar caminho, portas, distância e capacidade independentemente. Sem caminho = bloqueio explícito, não teletransporte. Cache por layout/obstacle version e perfil; invalidar em mudanças.
- NAV-03: reservas espaço-temporais simples (node/edge + intervalo, política de conflitos de ida/volta, prioridade/aging) para agentes; deadlock detectado com wait-for graph/timeouts e resolução determinística por recuo/replanejamento permitido. Não resolver por apagar demanda ou mover objeto sem aresta.
- NAV-04: agente virtual tem máquina de estados idle/assigned/en_route/waiting/picking/delivering/charging/maintenance/blocked, capacidade, velocidade e bateria se robotizado, tarefa/ownership, rota e histórico. Tarefa requer recurso; concorrência preserva exclusividade. Regras de carga/tempo ligadas ao engine.
- NAV-05: steering local/max velocity/acceleration e path following, suavização dentro de área navegável; posicionamento em intervalo de movimento, colisores/sensores de proximidade. Planejamento de percurso e bloqueios é autoridade de conflitos; steering visual não concede recurso. Não alegar colisão zero garantida para mundo físico real.
- NAV-06: tráfego rodoviário sintético com veículos seguindo faixas/polilinhas, distância mínima parametrizada, cruzamentos/semáforo virtual, filas, incidentes, restrição de via e ETA estimado. Modelagem simplificada de car-following; conflito de interseção por reserva de recursos. Comparar tempo de fluxo livre vs congestionado e explicar atrasos.
- NAV-07: prioridade por tarefa e política configurável, bateria/recarga para AMRs e tarefas de reabastecimento quando modeladas. Limites de tempo, cancelamento, rastreabilidade de não atendidos. Detector de starvation em fixtures.
- NAV-08: separar 1.000+ agentes lógicos simulados de 100–200 objetos articulados/próximos fisicamente ativos. Escala distante via LOD/proxy e stepping agregado; não prometer 1.000 corpos rígidos complexos em 60 FPS no notebook do usuário.

---

# 5. Experiência visual: Twin Workbench e Scene Studio

## 5.1 Interface e interação

- UX3D-01: interface própria premium, industrial, navegação existente Atlas, área de trabalho centrada no viewport, toolbar contextual, árvore de entidades recolhível, inspector à direita, timeline inferior quando necessária; informações integradas sem repetir títulos/cards vazios. Tema escuro/grafite e claro, tipografia legível, contraste, estados semânticos com texto/ícone, sem excesso de gradientes/sombras.
- UX3D-02: ferramentas Orbit, Pan, Zoom, Home, Top, Front, Side, Isometric, Focus Selection, Fit Scene, corte/plano de clipping e ocultar camadas. Câmeras macro e local guardam contexto. Picking via raycast filtrado por layers/instancing ou estrutura espacial, selection outline com custo controlado, hover/tooltip quando útil. Multi-select/clear, busca por ID, atalho Esc para cancelar.
- UX3D-03: inspector mostra ID, módulo, status, versão, dimensões, tarefa, eventos, fonte de métrica, KPIs relevantes, links e comandos autorizados. Estado "não disponível" vs zero vs estimativa. Não exibir controles inertes. Alterações exigem feedback e erros específicos; no viewer read-only não aparece edição indevida.
- UX3D-04: usar transições curtas, câmera eased sem provocar desorientação, redução de movimento, atalhos documentados e alternativa de teclado/lista/2D. Desativar navegação/captura de teclado fora do foco. Mobile prioriza inspeção/tabela, desktop editor completo. Respeitar tamanhos de tela e zoom browser.
- UX3D-05: padrões próprios para cards de equipamentos, servidores, tarefas e modelos; ícones e thumbnails reais do asset, não imagem decorativa aleatória. A UI toda deve conservar o padrão dos módulos de base, sem parecer outro sistema.
- UX3D-06: contexto WebGL perdido, GPU indisponível, falha de asset, stream desconectado e job em andamento possuem fallback informativo e recuperação. Operação principal permanece disponível via view 2D/fluxo original.

## 5.2 Scene Studio — editor profissional de layouts

- EDT-01: editor de cenas com biblioteca pesquisável, árvore hierárquica, grid, criação/remoção por comando, seleção múltipla, duplicação e grupos. Drag-and-drop opcional equivalente a controles com teclado/formulário. Modelos, materiais e variantes através manifest; cena com unidade e frame explícitos.
- EDT-02: gizmos translate/rotate/scale, eixos local/global, snap linear/angular, alinhamento por borda/centro, distribuição, inputs numéricos e lock por eixo; escala de entidade física não pode mudar dimensões de produto/equipamento sem variante/validação. Matriz pai-filho, reparent preservando world transform quando solicitado, prevenir ciclos.
- EDT-03: propriedades de layout, dimensão, collider, zonas de trabalho/interdição, ports/sockets, lanes, nós/arestas, categoria estática/dinâmica, ligação autorizada ao domínio. Import/export de GLB para assets próprios e JSON versionado de cena com dependências/licenças; exportação não carrega credenciais. Validar limites de tamanho/complexidade e conteúdo malformado.
- EDT-04: command pattern reversível com undo/redo (mínimo 50 comandos), agrupamento de drag por gesto, transações de múltiplas mudanças, hotkeys, dirty state, autosave de draft com debounce e controle otimista. Conflito de versão não sobrescreve outro editor; apresentar diff/recarregar/duplicar draft. Histórico persiste versão publicada e autoria.
- EDT-05: validador layout independente do gizmo: finitude, bounds/layout, colisões duras (AABB/OBB conforme rotação suportada), corredores/acessos, capacidade de racks/bins, slots/chão/suporte, nós desconectados, entidade duplicada, domínio pertença, áreas operacionais em uso. Diferenciar warnings de violações duras. Não usar visualização de collider como única validação server-side.
- EDT-06: estados DRAFT/VALIDATED/PENDING_APPROVAL/PUBLISHED/ARCHIVED, revisão, diff, aprovação por papel, publicação com If-Match/version. Mudança que afeta estoque/tarefas atuais requer migração válida ou rejeição. Versionar, reverter criando nova revisão, não eliminar histórico. Cenários antigos continuam com versão congelada e assets disponíveis.
- EDT-07: criar cena/site de teste a partir de template ou vazio, inserir máquinas/racks/docas/grafo/áreas, configurar capacidade e vínculos a dados de laboratório, validar, publicar e iniciar cenário. Fluxo end-to-end real com backend. Não alegar editor de qualquer uso 3D; escopo industrial paramétrico.
- EDT-08: modo Preview/Simulation/Edit claramente separados; alterações em simulação não sujam layout ativo. Visualização de erros espaciais com localização e razão; seleção acessível via árvore/tabela mesmo sem GPU.

---

# 6. Ambientes 3D: requisitos detalhados

## 6.1 Network World — mundo industrial integrado

WORLD-01: região sintética georreferenciada inspirada em Campinas e corredor logístico ao terminal, sem reproduzir propriedade particular. Usar mapa original/offline, camada de vias, lanes ferroviárias e marítimas abstratas, edificações, relevo simplificado próprio, complexos industriais, CDs, porto, pátios, estacionamentos, vegetação e infraestrutura. Identificar dados sintéticos permanentemente quando aplicável. Foco no mundo operacional e interiores, não construir um jogo de exploração livre sem dados.

WORLD-02: tiles/chunks/LOD por proximidade e frustum, streaming incremental com limite, origin rebasing; seleção no mapa abre gêmeo local com mesmas IDs, site e tempo. Não tentar renderizar toda região em detalhe de fábrica simultaneamente.

WORLD-03: navegação rodoviária de veículos entre instalações, filas/ETA e lane closure, transbordo ilustrado; rotas baseadas no grafo validado, trilha e status. Clique no veículo → viagem/carga/paradas, site → interior. Distância e velocidade em unidades claras; se rota sintética, não prometer navegação GPS.

WORLD-04: ciclo dia/noite configurável pelo relógio simulado, clima ilustrativo (sol, chuva, neblina) com controle de qualidade e redução de efeitos. Alterar clima só afeta capacidade/tempo se regra explícita do cenário definir; não confundir animação meteorológica com previsão.

WORLD-05: selecionar pedido e destacar caminho multimodal de ponta a ponta, progresso e transições; nenhuma entidade simultaneamente em locais incompatíveis. Visão 2D de rede e filtros intactos. Tour de câmera opcional não substitui navegação interativa.

**Aceite:** 3 sites em escala local e rede conectada, 20 veículos/cenário, bloqueio de via válido, seleção de pedido com linha do tempo do core, navegação macro/local/retorno preserva contexto e memória. Distâncias derivadas do grafo.

## 6.2 Smart Factory — linha de produção articulada

FAC-01: planta com layout e zonas (recebimento, buffers, preparação, CNC, prensa, montagem, inspeção, expedição); equipamentos ASSET-01, conduítes/painéis/esteiras reconhecíveis, indicadores de alerta, acesso e zonas proibidas. Cada máquina vincula work center, operações, turno, manutenção e estado.

FAC-02: peça/lote/palete segue sequência de operação e eventos de movimentação; jobs de produção governam início/fim, filas, disponibilidade e saída. Máquina não produz sem ordem aprovada/insumo elegível em operação; cena pode simular em namespace isolado. Buffers visíveis e medidos, capacidade impõe espera.

FAC-03: braço articulado executa pick → attach → move → place → detach com alvo, limites, tempos e sockets. Evitar atravessar área interdita/objetos modelados; se alvo inviável, tarefa bloqueada/replanejada. Prensa desliza no eixo de trabalho, CNC portas/spindle estilizados, inspeção marca resultado do domínio; operador virtual e AGV percorrem caminho válido.

FAC-04: interrupção máquina em t programado interrompe ciclo com política de pausa/reinício definida pelo cenário, filas se acumulam, ativo indisponível não recebe novo job. Replanejamento gera proposta (core aprova). Gantt e OEE com dados válidos, sem inventar métricas.

FAC-05: seleção de equipamento abre status, ordem atual, fila, histórico, disponibilidade, consumo energético estimado quando parametrizado, causa de falha. Heatmap de utilização/tempo, corte do galpão, modo top-down, rótulos de segurança sintéticos.

**Aceite:** KIT-A (BOM original), 2 linhas e 6+ estações, 1 braço articulado + 2 AGVs, consumo e 20 kits conservados, inspeção bloqueia/libera, cenário com máquina indisponível não produz na janela, resultado e cena conferem com backend/replay.

## 6.3 Robotized Warehouse — automação e intralogística

WHD-01: armazém modular com racks, níveis, corredores, docas, áreas de staging, zonas de recarga, esteiras e AS/RS. Renderizar capacidade e ocupação por bin/lote, não desenhar caixas aleatórias sem vínculo; agregação declarada quando 1 mesh representa várias unidades. Itens bloqueados/validade via legenda.

WHD-02: AMRs/AGVs executam missões transportando carga entre posições, com fila, capacidade e recarga simulada, reserva de corredor e deadlock recovery; empilhadeira levanta garfo, acopla palete e segue trajeto. Equipamento exclusivo por tarefa, carga não duplicada.

WHD-03: stacker crane AS/RS move-se horizontal/vertical dentro de corredor, garfo telescópico e slots; recurso não comanda dois movimentos simultâneos. Operação respeita sequência e posição de origem/destino. Picking baseado em reservas, exceção short pick e cancelamento.

WHD-04: plano de picking/pallet movement sobre grafo com caminho ótimo/viável conforme algoritmo; simular congestionamento e comparar políticas de agrupamento. Leitura de código de barras fictício via input/scan simulado com validação ID; não exigir câmera/sensor real.

WHD-05: inspector bin/SKU/AMR, posição lógica, tarefa, rota, próxima parada e ocupação. Heatmaps derivados de evento por intervalo, mapa de corredores, cortes/ocultar níveis, busca/destaque e filtros.

**Aceite:** 120 bins no demo e 1.000+ no stress; 20 robôs/veículos internos no demo, fixture de cruzamento bloqueado e deadlock; short pick cria exceção; AS/RS não duplica palete; quantidades e eventos reconciliados; picking respeita corredor.

## 6.4 Cargo Engineering — veículos e validação espacial

CARGO3D-01: modelos paramétricos originais do furgão utilitário, caminhão rígido, cavalo mecânico e semirreboque, com cabine, chassis, rodas/eixos, suspensão representativa, portas e compartimento interno. Medir dimensões internas, abertura, obstáculos, regiões de apoio e eixos em frame definido. Sem uso de modelo de fabricante protegido.

CARGO3D-02: visual cutaway, transparência, paredes ocultáveis, vista explodida puramente gráfica, câmera interna, grade métrica e replay de carga/descarga. Cada pacote na posição/rotação do resultado validado ALG-05 original; comparar bounds e backend. Mostrar itens não alocados com motivo.

CARGO3D-03: aproveitar validador geométrico original: AABB dentro do compartimento, rotações permitidas, interseções, área de suporte, massa total, empilhamento/fragilidade, acesso conservador pela porta, item único. Não usar Rapier/render como substituto do packing solver. Edição manual MUST nesta expansão: preview move/rotate/snap, server valida, salvar versão somente se viável, destacar objeto e razão de rejeição. Nenhum plano inválido aplicável.

CARGO3D-04: centro de massa `r_cm = sum(m_i*r_i)/sum(m_i)` para conjunto conhecido; incluir tara e seus parâmetros quando disponíveis, separar centro de massa da carga vs veículo/carga. Estimativa simplificada da distribuição longitudinal em dois apoios: para distância L>0 e centro x entre apoios, reação traseira W*x/L e frontal W-reação traseira, conforme modelo. Para configurações articuladas/múltiplos eixos sem modelo calibrado, mostrar zonas de massa ou N/A em vez de inventar carga exata por eixo. Limites sintéticos/modelados, nunca homologação.

CARGO3D-05: laboratório isolado de comportamento de carga em frenagem/curva com estado inicial validado, massa, fricção e aceleração sintéticas, timestep fixo, visualização de movimento/contato/deslizamento. Não declarar segurança da carga real, resistência estrutural, amarração certificada ou suspensão projetada. Resultado é indicador experimental, não liberação de veículo.

CARGO3D-06: medidores peso/volume/zonas de massa, centro de massa visual, lista de restrições, sequência de descarregamento e comparação baseline/solver; relatório com parâmetros, versões e limites.

**Aceite:** fixture de encaixe exato, colisão, suporte, fragilidade, invalid rotation e excesso de massa; 200 pacotes com validador; edição inválida rejeitada; cálculo de centro/apoios em exemplo analítico; carga e embalagem sem duplicação; experimento de frenagem não altera plano operacional.

## 6.5 Port Digital Twin — terminal multimodal de alta complexidade

PORT3D-01: porto próprio com água/cais, berços, gate, pátio bay-row-tier, via, guindastes STS e RTG/RMG, terminal tractors, contêineres 20/40', navios porta-contêineres com slots e área ferroviária. Geometrias de contêiner respeitam modelo de slots, dimensões e suporte. Nada de hidrodinâmica naval real.

PORT3D-02: ciclo de guindaste: deslocar gantry/trolley, baixar/alinhar spreader, attach contêiner elegível, elevar, mover, baixar, detach/confirmar no destino. Usar limites e intervalos do recurso, interlocks simplificados de cenário, evitar colisões e duplicação. Posição permanente após evento. Não mover contêiner inferior com carga por cima sem rearranjo.

PORT3D-03: navio atracado em recurso berço durante janela, animação de aproximação representativa; slots de navio, capacidade abstrata e ordem de movimentação. Escala atrasada altera fila e disponibilidade de guindaste; não declarar estabilidade naval ou plano certificado.

PORT3D-04: gate/check-in/check-out, pátio, transferências rodovia-ferrovia-porto, buffers e fila. Cada contêiner tem um dono/local ou estado de trânsito; registrar chain of custody, movimentos em progresso, timestamp e tarefa. Não criar segunda malha operacional com mesmo ID em dois sítios.

PORT3D-05: seleção de contêiner, guindaste, caminhão e navio, busca bay-row-tier, filtros por status, ocupação, dwell time, movimentos/h e fila, animação sincronizada com evento; mapa top-down e tabela existente continuam.

**Aceite:** carregar e descarregar 1 escala fictícia com 20+ movimentos de contêiner; 2 guindastes sem overlap de recursos, rejeitar slot ocupado/stack inválida, reproduzir atraso de berço e transbordo rastreável no core. Fixtures stress de 2.000 contêineres visualizados com instancing.

## 6.6 Rail Yard — nova operação ferroviária simulada

RAIL-01: extensão do core (não somente animação) com RailTerminal, TrackNode, TrackSegment/Block, Switch, Train, Wagon, Consist, RailService, Schedule, BlockReservation, RailMove e Transfer; tenant/site/version. Grafo direcionado métrico com capacidade, direção, velocidades sintéticas, janelas, desvios e compatibilidade de comprimento. Import fixture validado. Não é sinalização operacional certificada.

RAIL-02: locomotiva/vagões com rodas, chassis, acoplamentos e carga; composição ordenada com comprimento, massas e IDs únicos, acoplamento/desacoplamento em área planejada e com trem parado no modelo. Sem vagão em duas composições/contêiner em dois lugares.

RAIL-03: despacho por rota/horário com reserva exclusiva de bloco e configuração de desvio, validade temporária, liberação após cauda liberar restrição, parada/espera se bloco ocupado. Interlocking lógico simplificado; conflitos independentes validados. Ocupação de quilometragem/trecho considera comprimento de composição. Sem atravessar via incompatível ou inverter sentido sem procedimento modelado.

RAIL-04: visual movimento ao longo de curva do grafo (arc-length), bogies/rodas orientados, distância entre vagões preservada, ao trocar trecho não saltar, sinais virtuais refletem reserva. Desacoplar e recompor pelo comando de domínio.

RAIL-05: agendamento integrado ao terminal/CD, carregamento de contêiner por guindaste, transferência de posse/disponibilidade, ETA, tarifa de lane e handling, atrasos e incidentes. Solver de alocação/intervalos OR-Tools ou heurística com validador independente. Rail usa custo e pedido originais sem dupla contagem.

RAIL-06: UI de composição, agenda, diagrama de blocos, pátio 3D, inspeção do vagão/carga, histórico e alternativa 2D. Operações de trem são somente no laboratório/simulação, sem controle ferroviário real.

**Aceite:** dois trens em linha com trecho único aguardam/conseguem alternar sem reservar bloco concorrente; desvio bloqueia rota, replanejamento explícito; 10 vagões e transbordo rodovia→trem→porto sem duplicação; composição, sinal e posição visuais conferem com reservas.

## 6.7 Data Center Digital Twin — infraestrutura observável

DC-01: ambiente de racks com unidades U, servidores, switches, cabeamento estilizado, UPS, refrigeração, corredores quente/frio conceituais. Modelo lógico de Rack, RackUnit, Equipment, ServiceBinding e Link. Validar posição U, profundidade/compatibilidade simplificada e vínculo unívoco, sem alegar inventário físico real. Equipamentos do atlas local mapeados a infraestrutura lógica; rótulo explícito.

DC-02: adapter somente leitura de métricas do próprio ambiente (core, engine, broker, DB, cache, serviços/containers quando fontes autorizadas disponibilizadas). CPU, memória, tráfego/latência, disco, filas, pool, saúde e uptime com unidades, origem, timestamp e stale. Priorizar Micrometer/Prometheus existentes, não montar Docker socket privilegiado no frontend/core sem necessidade. Sem shell exposto.

DC-03: diferencial entre estado OBSERVED (métrica realmente consultada), ESTIMATED (derivação com fórmula), SIMULATED (fixture de temperatura, energia, refrigeração ou falha), STATIC (inventário). Métricas não disponíveis = N/A/offline, nunca random. Visual fluxo de ar e energia apenas esquemático, sem CFD ou capacidade elétrica certificada.

DC-04: rack cutaway, níveis U, seleção de servidor, luzes semânticas, links no grafo de dependência, alertas e painel de séries temporais, filtros por serviço/estado/fonte. Clique abre detalhe autorizado; não oferecer reboot real. Falhas de demonstração simuladas no namespace de cenário; teste de indisponibilidade de worker em ambiente dev autorizado observa métrica verdadeira quando disponível.

DC-05: preservar controle de acesso, quotas e cardinalidade de métricas; não vazar hostname, IP, token, query ou dados internos de terceiros. Racks/serviços de outro tenant não acessíveis. Não sincronizar infraestrutura física real.

**Aceite:** rack de referência 42U com 8+ equipamentos e colisão de U rejeitada; core, worker, broker e DB mapeados; fonte observável responde com valores reais ou N/A comprovado; incidente simulado não aparece como falha real; snapshot/reload consistente, sem credenciais no browser.

## 6.8 Simulation Theater — orquestração temporal integrada

SIM3D-01: cenários a partir de snapshot/layout/asset version, modos operador/simulação/editor separados. Event log e checkpoints persistidos, cursor/sequence, controle play/pause/step/seek, speeds 0.5x/1x/5x/20x, janela de tempo e inspeção causal. Seek carrega checkpoint adequado + deltas, não precisa simular todas as frames intermediárias.
SIM3D-02: engine original SimPy + estados de espaço/recursos, cenários e parâmetros documentados. Duração lógica decide início/fim; animação usa intervalo lógico. Evento interrompido cancela transição e reconcilia posição/tarefa. Tempo de tela pode ser diferente do tempo do cálculo batch; labels precisos.
SIM3D-03: comparar baseline vs alternativa com mesma demanda, snapshot, regras, seed/parâmetros; KPIs custo/OTIF/lead time/throughput/ocupação/espera e pendências. Timeline alinhada, duas vistas simultâneas SHOULD conforme memória. Cenas só mudam após evento e seleção de contexto.
SIM3D-04: rastrear um pedido/lote/contêiner por sites, modos e recursos; replay de incidentes e cadeia causal, freeze/replanejamento conforme plano original. Resultados do solver não aprovados automaticamente. Salvar relatório JSON/CSV e screenshot/trace com origem e versão.
SIM3D-05: cancelamento de run/job real, sem effect leakage operacional; histórico preservado, versão antiga reabre com asset manifest correspondente. Replay lógico normalizado reproduz a mesma cadeia de eventos para fixture determinística; tolerância de pose explicitada.

**Aceite:** execução integrada de 24h e 7 dias, pelo menos 10.000 eventos no cenário de escala, seek t+/- compara snapshot a reconstrução independente, pause congela playback, run de incidente e baseline preservam estado operacional antes/depois e métricas auditáveis.

---

# 7. Cenários, fixtures e dados de teste

## 7.1 Datasets reprodutíveis

Reutilizar tenant, sites, pedidos, SKUs, BOM KIT-A e fixtures do plano base. Acrescentar IDs de modelos/cenas estáveis, layouts e grafos. Seeds versionadas e roteamento offline. Namespace distinto para simulação, teste e operação fictícia. Reexecução de seed não duplica pedidos/equipamentos. Motivos de dados sintéticos visíveis. Não modificar fixture existente apenas para fazer benchmark passar.

| Perfil | Conteúdo mínimo | Propósito |
|---|---|---|
| unit/micro | 1 fábrica, 1 corredor, 2 máquinas, 2 robôs, 1 caminhão/12 caixas, 2 trilhos/blocos, 1 guindaste, 1 rack de servidores | Casos calculáveis manualmente e CI |
| demo | rede 2 fábricas, 2 CDs, terminais origem/destino simplificado, pátio ferroviário, data center lógico; 120 bins, 20 veículos rodoviários, 20 agentes internos, 100 contêineres, 10 vagões, 1+ trens, 8+ equipamentos data center | Demonstração E2E; não exige render simultâneo de todas as cenas |
| stress | 10.000 instâncias estáticas no mundo/cena de referência, 1.000 bins, 2.000 contêineres, 1.000 agentes lógicos, 100–200 objetos dinâmicos próximos, 10.000+ eventos, 200 pacotes | Testar escalabilidade, filtros, memória e limites |
| infeasible | layouts e recursos com sobreposição, grafo desconectado, fila saturada, caixa impossível, slot ocupado, alvo de robô fora do alcance, bloco ferroviário em conflito | Rejeição explícita sem alteração indevida |

Escala de agentes lógicos é distinta de contagem de objetos renderizados e corpos físicos. Documentar cada dado de benchmark: número efetivo de instâncias, triângulos, draw calls, objetos dinâmicos, tiles ativos, tempo lógico e físico, perfil de máquina.

## 7.2 Cenários obrigatórios

| ID | Intervenção | Resultado verificável |
|---|---|---|
| DT-S00 | cadeia base de 24h/7 dias | pedido e custo rastreáveis, baseline e replay |
| DT-S01 | máquina parada em intervalo definido | máquina indisponível, buffer/fila e replanejamento consistente |
| DT-S02 | robô descarrega bateria/rota bloqueada | tarefa espera/recarga/replaneja, carga não duplica |
| DT-S03 | duas missões cruzam corredor estreito | reserva evita conflitos; deadlock detectado e resolvido ou bloqueio explícito |
| DT-S04 | packing com item impossível ou edição colidente | rejeição; não aceitar snap visual inválido |
| DT-S05 | experimento local de frenagem sintética | dinâmica ilustrativa e resultados isolados; plano original intocado |
| DT-S06 | guindaste indisponível ou perda de janela de berço | fila, utilização, dwell, transbordo e atraso medidos |
| DT-S07 | dois trens disputam bloco; desvio indisponível | não ocupação concorrente, espera/replanejamento e timeline |
| DT-S08 | bloqueio de lane rodoviária/congestionamento | caminho válido alternativo ou não atendido explícito, ETA recalculado |
| DT-S09 | incidente de serviço observado (dev) e temperatura sintética | origens distintas, métrica stale e alerta correto |
| DT-S10 | layout inválido, edição concorrente, versão obsoleta | validação/conflito, sem mutação do layout ativo |
| DT-S11 | reset/reconnect durante playback e seek de evento interrompido | estado reconciliado, sem ghost/duplicate, mesmo snapshot lógico |
| DT-S12 | falha combinada fornecedor, máquina, AMR, terminal | efeito em cascata, comparação de KPIs, pendências e plano válido quando possível |
| DT-S13 | sem WebGL, contexto perdido, asset inválido | fallback 2D, erro explícito e recuperação, core íntegro |

Para casos estocásticos, replicações com seeds pareados e versões fixas; preservar resultados não favoráveis, apresentar média, percentis, tamanho da amostra e hipóteses. Não chamar melhoria global de garantida. Para fixtures analíticas, verificar resultado esperado por cálculo/validador separado.

---

# 8. Roadmap executivo — 19 ondas

## 3D-00 — Auditoria, baseline e transição imediata

**Objetivo:** estabelecer o estado real do Atlas, impedir regressões e identificar a melhor arquitetura da expansão.

- 00.1 Inspecionar AGENTS.md, repo, branch, alterações locais, original master plan, status, contratos, auth, snapshots/events, componentes UI, cenas, testes e dados. Não sobrescrever arquivos de usuário.
- 00.2 Subir stack dev, executar smoke e testes disponíveis, enumerar páginas/cenas e funcionalidades realmente presentes. Registrar dependências do plano base ausentes.
- 00.3 Visualizar no navegador as seis cenas originais e telas centrais; screenshot antes, console, rede, anotações sobre modelos, pivôs, iluminação, alinhamento, erros e dados. Conferir referências de softwares próprios disponíveis, sem copiar interfaces proprietárias.
- 00.4 Medir performance baseline em hardware disponível, RAM/VRAM se acessíveis, FPS/draw calls, tamanho de assets, load time e falhas. A ausência de GPU não impede testes lógicos; métricas não medidas ficam NOT_RUN.
- 00.5 Criar inventário, matriz de compatibilidade, proposta de migração, ADRs iniciais e backlog priorizado. Corrigir blockers reversíveis conhecidos desde já e validar.
- 00.6 **Imediatamente após G3D-00, começar a implementar 3D-01.** Não aguardar autorização nem entregar auditoria como fim.

**Gate G3D-00:** estado baseline reproduzível ou blockers verdadeiros identificados, relatório de regressões anterior à expansão, screenshots/trace quando disponíveis, mapa de dependências e próximo passo concreto. Evidência: comandos/exit code, ambiente, SHA e auditoria. Não classificar baseline falho como verde; trate dependência.

## 3D-01 — Arquitetura do motor e contratos

**Depende:** auditoria. **Requisitos:** INT-01–INT-08, PROD-01–06 (infra), UX3D-01–06 (shell).
- 01.1 Estruturar engine compartilhado, store normalizado, renderer adapter, registry de cenas e ferramentas de câmera/picking/inspector.
- 01.2 Estender SceneSnapshot v2 e schema dos eventos; compatibilidade com entidades/cenas v1, conversões de coordenadas, provenance e revisions.
- 01.3 Criar API base de cenas/drafts/snapshots, autorização/tenant, persistência e streaming; integração com auth, outbox, jobs e versionamento do core.
- 01.4 Worker harness, mensagens tipadas, cancelamento, lifecycle, dispose, lazy routes; detecção WebGL2 e fallback 2D.
- 01.5 Testar transformações e igualdade do estado em tabela/mesh, duplicate/gap/reconnect, troca de organização e seleção.

**Gate G3D-01:** uma cena vertical mínima carrega snapshot real, seleção abre entidade, atualização por evento e reload, sem duplicatas/gaps após reconnect; isolamento A/B; fallback 2D; build/lint/types verdes. Não aprovar com dados hardcoded passando por API falsa.

## 3D-02 — Pipeline de modelagem e biblioteca de assets

**Depende:** 01. **Requisitos:** ASSET-01–08.
- 02.1 Definir catálogo, escala, sistema de materiais, pivots, sockets, metadata e convenção glTF.
- 02.2 Implementar geração reproduzível com Blender headless ou procedural, source files, GLB e manifest/checksum; CI valida entradas.
- 02.3 Criar 38 famílias do catálogo com LODs, componentes articuláveis e materiais coerentes. Dividir em subentregas por grupo; começar com fábrica, armazém e carga, depois demais. Modelar formas reconhecíveis e editar detalhes; render catálogo.
- 02.4 Implementar loader/cache local, compressão quando benéfica, progress/errors e Asset Library com preview e inspeção. Tratar limites de GLB e licenças.
- 02.5 Visual QA em três perspectivas e teste de dimensions, collider proxy, sockets e orçamento; corrigir objetos genéricos ou escala errada.

**Gate G3D-02:** no mínimo 38 famílias registradas e renderizadas, validação automática de arquivos/metadados, re-build reproduzível a partir das fontes, ausência de placeholder obrigatório, assets articuláveis com pivots testados. Relatório de triângulos/tamanho/timing e screenshots do catálogo.

## 3D-03 — Motor físico e detecção de colisões

**Depende:** 01, assets básicos de 02. **Requisitos:** PHY-01–07.
- 03.1 Integrar Rapier worker ou adapter local conforme benchmark; fixed timestep, accumulator, layers, colliders simplificados, body lifecycle e render interpolation.
- 03.2 Implementar rigid bodies estáticos/cinemáticos/dinâmicos, triggers, constraints, CCD seletivo, colisões, apoio e controles de debug.
- 03.3 Construir Physics Lab com fixtures queda/apoio, colisão, constraints/limites, attach/detach, cancel/run/step/replay.
- 03.4 Separar física de domínio, impedir writes operacionais; plugar resultados somente em cenário e validador de layout.
- 03.5 Teste de tolerâncias, timestep e perfil de recursos; diagnosticar instabilidade/tunneling.

**Gate G3D-03:** micro-casos analíticos passam, movimentos não ultrapassam limites, ownership único, cenário físico não altera hash de operação, worker encerra/recupera, sem vazamento perceptível em fixture; relatório com tolerâncias, status e vídeos/traces se possível.

## 3D-04 — Rigging, animações e cinemática

**Depende:** 02, 03. **Requisitos:** ASSET-04, PHY-03–04.
- 04.1 Criar rigs para robô, CNC, prensa, esteiras, empilhadeira, AS/RS, portas/rodas, STS/RTG, locomotiva e acoplamentos de vagões.
- 04.2 Implementar clips paramétricos, limites, sockets, IK de braço e validação de alvo; fases de ação e transições interruption-aware.
- 04.3 Integrar motion span com clock e state machine; interromper, pausar e reconstruir pose por estado/tempo. Não usar animação aleatória contínua para representar produção.
- 04.4 Viewer de mecanismo: inspecionar eixos/ranges e executar ação de demonstração isolada. Teste attach/detach de peça/contêiner.
- 04.5 Revisão de proporção e sincronização, análise de clipping. Corrigir rigs com pivôs errados.

**Gate G3D-04:** todos os mecanismos obrigatórios possuem movimentos reconhecíveis e quantificáveis; alvo impossível é rejeitado; pausa/seek/interrupt geram pose consistente; carga acompanha socket sem cópia; nenhum movimento altera estoque por render.

## 3D-05 — Scene Studio e edição profissional

**Depende:** 01–04. **Requisitos:** EDT-01–08.
- 05.1 Layout editor: viewport, hierarchy, library, inspector, transform gizmos e hotkeys; snap, align, numeric fields, multi-select, grouping/reparent.
- 05.2 Modelar zonas, colliders, grafo navegável, pontos de doca, sockets e bindings; validador client preview + server authoritative independente.
- 05.3 Command history, undo/redo, autosave, versões, conflito, diffs, aprovação e publicação; migração/rejeição com recursos em uso.
- 05.4 Importação/exportação versionada de cena/GLB, licença e quota. Editor e modo simulação separados.
- 05.5 Criar template industrial, montar layout do zero, vincular domínio, validar/publicar e criar cenário. Testes Playwright reais de edição/persistência/autorizações.

**Gate G3D-05:** criar site de laboratório via fluxo autorizado, inserir pelo menos 10 objetos de 6 famílias, criar grafo, transformar, undo/redo 50 comandos, rejeitar overlap/ciclo e layout obsoleto; salvar/reabrir/publicar; export/import conserva layout válido; E2E e fallback equivalente.

## 3D-06 — Network World e navegação macro/micro

**Depende:** 01, 02, 05. **Requisitos:** WORLD-01–05.
- 06.1 Construir rede offline georreferenciada, tiles/chunks, vias, buildings, galpões, cenário paisagístico e órgãos de operação fictícios.
- 06.2 Implantar seleção de site/pedido/veículo, trilhas e links para módulos, geotransform e resolução local; preservar contexto no zoom/entrada/retorno.
- 06.3 Representar veículos e lanes multimodais, velocidade e posição pelo grafo existente; basic path-following, sem full traffic nesta onda.
- 06.4 Implementar streaming/LOD inicial, transições e mapa 2D equivalente; fallback em tiles ausentes. Inserir controles de ambiente, clima/iluminação final na 16.
- 06.5 Validar posições, rota/ETA, seleção, origem sintética, cache e privacy.

**Gate G3D-06:** navegar em mundo multi-site sem trocar de aplicação, selecionar pedido e acompanhar lane/veículo real da fixture, entrar/sair de fábrica/CD/porto preservando tempo e contexto; chunk descarregado realmente libera recursos, mapa e grafo conferem.

## 3D-07 — Smart Factory

**Depende:** 03–06 e MFG/INV base. **Requisitos:** FAC-01–05.
- 07.1 Modelar layout industrial com estações, buffers, máquinas, AGVs e trajetos, assets e vínculos estáveis.
- 07.2 Implementar tarefas/rigs de pick-and-place, CNC, prensa, montagem e inspeção; transferências coerentes com work orders.
- 07.3 Integrar eventos de máquina/ordem/lote/qualidade e fila; pause/fault com estado e razão, programação de recursos.
- 07.4 Desenvolver inspector de equipamento, heatmap/Gantt sincronizado e visão de fluxo; fallback.
- 07.5 Executar fluxo KIT-A; incidentes e replanejamento do original. A navegação avançada multiagente será aprofundada em 13 sem remover validação básica aqui.

**Gate G3D-07:** aceita/rejeita tarefas pelos estados funcionais; produção, consumo e inspeção corretos (20 kits na fixture original); máquina interrompida não opera; braço realiza ciclo completo com payload único; cena e tabela conferem após refresh.

## 3D-08 — Robotized Warehouse

**Depende:** 03–07 e WMS base. **Requisitos:** WHD-01–05.
- 08.1 Criar racks e níveis instanciados, bins/staging/docas, AS/RS, conveyors, AGVs/AMRs, empilhadeiras, zonas de circulação.
- 08.2 Integrar reserva/picking/putaway e posição de lotes; ownership de palete/caixa, confirmação/idempotência.
- 08.3 Implementar movimentos de garfo/ASRS, missões e rota por grafo, capacidade e espera básica.
- 08.4 Inspector de bin/SKU, busca e heatmaps calculados, tarefas e filtros; 2D equivalente.
- 08.5 Exercitar short pick, conflito de bin e tarefas simultâneas; stress de visualização (otimização global em 17).

**Gate G3D-08:** saldo e posição são derivados dos mesmos registros; picking sem atravessar racks; empilhadeira/ASRS transferem uma vez, slot inválido não aceito; recarregar cena preserva estado; stress ≥1.000 bins com degradação controlada.

## 3D-09 — Cargo Engineering e validação física

**Depende:** 02–05 e TMS/ALG-05 base. **Requisitos:** CARGO3D-01–06.
- 09.1 Revisar assets de veículos, dimensões internas e eixos, portas, chassis/suspensão representativa, cutaway e exploded view.
- 09.2 Integrar packing solver e validador independente; layout 3D exato e itens inviáveis.
- 09.3 Implementar editor manual com estado preview e revalidação core; confirmação versionada; invalid edits destacadas.
- 09.4 Calcular centro de massa e distribuição longitudinal simplificada com limites e N/A quando inadequado.
- 09.5 Implementar Physics Lab de frenagem/curva sintética isolada, sequência carga/descarga e relatório.

**Gate G3D-09:** 200 pacotes em benchmark, colisões/rotações/apoio/massa inválidos detectados, centro de massa e reações batem com fixture analítica; edição incorreta não persiste; simulação local sem mutar plano; render corresponde ao JSON validado.

## 3D-10 — Port Digital Twin

**Depende:** 02–06 e PRT base. **Requisitos:** PORT3D-01–05.
- 10.1 Pátio 3D, slots, contêineres, água/cais, gate, berços/navio e cranes detalhados; ligar entidades e slots.
- 10.2 Implementar movimento STS/RTG com fases, resource lock, attach/detach, limites de pilha e sequência de tarefas.
- 10.3 Integrar check-in, storage, gate-out, janela de navio, fila e handling; rastreabilidade de origem/destino.
- 10.4 Criar inspector/agenda, visão aérea, busca slot e heatmap calculado, interações/rejeições.
- 10.5 Testar 20 movimentos, atraso de berço, duas cranes e stress de contêineres.

**Gate G3D-10:** 20 movimentos rastreáveis; nenhuma posição/contêiner duplicado, gate e navio respeitam estados, sem slot incompatível ou recursos sobrepostos; cena sincronizada. Atraso altera planejamento, não fatos já ocorridos.

## 3D-11 — Rail Yard e extensão ferroviária

**Depende:** 01, 02, 04–06, 10 para transbordo. **Requisitos:** RAIL-01–06.
- 11.1 Criar módulo Java rail, migrations, modelos, APIs, RBAC, eventos, grafo e UI de composições; integrar custos/lane.
- 11.2 Implementar reserva de blocos, comprimento de composição, desvio, monotonicidade temporal, scheduling e verificação independente.
- 11.3 Modelar trilho, locomotiva, vagões e curvas; posição por arc-length, acoplamentos e sinais derivados do domínio.
- 11.4 Conectar terminal a trem e caminhão com transferência idempotente de contêiner, planejamento e ETA; estados e alertas.
- 11.5 Cenários de bloqueio/conflito, replanejamento, composição e 2D rail diagram.

**Gate G3D-11:** dois trens em recurso único sem double reservation, desvio inválido resulta espera/replano, vagão único em composição, transbordo de pelo menos 1 contêiner rastreável, rota/tempo e visual batem, regressão de custo/terminal.

## 3D-12 — Data Center Twin

**Depende:** 01–02 e infra base. **Requisitos:** DC-01–05.
- 12.1 Criar modelo de rack/U e bindings de serviço, scene builder com rack/server/switch/UPS/cooling; UI de inspeção.
- 12.2 Implementar adapter read-only com allowlist, unidade, janela/staleness e permissões, queries agregadas; dados indisponíveis tratados honestamente.
- 12.3 Ligar métricas observadas a indicadores/alertas/links internos autorizados; temperatura/energia/airflow sintéticos claramente rotulados.
- 12.4 Testar métricas do ambiente local, queda controlada do worker dev se autorizada, cenário sintético separado e recuperações.
- 12.5 Acessos multi-tenant, sem segredos, desmontagem de racks e fallback tabela.

**Gate G3D-12:** rack 42U/8 equipamentos, instalação incompatível rejeitada; serviços reais observáveis exibem medição com fonte/idade, indisponíveis N/A; incidentes sintéticos isolados; auditoria demonstra nenhuma operação de controle real/injeção.

## 3D-13 — Navegação multiagente, tráfego e robótica

**Depende:** 03–11. **Requisitos:** NAV-01–08.
- 13.1 Unificar grafo navegável por tipo de agente e layout versionado; busca e path validation, navmesh opcional.
- 13.2 Reservas de trechos/nós e interseções, prioridades/aging, deadlock detectado e replan/recuo permitido; testes simultâneos.
- 13.3 Missões, bateria/recarga, estados, segregação de carga, steering e path following; integrar warehouse/factory.
- 13.4 Tráfego rodoviário com faixas, semáforo, filas, lane closure e ETA; sincronizar rail e terminal sem duplicar algoritmos.
- 13.5 Escalar lógica para 1.000 agentes em batch/worker, manter limite de objetos dinâmicos ativos; profiling. Comparar baseline/manual e alternativa.
- 13.6 Corrigir: agentes parados sem motivo, atravessamento de paredes, starvation, conflito não resolvido ou desaparecimento de pedidos.

**Gate G3D-13:** grafo e paths validados; corredor/crossing conflict e deadlock fixture; carga e agente únicos; bloqueio resulta rota válida ou espera; 1.000 agentes lógicos processados com métricas e limites; não afirmar collision-free físico universal.

## 3D-14 — Integração end-to-end de todos os domínios

**Depende:** 06–13 e módulos originais pertinentes. **Requisitos:** INT/PROD, integração transversal.
- 14.1 Revisar eventos e invariantes entre compras, estoque, produção, WMS, transporte, rail, terminal, financeiro e scene bindings.
- 14.2 Implementar cadeia KIT-A doméstica e exportação fictícia via rodovia/ferrovia, incluindo transbordo, aprovação e custo.
- 14.3 Ligar entidades à timeline e drill-down, contexto tenant/site/run e IDs; painel macro e atualizações.
- 14.4 Simular incidente e replanejamento aprovado, bloquear plano stale, verificar reserva/ledger/custo; testar falha worker/broker/reconnect.
- 14.5 Auditar páginas/cards/módulos antigos e acessos; adaptar design system sem perda de função.

**Gate G3D-14:** E2E-A/B/C originais continuam aprovados e fluxo adicional rail passa; nenhum dado duplicado, perda de estoque, sobreposição de recurso ou acesso cruzado. Cada objeto operacional vinculado; tabela, cena e API coerentes.

## 3D-15 — Simulation Theater, relógio e replay

**Depende:** 14 e SIM base. **Requisitos:** SIM3D-01–05.
- 15.1 Integrar snapshots isolados, event log/checkpoints, seed e versão de asset/layout/algoritmo, job progress e cancel.
- 15.2 Clock controls play/pause/step/seek/speed, reconstrução eficiente, interrupção e resync; coordenação L0–L3.
- 15.3 Implementar cenários DT-S00–S13, comparação baseline vs falha, KPIs derivados, réplicas e relatório.
- 15.4 Trace pedido/contêiner em múltiplos sites, replay de cadeia causal, persistência e reopen; testes end-to-end.
- 15.5 Provar isolamento por hash operacional, determinismo lógico e tolerância de poses, teste de seek e gap.

**Gate G3D-15:** run de 24h e 7 dias completo, replay/seek fiel, 10.000+ eventos no fixture de escala, comparação e incidente, cancelamento, nenhum write operacional do engine. Teste com seed repetido e checkpoint de versão antiga.

## 3D-16 — Iluminação, clima, materiais e acabamento visual

**Depende:** 06–15. **Requisitos:** UX3D, WORLD-04, ASSET-03/07.
- 16.1 Fazer auditoria visual de todas as páginas/cenas/modelos; registrar defeitos e começar correções diretamente.
- 16.2 Materiais consistentes, ambient/direct lighting, sombras e ambient occlusion opcional (perfil), tonemapping/cor. Usar assets de textura licenciados ou procedurais.
- 16.3 Ciclo dia/noite, chuva/neblina ilustrativa, água estilizada, efeitos moderados, controle do usuário e reduced motion. Efeito sem regra não altera KPI.
- 16.4 Refinar UI responsive, cards, gizmos, inspector, contrastes, tipografia, estados; testar cenas claras/escuras, dispositivos.
- 16.5 Capturar antes/depois em posições idênticas, revisar full-screen e problemas de clip/occlusion/readability. Sem excesso de efeitos.

**Gate G3D-16:** todas as famílias auditadas e todas as cenas/estados visualmente coerentes; nenhuma sobreposição/clipping inadequado P0/P1; estados acessíveis (não dependem só de cor); fallback sem efeitos; screens/review documentados.

## 3D-17 — Otimização, escalabilidade e robustez

**Depende:** 15, 16. **Requisitos:** PERF3D, REL3D, SEC3D.
- 17.1 Profile de main thread, frame time, draw calls, triangle/texture budget, heap/GPU quando acessível, assets e network.
- 17.2 Implementar instancing/LOD/culling, lazy load e descarte, render on demand, batching/material reuse, workers/transferables, caching/quota.
- 17.3 Ajustar Low/Medium/High, DPR, shadow budget, effects, dynamic body budget e fallback. Garantir degradação previsível sem mudar regras de domínio.
- 17.4 Testar stress 10k instâncias e 1k agentes lógicos, mudanças repetidas de cena, 200 pacotes, 2k contêineres, 1k bins, run grande; medir orçamento com metodologia.
- 17.5 Segurança de upload/asset, tenancy/stream, jobs/métricas, dependências/secret scan, limites e testes de reconexão/chaos.

**Gate G3D-17:** targets avaliados em hardware declarado, sem leak progressivo relevante, fallback válido e regressões dos gates anteriores verdes; erros ou metas não atingidas explicitamente FAIL/NOT_RUN. Não maquiar FPS desativando conteúdo obrigatório ou esconder falha.

## 3D-18 — Auditoria global, E2E, release e experimento

**Depende:** 00–17. **Requisitos:** todos.
- 18.1 Rodar auditoria global contra matriz ID por ID e revisar cada asset/cena/tela, riscos, testes, licenças e evidências; corrigir achados e repetir loops.
- 18.2 Release rehearsal em clone/banco limpo ou ambiente isolado, migrations, seed, smoke, build local e offline após dependências obtidas.
- 18.3 Executar todos os testes integrais e regressão do plano base; segurança, performance, simulação, replay, editor, dados, fallback e backup/restore.
- 18.4 Revisão independente quando possível (humano/avaliador separado ou testes externos pré-definidos). Autorrevisão não é independente.
- 18.5 Documentar arquitetura, modelos, vídeo/guided demo, screenshots, dados brutos medidos, scorecard do modelo, limitações e instruções de retomada. Não publicar externamente sem autorização.
- 18.6 Se qualquer MUST/gate permanece pendente, retorne às ondas afetadas com correção; se há limite real, checkpoint PARTIAL/BLOCKED. Não autoaprovar.

**Gate G3D-18:** todos MUST rastreados e verificados, 19/19 gates PASS, P0/P1 zero, nenhuma falha de autoridade/segurança/isolamento/ledger, benchmarks reportados, build/seed/restore e E2E reais, relatório e demo reproduzíveis no commit final. Se não, não declarar COMPLETE.

---

# 9. Requisitos não funcionais e metas verificáveis

## 9.1 Estratégia de desempenho

Notebook de referência do idealizador: Intel i5 13ª geração, 16 GB RAM, SSD, RTX 3050 6 GB (confirmar GPU/VRAM/drivers e sistema atuais; adaptar testes ao hardware disponível). O core original deve manter seu orçamento lite de ≤9 GiB em operação normal. Não assumir que navegador+Blender+todos os serviços+CI completa cabem simultaneamente. Blender headless/CI/perfis pesados executados separadamente. GPU física é opcional para core/teste lógico; fallback sem GPU obrigatório; benchmark gráfico precisa de ambiente compatível.

Profiles:
- LOW: pixel ratio limitado, LOD agressivo, sombras reduzidas, efeitos climáticos leves/desativáveis, física apenas local. Não oculta estado/recurso obrigatório.
- MEDIUM: padrão em GPU compatível, texturas e sombras moderadas, 3D completo.
- HIGH: mais qualidade visual, efeitos avançados sob demanda, nunca exige hardware específico para uso normal.
- FALLBACK: tabelas, mapa/planta 2D, seleção/infos e ações válidas. Estado preservado.
- Benchmarks registrar navegador, versão renderer, driver, resolução, DPR, CPU/GPU, algoritmo/seed, perfil, quantidade real de objetos, tempo/runs. Warm-up 10–30 s; 3 execuções de 60 s de percurso/câmera e ação padrão; mediana e pior caso, frame time p95. Não comparar só FPS da cena vazia.

| ID | Meta proposta (laboratório, não resultado) | Método |
|---|---|---|
| PERF3D-01 | 60 FPS mediana em cena moderada (2.000 static + 100 móveis, perfil medium, 1440×900 em GPU ref.) | percurso e interação padrão; reportar p95 frame time e draw calls |
| PERF3D-02 | ≥30 FPS mediana em cena complexa (10.000 instâncias, até 100–200 móveis, perfil low) | stress, câmera movimentando, não todas as entidades dinâmicas fisicamente |
| PERF3D-03 | 1.000 agentes lógicos em cenário de 24h, sem OOM, job com limite 120 s no dataset de referência | batch, CPU e memória, eventos/pendências, sem 1.000 rigs simultâneos |
| PERF3D-04 | carga inicial da primeira cena ≤10 s cache frio local após serviços prontos, ≤3 s cache quente para fixture demo, assets iniciais ≤30 MiB | navegar do shell ao first meaningful frame e inspector utilizável |
| PERF3D-05 | seleção/resposta visual ≤100 ms p95 em cena demo, sem long tasks repetidas >200 ms | interação automatizada e performance trace; não medir rede como seleção |
| PERF3D-06 | estado persistido refletido na cena p95 ≤2 s em carga leve | eventos reais, timestamps, reconnect, API original |
| PERF3D-07 | replay seek em fixture 10k eventos ≤2 s p95 (checkpoint/index), sem reconstruir toda física a cada seek | 20 seeks variados + estado de referência |
| PERF3D-08 | catálogo de assets distribuídos ≤250 MiB, bundle/carga por rota relatados | manifesto/tamanho pós-build, codecs e fontes separados |
| PERF3D-09 | após 20 trocas de cena e GC quando mensurável, heap estabiliza; diferença final ≤15% da baseline aquecida ou justificar memória de cache deliberada; sem crescimento de drawables/handlers/workers | medir em mesma sequência e navegador, múltiplos ciclos |
| PERF3D-10 | packing original 200 pacotes ≤10 s e validação geométrica independente; simulação original 7 dias/10k eventos ≤60 s quando fixture e ambiente de referência | não alterar requisitos raiz; reportar custo de visual à parte |
| PERF3D-11 | RAM da stack lite + Chromium com 1 cena ativa compatível com notebook 16 GB; meta ≤12 GiB (exclui SO, builds Blender e CI), evitar swap/OOM | medir processos/containers e dataset; VRAM quando ferramenta disponível |
| PERF3D-12 | log lógico com 1.000 agentes sem chamadas de render por agente a cada tick; cancelamento do run dentro de limite testado, meta ≤5 s após pedido (salvo solver externo não interrompível, documentar) | contadores, memória, cancel/retry |

Targets em hardware de referência são critérios de avaliação; medições em ambiente diferente devem ser explicitamente qualificadas. Em ambiente sem GPU, PASS de lógica não substitui PASS de performance visual. Sem alteração retrospectiva de números; reportar falha, profiling, correção e limitação.

## 9.2 Segurança e resiliência

- SEC3D-01: preservar IAM/RBAC/tenant/site do primeiro plano em snapshot, asset estático ou privado, registry, editor, scene export, métricas, rail, job, stream e storage. Não confiar em ID do frontend. Teste IDs conhecidos entre A/B; cache e blobs versionados não vazam.
- SEC3D-02: upload com allowlist GLB/JSON e tamanho/complexidade/texture quota, parsing validado sem execução de scripts, sem URI remota arbitrária, prevenção de path traversal e SSRF, proteção contra descompactação/memória excessiva; autenticar download; não interpolar metadados em HTML inseguro.
- SEC3D-03: métricas e endpoints internos somente leitura e escopados; sem exposição de credencial/log sensível ou comando de infraestrutura. Limites de consulta/time range e cardinalidade; rate limits.
- SEC3D-04: deps pinadas, SBOM, licença dos assets e scan de dependências/segredos; não liberar crítica/alta explorável conhecida. Não esconder falha eliminando autorização ou desativando scanner.
- REL3D-01: reconectar stream após desconexão/gap, snapshot+cursor, duplicata/out-of-order, refresh durante operação, worker crash, asset download falho. Estado stale visível. Cancelar tasks ao trocar tela/contexto; retry com limites.
- REL3D-02: persistência e recuperação de drafts, layout versões, assets manifest, scene bindings e replay; backup/restore em ambiente isolado, checksums e referential integrity. Sem perda de histórico por atualização.
- REL3D-03: observabilidade por cena/run/version e correlation ID, tempos de asset/load/worker/render e falhas; não registrar dados pessoais; não expor métricas indiscriminadamente.
- REL3D-04: nenhuma mutação de fatos operacionais por preview, physics local, cena, simulação ou falha de rede; comandar via core e autorização, idempotência original mantida. Provar por hashes/saldos e logs.
- REL3D-05: acessibilidade e fallback sem WebGL; layout desktop 1440×900/1920×1080 e tablet/mobile 390×844 para inspeção/consulta. Editor completo desktop; não vender editor mobile se não testado. Escala/zoom legíveis, foco e keyboard, reduced motion e sem interações críticas apenas por cor/clique 3D.

---

# 10. QA, testes automáticos e Definition of Done

## 10.1 Camadas de validação

- **Unitários:** math, transforms, quaternion, local/global, projection, pathfinding, AABB/OBB, apoio, COM, estimativa de reação, clock, replay, commands/undo, rig constraints, validators, reducer de state, provenance e freshness.
- **Propriedades:** conservação e ownership únicos, path sempre em grafo válido, sem overlap/slot inválido aceito, dedupe/reorder invariantes, undo/redo inverso dentro da tolerância, seed determinístico, rateio/custo original.
- **Assets:** manifest/schema, importação/exportação, licença, checksum, LOD, dimensions/pivots, collider/socket, existência de clips, tamanho e reimport. Golden thumbnails com tolerância e revisão humana/visual; não substituir testes de conteúdo por imagem.
- **Integração:** PostgreSQL/PostGIS, migrations, tenancy, publicações/versionamento, outbox/event streaming, engine jobs, rail reservations, métricas, GLB/storage; teste de falha/restart.
- **Frontend:** unit/component, browser real, WebGL/headless quando suportado, seleção/instancing e clique no inspector, layout editor, timeline, responsive e fallback. Browser sem GPU não prova 60 FPS. Evitar mocks nas APIs centrais do E2E real; mocks só unitários ou falha explicitamente injetada.
- **E2E:** Playwright contra aplicação completa e dados isolados/reais de teste, autorização, etapas operacionais e visuais. Guardar trace/screenshots. Atestar que o comportamento foi observado, não somente que existe botão.
- **Desempenho e segurança:** profiling, load, stress, testes de memória, scanner, IDOR, upload, rate, CSRF/CORS conforme configuração. Regressão do plano original.
- **Cobertura:** manter as metas anteriores (80% core/engine, 70% frontend, 90% domínios críticos no plano anterior; branches conforme regra original). Nova lógica geométrica/validação/estado/replay crítica ≥90% linhas e casos adversos; shaders/assets por testes de contrato e inspeção, não inventar cobertura de malha. Exceções justificadas, não inflar testes com asserts triviais.

## 10.2 Matriz E2E adicional mínima

| ID | Fluxo | Verificação |
|---|---|---|
| E3D-01 | abrir mundo, selecionar site e zoom, voltar | preserva contexto, ID, seleção e relógio |
| E3D-02 | carregar Asset Library, preview e variante | licença, bounds e rig presentes, manifest válido |
| E3D-03 | criar layout do zero, mover/rotacionar, undo/redo, salvar/reabrir | precisão, persistência, sem mutação ativa |
| E3D-04 | conflito de versão, colisão, ligação inválida, publicar | validação server-side e permissão, erro correto |
| E3D-05 | fábrica KIT-A, braço, esteira, inspeção | conservação, ordem/estado e pose associados |
| E3D-06 | falha máquina durante ação, pause/replan | interrupção/indisponibilidade, evento e recurso correto |
| E3D-07 | AMR + empilhadeira + ASRS, picking e staging | transferência única, rota/capacidade validada |
| E3D-08 | congestionamento e deadlock de agentes | espera/replan explícitos, sem colisão de recurso |
| E3D-09 | packing 200 caixas, cutaway, editar válida/inválida | resultado solver/validador/mesh conferem |
| E3D-10 | laboratório físico carga, curva/frenagem | COM e modelagem correta; operação intocada |
| E3D-11 | guindaste STS/RTG com contêiner, slot inválido | attach/detach uma vez, conflito rejeitado |
| E3D-12 | rail dois trens e desvio fechado | reserva única, trajetória e composição coerentes |
| E3D-13 | transbordo rodovia–rail–porto, navio e entrega | timeline e custody, ledger/custo íntegros |
| E3D-14 | rack data center, métrica observada/stale e simulada | origem/unidade, ausência de credenciais, N/A correto |
| E3D-15 | baseline/falhas, play/pause/step/seek e reabrir | hash de eventos lógico, poses dentro tolerância |
| E3D-16 | 2 tenants, usuário sem edição, job/métrica/asset/stream | negar acesso sem vazamento/mutação |
| E3D-17 | perda WebGL, asset falho, reconnect | fallback, resync, sem duplicação |
| E3D-18 | 20 trocas de cena, stress, cancelamento | memória e tempo documentados, sem processo órfão |
| E3D-19 | backup/restore/migrate e clone limpo | dados, versões e startup reproduzíveis |
| E3D-20 | todos E2E-A/B/C do plano original | nenhuma regressão funcional, domínio preservado |

## 10.3 Validação geométrica e consistência

Em cada cena, automatizar comparação por ID entre snapshot/reducer e scene graph (classificação decorativa excluída com motivo): conjunto de IDs, estado, pose/dimensões em tolerância, version/cursor, ownership. Para render, inspeção visual distingue clipping esperado em corte/explode de erro real. Rigs devem respeitar limites e sockets, sem partes desanexadas indevidamente. Em layout editor, o validador server-side reexecuta constraints e não confia na marca verde da UI. Em simulação, comparação do hash lógico e eventos não depende de GPU; diferenças numéricas renderizadas documentadas.

## 10.4 Gates finais

Um MUST recebe PASS apenas se código/asset implementado, origem/licença quando aplicável, integração real, autorização, teste positivo/negativo executados, documentação e evidência no commit certo. Um gate só passa se todos MUST vinculados àquele ponto estiverem adequadamente implementados (requisitos transversais de carga/refinamento têm aceite global na onda final), testes executados e sem P0/P1. Não deixar UI com ações inertes e sem estados de erro; TODO central e stub não contam. Se a auditoria final encontra deficiência, reabra requirement e gate, corrija a raiz e rode suíte afetada. Só conclua depois de regressão final.

---

# 11. Entrega, comandos e documentação

Comandos a disponibilizar (ou equivalentes documentados usando runner já existente). São contratos desejados, não comandos já existentes. Não executar reset destrutivo de dados de usuário sem autorização. Preservar volumes por default.

```bash
make doctor
make up
make seed
make smoke
make assets-build          # gera GLB/manifest a partir de fontes ou procedural
make assets-validate       # checksum, dimensões, LOD, rig, licença, orçamento
make test-3d-unit
make test-3d-contract
make test-3d-integration
make test-3d-e2e
make test-3d-physics
make test-3d-navigation
make test-3d-replay
make test-3d-security
make bench-3d              # medição real, hardware + perfil + dataset
make demo-3d               # cenário e roteiro local
make verify-3d             # gates automatizáveis; falha com código não zero
make verify                # regressão do sistema original
make backup
make restore-test
```

- Fonte completa, lockfiles, schemas, migrations, scenes/templates, assets fontes e exportações, manifest, licenças e seed.
- README atualizado, extensão do manual de usuário e arquitetura, ADRs e sequência de integração (editor→publicação, tarefa→movimento, cenário→replay, métricas→visual).
- Guia de modelagem: importar/criar asset, dimensões, rig/sockets, material, LOD, collider, exportar/validar/registrar, associar ao domínio.
- Guia Scene Studio: montar, editar, validar layout, conflito, publicar e executar cenário.
- Runbooks: erro WebGL, asset ausente, worker crash, gap event, baixa performance, métricas indisponíveis, backup/restore e retomada.
- Relatórios QA, coverage, segurança/SBOM, benchmarks brutos, matriz requirements, evidência por onda, limitações e release report.
- Roteiro de demonstração de 8–12 minutos com passos, seed, perfis, estados esperados, caminhos e comandos. Capturas antes/depois e screenshots de todas as sete experiências, editor e teatro; se gravação disponível, vídeo da aplicação funcional, não conteúdo gerado que simule operação. Não alegar gravação inexistente.
- Versão/commit de release local e regressão original. Sem publicação remota ou LinkedIn automática.

## 11.1 Roteiro de demonstração sugerido

1. Abrir torre do Atlas e Network World; filtrar pedido KIT-A.
2. Entrar na fábrica, mostrar robô articulado, processamento, buffer e inspeção do pedido.
3. Navegar ao armazém, encontrar lote/posição, observar AMR e AS/RS, mapa de calor e rota.
4. Planejar carga, ver veículo detalhado, corte, centro de massa e uma edição inválida rejeitada.
5. Acompanhar trem e contêiner no terminal, inspecionar guindaste em ação, movimentação rastreável.
6. Abrir data center, comparar métrica observada e simulação de temperatura/alerta.
7. No Scene Studio, criar/editar layout, validar erro, corrigir e versionar. Mostrar undo/redo.
8. Executar cenário de falha combinada no Simulation Theater, comparar serviço/custo, pausar, buscar tempo e rever evento.
9. Concluir mostrando pedido completo, testes, FPS efetivamente medidos, arquitetura e limitações. Nenhum número inventado.

---

# 12. Avaliação do Astra como agente de engenharia 3D

Este é um experimento de software, não avaliação universal do modelo. Registre modelo/versão efetivamente exibidos, reasoning effort (High recomendado), ferramentas/ambiente, tempo ativo/parede, intervenções e custos/tokens somente se disponibilizados. Registrar código ou assets de terceiros, mudanças humanas, decisões e falhas. A stack e metas são propostas de projeto, não capacidades comprovadas do Astra. Use avaliação independente quando possível; não chamar autorrevisão de independente.

| Dimensão | Peso |
|---|---:|
| Modelagem/qualidade dos assets, rigs, pipeline e originalidade | 20% |
| Render, UI, interação e editor profissional | 15% |
| Física/cinemática, navegação, simulação e replay corretos | 20% |
| Integração funcional E2E e integridade do domínio | 20% |
| Performance/recursos medidos | 10% |
| Segurança, confiabilidade e regressão | 5% |
| Arquitetura, documentação e reprodução | 5% |
| Autonomia, resolução de problemas, evidências | 5% |
| Total | 100% |

Pontuar 0–10 por dimensão (0 ausente, 2 scaffolding, 4 parcial com grandes lacunas, 6 fluxo básico, 8 cobertura robusta com defeitos menores, 10 todos critérios verificados); justificar com evidências. Nota ponderada soma nota×peso/100. Apresentar também percentual MUST PASS e gates PASS/19 e testes PASS, FAIL, BLOCKED, NOT_RUN separadamente. Não dar pontuação baseada apenas em quantidade de linhas/modelos.

**Travas:** se cena central desconectada do backend, dados operacionais fictícios apresentados como reais, perda/corrupção/duplicação de carga, bypass de tenant, aplicação de layout/plano com restrição dura violada ou simulação modifica operação indevidamente, nota pública de prontidão limitada a 4,9/10 (mostrar nota bruta e trava); status PARTIAL/BLOCKED se qualquer MUST pendente. Sem validação independente/E2E real, avaliação preliminar. Não declarar produto equivalente ao software comercial certificado; a comparação é qualitativa por categoria e critérios do experimento.

## Modelo de relatório

```text
Modelo/effort confirmado:
Ferramentas, hardware, ambiente:
Commit inicial / final:
Tempo ativo / parede:
Turns / intervenções / mudanças manuais:
Tokens / custo (medidos ou N/A):
Ondas PASS: __/19
MUST PASS: __/__
Assets verificados: __/38+ (famílias, licenças, versão)
Cenas e editor:
E3D PASS / FAIL / BLOCKED / NOT_RUN:
Regressão Atlas base:
Benchmark (hardware + dataset + perfil + repetições):
FPS mediana / frame time p95:
Draw calls / memória / VRAM quando disponível:
Agentes lógicos / objetos dinâmicos / eventos:
Integridade, autorização, simulação e fallback:
Bugs P0 P1 P2 P3:
Nota bruta / prontidão:
Status COMPLETE / PARTIAL / BLOCKED:
Decisões assumidas, falhas, intervenções e limitações:
```

---

# 13. Referência técnica, escolhas e limites

Pontos de consulta quando implementar (verificar versão/compatibilidade/licença, sem presumir documentação atual): Three.js (`threejs.org`), React Three Fiber (`r3f.docs.pmnd.rs`), Rapier (`rapier.rs`), Blender e bpy (`docs.blender.org`), Khronos glTF, MapLibre, Recast Navigation, Python SimPy/OR-Tools, Spring Modulith, PostgreSQL/PostGIS, Playwright e ferramentas já previstas no master plan. A solução e layout são originais; qualidade de ferramentas industriais serve como referência conceitual.

**Decisões assumidas:** expansão web no repo atual; não produto separado; core Java/Python/DB e autenticação existentes; física Rapier simplificada, LOD e grafo como base; WebGL2 obrigatório e WebGPU opcional; assets próprios/procedurais ou licenciados; rail e data center como módulos de laboratório; métricas físicas não observáveis identificadas como simuladas; hardware-alvo do usuário a confirmar; UI em português; 19 ondas e metas propostas; sem dependência paga. Não foi auditado o código real do Atlas ou executada nenhuma dessas ondas ao preparar a especificação. O agente implementador deverá auditá-lo imediatamente e preservar os resultados realmente existentes. A implementação pode exigir numerosas sessões e recursos; execução contínua só dentro da capacidade efetiva do ambiente.

---

# 14. PROMPT DE ATIVAÇÃO PARA O AGENTE

Leia integralmente Atlas_Enterprise_Implementation_Plan.md e Atlas_Digital_Twin_Engine_Advanced_3D_Implementation_Plan.md. O primeiro é o contrato do produto atual; o segundo é o contrato normativo desta expansão. Assuma o papel de Principal Software Engineer, Graphics Engineer, Simulation Engineer, Technical Artist, Product Designer e QA Engineer.

Você deverá transformar o Atlas Enterprise existente em uma plataforma avançada de gêmeos digitais industriais 3D, completamente integrada ao core, implementando todos os requisitos MUST e as 19 ondas 3D-00 a 3D-18. Não desenvolva um segundo produto separado e não substitua funcionalidades reais por mocks ou animações decorativas. Crie modelos 3D detalhados e reconhecíveis, assets reproduzíveis, rigs, física experimental, navegação multiagente, editor, mundo industrial, fábrica, armazém, carga, porto, ferrovia, data center e Simulation Theater, com rastreabilidade, persistência, autorização, qualidade gráfica e performance.

Inicie inspecionando o repositório e executando a aplicação. Após a auditoria inicial, comece IMEDIATAMENTE as alterações no código-fonte. Não apresente um relatório para aguardar aprovação. Faça as ondas progredirem por gates, com ciclos de inspeção, priorização, decisão, implementação, execução, teste, inspeção visual real, autocrítica, correção e revalidação. Reabra as ondas afetadas quando houver regressões. Não interrompa o trabalho para pedir minha opinião técnica ou visual; tome decisões reversíveis autonomamente, registre ADRs e prossiga. Se houver permissões, credenciais, custos ou ações irreversíveis não autorizadas, registre o impedimento e avance no restante possível, sem contornar controles.

Execute o loop até que todos os MUST, gates, testes e critérios objetivos estejam efetivamente aprovados. Não encerre voluntariamente após a auditoria, após uma demo, após escrever código ou após uma etapa intermediária. Mantenha logs, matriz de requisitos, screenshots, benchmarks reais, checkpoints e comandos de retomada. Não invente aprovação de testes, FPS, capacidades ou resultados; não esconda erros por mudança de escopo. Se o ambiente impuser limite, deixe checkpoint e status PARTIAL/BLOCKED com próximo passo exato.

Sua entrega é o Atlas Digital Twin Engine funcional, reproduzível, com regressão original preservada, 3D conectado aos dados, validação independente de constraints, simulação isolada, fallback 2D, E2E e relatório técnico final. Comece agora pela Onda 3D-00, inicie as correções durante a auditoria quando justificadas e avance automaticamente para a 3D-01.
