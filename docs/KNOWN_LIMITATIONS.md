# Limites observados

Somente laboratório local. Sem release, revisão independente, varredura completa de segurança ou resultados de performance. A matriz registra os MUST pendentes.

- O seed inclui quatro usuários, quatro unidades e oito SKUs por organização e saldos de abertura de COMP-A/B. Micro, demo e stress não estão completos. Executar testes na base lite adiciona registros sintéticos. O pipeline limpo separa e remove seus volumes.
- Sessões de teste cobrem administradores, operador de armazém e auditor. O fluxo de dados mestres ainda precisa de atualização de cadastros, calendários, capacidades, ligações e participantes. Faltam gestão de usuários, delegação e papéis adicionais. A consulta de riscos mostra disponibilidade, validade e idade desde a criação do lote. Cobertura por consumo e excesso ainda pendentes.
- Auditoria append-only de comandos bem-sucedidos. Ampliar para recusas e jobs e separar identidade do agendador na expiração. Eventos de estoque chegam à UI via SSE a partir do PostgreSQL. Falta divulgação de eventos de domínio ao broker, além do diagnóstico. Arquivos de longa duração e permissões correspondentes ainda não implementados. Sem validação de isolamento completa.
- Credencial de migração separada no Flyway, ainda injetada no processo do core. Broker compartilhado entre publicador e worker no laboratório, sem ACL por fila. Antes da entrega, isolar privilégios e testar recuperação da fila morta. O worker de diagnóstico não implementa o ciclo integral de jobs de G7.
- Uso de Compose via Podman rootless verificado localmente. Docker e GitHub Actions não foram executados neste host. Faltam Testcontainers, cobertura completa, carga, backup e restauração integral e demais verificações do G10.
