# Atlas Enterprise • estado da revisão

Base local 96b36dc em main. Alterações e commits locais. Sem publicação. Estado parcial. Consultar AGENTS.md, Atlas_Enterprise_Implementation_Plan.md, docs/STATUS.md, TASKS.md e QUALITY_REPORT.md antes da retomada. Evidências sanitizadas em docs/evidence/product-design.

## Execução nesta VM

- SPA de produção em http://localhost:8180. Keycloak, RabbitMQ e PostGIS em contêineres. Core e Engine reais no host, em loopback, com configuração local de endpoints e armazenamento em .local/export. O proxy temporário serve .local/served e encaminha API e autenticação. Nenhuma alteração nos serviços de produção. Base sintética oficial inicializada, com transações criadas pelos testes.
- Verificar a pilha com make doctor e make smoke. Para o Chromium instalado, carregar as variáveis com `source .local/prep` no shell desta VM. Nunca incluir .env, traces, logs de sessão ou a pasta .local no Git. Recompilar apps/web com npm run build e copiar a distribuição com bash .local/publishlocal para repetir na sessão.
- Em checkout novo usar o procedimento do README em host dimensionado para o Compose oficial. Os auxiliares .local e o armazenamento volátil do JDK desta VM são temporários e não fazem parte da distribuição. Não reinicializar nem limpar a base existente.
- Prioridade de retomada após a bateria documentada em QUALITY_REPORT.md é preparar o fluxo KIT encadeado em base de testes isolada, inspecionar o estúdio com proposta persistida e conferir os estados por perfil. Validar PERF-06 em GPU de referência antes de qualquer declaração de aceite global.

## Última retomada

A VM foi reativada com os processos interrompidos e sem o conteúdo de /dev/shm. Foram preservados os volumes, a distribuição e o JAR. Os links para caches voláteis do Maven e npm foram substituídos por diretórios locais vazios. A execução usa o Java 21 instalado, a classe de armazenamento compilada anteriormente e o Engine local. Não são necessários dados de seed adicionais.

Com a sessão existente, conferir primeiro `docker ps` e o HTTP de localhost:8180. Somente se os processos estiverem parados e os artefatos locais ainda existirem, iniciar `.local/dc start db broker auth` e aguardar os serviços. Em processos separados executar `bash .local/host2`, `node .local/proxy.cjs` e `(source .local/prep && cd .local && ../services/engine/.venv/bin/uvicorn atlas_engine.main:app --port 8184 --no-access-log)`. A reprodução fora da sessão segue o procedimento oficial de implantação.

Último incremento de código em b21d3c5. Conferidos build, 38 testes web, rede com alternância de interior e make smoke. Ver QUALITY_REPORT.md para dados e limites. O gate global permanece parcial pelos itens abertos em TASKS.md.
