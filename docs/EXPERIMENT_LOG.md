# Registro experimental

15/12/2026, Codex baseado em GPT-6 conforme ambiente. Versão mais específica, custo, tokens e tempo ativo não medidos. Uma solicitação inicial, uma instrução adicional de commits por arquivo. Sem edição humana observada durante a execução. Ferramentas de terminal, Git, documentação pública, bibliotecas via registros oficiais e wrapper Maven oficial 3.3.4. Nenhum push ou serviço pago.

- Inspeção inicial em cead8b6. Apenas README rastreado. Plano preservado no commit c31fd77. Docker e provedor Compose ausentes. Consulta de cgroups com campo incorreto falhou, modo rootless confirmado com Host.Security.Rootless. Provedor isolado em .local/compose.
- Primeiro RabbitMQ parou por eacces no cookie Erlang. Arquivo criado por root antes do processo rabbitmq. Verificação de saúde passa a usar su-exec rabbitmq. Reinício e verificação dos cinco serviços internos saudáveis.
- Maven com Java padrão local falhou na compilação release 21. JDK local Microsoft 21 selecionado, compilação e teste modular passaram. mypy detectou opcionais na entrega AMQP, depois import incorreto de exceção. Guardas e import explícito corrigiram. Ruff corrigiu imports e UTC.
- OpenAPI sem info na primeira geração. Incluídos metadados. Após rebuild, podman inspect mostrou container a103429c18cf e imagem 81ca25180adf. Recriar explicitamente para garantir validação da revisão certa.
