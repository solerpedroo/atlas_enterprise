# Atlas Enterprise

Sistema de operações de supply chain em desenvolvimento. O [contrato](Atlas_Enterprise_Implementation_Plan.md) define o escopo integral. Consulte o [estado verificado](docs/STATUS.md), a [matriz](docs/TRACEABILITY.md) e os [limites](docs/KNOWN_LIMITATIONS.md).

## Ambiente local

Linux x86-64, Bash, Git, GNU Make, curl, unzip, JDK 21 com javac, Node 24, npm, Python 3 e uv. Disponibilize Docker Compose v2 ou Podman rootless. No segundo caso, o bootstrap instala o provedor em .local. O primeiro build baixa o Maven, pacotes, imagens por digest e Chromium. Reserve 4 núcleos e 16 GB de RAM no host. Não é necessário serviço pago.

```bash
make doctor
make bootstrap
make up
make seed
make smoke
make verify
```

Abra [localhost:8180](http://localhost:8180) pelo hostname localhost. Use admin.demo, estoque.demo ou auditor.demo para Atlas Demo Industries e admin.lab para Atlas Isolation Lab. Consulte DEMO_PASSWORD em .env local, gerado com permissões restritas. Não publique o arquivo. O login usa Keycloak em /auth e callback na raiz da origem. A porta é configurável antes de iniciar o volume pela primeira vez. Reiniciar com outro valor no mesmo volume não altera o cliente importado. Troque senhas por um novo ambiente local isolado e uma nova importação. Não use o laboratório com credenciais empresariais.

Apenas o gateway fica acessível no host. O core usa 8080, o IdP 8080, o worker 8000, PostgreSQL 5432 e RabbitMQ 5672 na rede privada. O perfil padrão é lite. O pipeline usa test em 18180. Full e obs pendentes. Sem dados reais.

## Operação

- `make build migrate seed` recompila, recria os contêineres, executa Flyway e reaplica os seeds idempotentes. Preserve backup antes de upgrades. `make down` mantém volumes.
- `make lint test-unit test-contract test-integration test-security test-e2e` executa verificações locais. Testes de contrato e integração exigem a pilha ativa. Após mudança intencional de schema, revise `make contracts` e versione o diff.
- Para repetir o pipeline do zero, em novo clone sem .env execute `COMPOSE_PROJECT_NAME=atlas_test_$(git rev-parse --short HEAD) scripts/ci`. Use um nome inédito. O ambiente de testes é descartado no fim. O teste de resiliência derruba apenas a pilha isolada.
- Se o navegador não abrir, verifique dependências locais do Chromium. Em erro de autenticação, confira origem, porta, relógio e `scripts/wait`. Se a pilha estiver desatualizada, reconstrua com `make build migrate`. Inspecione `scripts/compose ps` e os logs locais sem divulgar credenciais. Não apague volumes para resolver falhas de migração.

[Arquitetura](docs/architecture/overview.md) · [Autorização e ameaças](docs/architecture/security.md) · [ADRs](docs/DECISIONS.md) · [API](docs/api/README.md) · [Experimento](docs/EXPERIMENT_LOG.md)

### Atualização de uma instalação anterior à V3

Somente ao preservar uma instalação **dev** anterior à introdução de estoque.demo, execute `scripts/upgrade-realm` após o backup e `make build migrate seed`. O script interrompe temporariamente web e auth, cria um cliente administrativo temporário, importa usuários ausentes sem substituir os existentes, valida os IDs e exclui o cliente. Acompanhe até a confirmação da remoção. Se a operação for interrompida com o cliente ativo, preserve .local/temporary-client para que o script possa terminar a limpeza. Instalações novas já importam as quatro contas. Não use essa rotina em produção.
