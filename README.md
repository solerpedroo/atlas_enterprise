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

Abra [localhost:8180](http://localhost:8180) pelo hostname localhost. Use admin.demo, estoque.demo, auditor.demo, compras.demo, planejamento.demo ou cliente.demo para Atlas Demo Industries e admin.lab para Atlas Isolation Lab. A conta multi.demo pode alternar entre as duas organizações no menu da empresa. Consulte DEMO_PASSWORD em .env local, gerado com permissões restritas. Não publique o arquivo. O login usa Keycloak em /auth e callback na raiz da origem. A porta é configurável antes de iniciar o volume pela primeira vez. Reiniciar com outro valor no mesmo volume não altera o cliente importado. Troque senhas por um novo ambiente local isolado e uma nova importação. Não use o laboratório com credenciais empresariais.

Apenas o gateway fica acessível no host. O core usa 8080, o IdP 8080, o worker 8000, PostgreSQL 5432 e RabbitMQ 5672 na rede privada. O perfil padrão é lite. O pipeline usa test em 18180. Full e obs pendentes. Sem dados reais.

## Cenário doméstico isolado

Execute `make demo` em uma cópia limpa, sem COMPOSE_PROJECT_NAME, para preparar e abrir um laboratório na porta 38191. O [roteiro](docs/DEMO_SCRIPT.md) acompanha o KIT-A até duas panes antes do despacho. A preparação inclui os ensaios de integração e os reinícios. Cada nova preparação cria um clone em .local e conserva os volumes. Para reabrir o mesmo laboratório e para encerrar a pilha, use os comandos impressos no terminal do clone. O roteiro cobre a Onda 5 parcialmente. A [conferência do gate](docs/evidence/wave-05/g5.md) registra quais casos foram executados.

## Operação

- `make build migrate seed` recompila, recria os contêineres, executa Flyway e reaplica os seeds idempotentes. Preserve backup antes de upgrades. `make down` mantém volumes.
- `make lint test-unit test-contract test-integration test-security test-e2e` executa verificações locais. Testes de contrato e integração exigem a pilha ativa. Após mudança intencional de schema, revise `make contracts` e versione o diff.
- Para rodar a regressão local em uma fábrica nova, use `scripts/verify-isolated` na raiz da main. O argumento opcional é um commit local da main. O script usa a porta 18180, preserva o laboratório sob .local e mantém os volumes após a parada. A suíte cria máquinas e outros cadastros permanentes. Repetir `make verify` na mesma base pode atingir o limite de 64 máquinas por fábrica. Para os circuitos de transporte, consulte [G5](docs/evidence/wave-05/g5.md).
- Para repetir o pipeline do zero, em novo clone sem .env execute `COMPOSE_PROJECT_NAME=atlas_test_$(git rev-parse --short HEAD) scripts/ci`. Use um nome inédito. O ambiente de testes é descartado no fim. O teste de resiliência derruba apenas a pilha isolada.
- Se o navegador não abrir, verifique dependências locais do Chromium. Em erro de autenticação, confira origem, porta, relógio e `scripts/wait`. Se a pilha estiver desatualizada, reconstrua com `make build migrate`. Inspecione `scripts/compose ps` e os logs locais sem divulgar credenciais. Não apague volumes para resolver falhas de migração.

[Arquitetura](docs/architecture/overview.md) · [Autorização e ameaças](docs/architecture/security.md) · [ADRs](docs/DECISIONS.md) · [API](docs/api/README.md) · [Experimento](docs/EXPERIMENT_LOG.md)

### Atualização de uma instalação com contas ausentes

Somente ao preservar uma instalação **dev** com realm anterior às novas contas, execute `scripts/upgrade-realm` após o backup e `make build migrate seed`. O script interrompe temporariamente web e auth, cria um cliente administrativo temporário, importa usuários ausentes sem substituir os existentes, valida os IDs e exclui o cliente. Acompanhe até a confirmação da remoção. Se a operação for interrompida com o cliente ativo, preserve .local/temporary-client para que o script possa terminar a limpeza. Instalações novas já importam as oito contas. Não use essa rotina em produção.

### Dados fictícios e reinicialização

Em volumes novos, use `scripts/seed --fixture micro --seed 42` para a rede de quatro unidades e oito produtos ou `make seed` para a rede demo de 39 unidades e 80 produtos. O segundo tenant mantém a rede reduzida para testes de isolamento. O seed micro inclui três pedidos em rascunho. A demo inclui seis ofertas de componentes. O histórico de 300 pedidos entregues e os 100 abertos, recursos industriais, veículos e cenários permanecem pendentes. As coordenadas são sintéticas e as ligações são parâmetros de operação. Não use para navegação.

A carga é aditiva. Fixe a semente na primeira carga. Outra semente não substitui registros já existentes. Repita testes com volumes novos para comparar contagens. `make reset-demo` recusa execução por padrão. **Destrutivo** — apenas em laboratório local descartável e com autorização, `CONFIRM=APAGAR_ATLAS_LITE make reset-demo` apaga os volumes da pilha dev, incluindo identidades, fila, estoque e resultados, e recria os dados de demonstração. Preserve backup antes de qualquer remoção.

### Propriedades do estoque

`scripts/test-ledger` executa Maven Failsafe, jqwik, Flyway e JaCoCo contra PostGIS descartável com a mesma imagem e os mesmos papéis do laboratório. Em Podman, abre um socket Unix em diretório temporário privado pelo tempo da execução. A porta PostgreSQL temporária só atende no loopback. Não usa o banco da pilha lite. O relatório está em `services/core/target/site/jacoco/index.html` e mede o processo Java de testes, sem incluir o processo do core atendendo Playwright. `make test-integration` também verifica a pilha ativa. A suíte de navegador inclui uma prova de renovação com o relógio real, que leva cerca de seis minutos.

### Arquivos CSV

Em Cadastros, um administrador pode abrir Arquivos CSV e arquivar a página atual. O volume local `exports` é privado do core. O acesso exige o mesmo vínculo de administrador e o mesmo autor. A cópia vale por 24 horas. Faça backup consistente do banco e desse volume em conjunto. O download direto em Exportar página não cria cópia. O reset destrutivo de laboratório também exclui esse volume.

### Pedidos, compras e demanda

Use sessões privadas distintas para alternar papéis. Em Compras, compras.demo compara ofertas, publica cotações e solicita material para uma data válida. Em outra sessão, admin.demo aprova. Ao atualizar, o comprador emite, registra documentos parciais ou devoluções e informa atrasos. Toda entrada fica bloqueada até inspeção em Estoque. O portal cliente.demo permite consultar apenas pedidos do cliente vinculado. Em Pedidos, planejamento.demo acessa Demanda e previsão, seleciona unidade, SKU e períodos, registra volumes passados e ajusta os totais futuros.

Para reproduzir o gate comercial, execute `scripts/accept-g2` na raiz de um clone novo sem .env e sem .local. O script usa 28180 em loopback, dados sintéticos, projeto de teste exclusivo e volumes descartáveis. Inclui duas cargas de cada escala, pedidos micro antes de expandir a rede, testes de compras, demanda, autorização, concorrência, contratos, reconciliação e reinício. A execução completa de CI também cobre a expiração real de sessão.

### Produção e preparação da expedição

Em um clone novo da revisão que deseja testar, sem `.env` ou `.local`, execute `timeout 1200 scripts/accept-production` para o G3 na porta 28180 ou `timeout 1200 scripts/accept-warehouse` para o G4 na porta 38180. Use um clone por execução. Ambos criam projetos de teste isolados, usam dados sintéticos e preservam volumes ao parar os serviços. O G4 produz o lote, armazena os 20 kits aprovados, aloca 12 e 8 e prepara o pedido doméstico em duas caixas. O roteiro inclui reinício e conferência de saldos e eventos.

Na pilha local, abra **Estoque → Planta do armazém** em uma fábrica ou CD. Veja o [roteiro do armazém](docs/runbooks/warehouse.md) para operar endereçamento, coleta, embalagem, doca e indicadores. A preparação mantém as reservas. O despacho depende da verificação de carga e viagem na Onda 5.

### Atlas Digital Twin Engine 3D (Ondas 3D-00 a 3D-18)

O Atlas Enterprise incorpora um motor integrado de gêmeos digitais industriais 3D acessível pela aba **Gêmeo 3D** em `http://localhost:8180`, sem produto separado e preservando o Core Java como autoridade operacional (`V67`–`V70`). O aceite está em revisão a partir da [Onda 3D-01](docs/3d/EXECUTION_STATE.md). Os ambientes combinam projeções do Core e simulações locais de laboratório.

- **40 famílias GLB procedurais** (`120` binários LOD0–2, `5.142,6 KiB`, rebuild determinístico sem Blender via `make assets-build && make assets-validate`).
- **7 ambientes 3D de laboratório:** Network World (WGS84→ENU + chunks + drill-in), Smart Factory (IK 6-DOF + KIT-A), Robotized Warehouse (1.080 bins + deadlock + scan), Cargo Engineering (200 caixas + COM + lab frenagem Rapier), Port Terminal (2.040 contêineres + STS/RTG + interlock), Rail Yard (reservas de bloco 409 + arc-length + transbordo) e Data Center 42U (telemetria read-only `OBSERVED`/`ESTIMATED`/`NA`/`SIMULATED`).
- **Ferramentas de engenharia:** Biblioteca 3D, Laboratório Físico Rapier WASM, Viewer de Mecanismos & IK, Scene Studio (gizmos, 120 undo/redo, 409 conflict, aprovação SoD), Controle Multiagente 1k e Simulation Theater 3D (`DT-S00..S13`, 10k eventos).

```bash
make assets-build        # gera 40 famílias GLB (LOD0-2) + manifesto + registro
make assets-validate     # valida glTF 2.0, licenças, triângulos, rigs e SHA-256
make test-3d-unit        # testes unitários Java 3D/Rail/DC + Vitest 3D
make test-3d-traceability # verifica os IDs e as referências de aceite
make test-3d-e2e         # suíte Playwright de integração 3D
make bench-3d            # diagnóstico de frames, agentes e memória
make demo-3d             # verificação da pilha para o roteiro guiado 3D
make verify-3d           # verificação consolidada da expansão 3D
```

Documentação 3D: [Matriz 3D](docs/3d/TRACEABILITY.md) · [Parecer parcial](docs/3d/RELEASE_REPORT.md) · [Benchmarks](docs/3d/BENCHMARKS.md) · [Roteiro Demo](docs/3d/DEMO_SCRIPT.md) · [Guias & Runbooks](docs/3d/GUIDES.md).

### Operações portuárias

O [roteiro do porto](docs/runbooks/port.md) cobre cadastro, compatibilidade física, planejamento de berço e guindaste e aprovação em outra sessão. Use porto.demo para solicitar e admin.demo para revisar. Em clone limpo, `timeout 1680 scripts/accept-port` usa a porta 48181 e preserva os volumes de teste. Para o agendamento de exportação dos oito kits, execute `ATLAS_EXPORT_GATE=1 timeout 1700 scripts/accept-warehouse` em um segundo clone limpo na porta 38195. O roteiro cobre a reserva no transporte e a leitura pelo terminal. As aprovações e reservas ainda não executam movimentações físicas. Veja o [aceite de transporte](docs/evidence/wave-05/g5.md) e a [matriz](docs/TRACEABILITY.md) para o escopo verificado.
