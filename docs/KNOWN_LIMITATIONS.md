# Limites observados

Execução local de desenvolvimento. Somente o seed de identidades e o job de diagnóstico estão em integração. Não usar dados de produção. A matriz de rastreabilidade registra os MUST pendentes. Sem release, validação independente, varredura completa de segurança ou resultados de performance. Migração de credencial separada no Flyway, ainda injetada no processo do core. Broker compartilhado entre publicador e worker no laboratório, sem ACL por fila. Antes da entrega, isolar os privilégios, exercitar falhas e documentar recuperação da fila morta.
