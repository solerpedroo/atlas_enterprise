# Atlas Enterprise • estado da revisão

Base local 96b36dc em main. Alterações e commits locais. Sem publicação. Estado parcial. Consultar AGENTS.md, Atlas_Enterprise_Implementation_Plan.md, docs/STATUS.md, TASKS.md e QUALITY_REPORT.md antes da retomada. Evidências sanitizadas em docs/evidence/product-design.

## Execução nesta VM

- SPA de produção em http://localhost:8180. Keycloak, RabbitMQ e PostGIS em contêineres. Core e Engine reais no host, em loopback, com configuração local de endpoints e armazenamento em .local/export. O proxy temporário serve .local/served e encaminha API e autenticação. Nenhuma alteração nos serviços de produção. Base sintética oficial inicializada, com transações criadas pelos testes.
- Verificar a pilha com make doctor e make smoke. Para o Chromium instalado, carregar as variáveis com `source .local/prep` no shell desta VM. Nunca incluir .env, traces, logs de sessão ou a pasta .local no Git. Recompilar apps/web com npm run build e copiar a distribuição com bash .local/publishlocal para repetir na sessão.
- Em checkout novo usar o procedimento do README em host dimensionado para o Compose oficial. Os auxiliares .local e o armazenamento volátil do JDK desta VM são temporários e não fazem parte da distribuição. Não reinicializar nem limpar a base existente.
- Prioridade de retomada após a bateria documentada em QUALITY_REPORT.md é preparar o fluxo KIT encadeado em base de testes isolada, inspecionar o estúdio com proposta persistida e conferir os estados por perfil. Validar PERF-06 em GPU de referência antes de qualquer declaração de aceite global.
