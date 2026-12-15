# Limites observados

Somente laboratório local. Sem release, validação independente, varredura completa de segurança ou resultados de performance. A matriz registra os MUST pendentes.

- O seed inclui identidades, quatro unidades e oito SKUs por organização e saldos de abertura de COMP-A/B. Os conjuntos micro, demo e stress completos ainda não existem. A aplicação de testes de estoque no perfil lite cria unidades e SKUs sintéticos de teste. O pipeline limpo separa e remove seus volumes.
- Usuários de teste são administradores e auditor. Grants por unidade disponíveis, escrita ainda restrita aos administradores. A tela de estoque suporta saldos, consulta de movimentos, reservas e liberação. Recebimento, inspeção e transferências estão só na API. Não há fechamento contábil nem integração com compras. Expiração automática ainda sem ensaio temporal.
- Auditoria append-only de comandos de domínio bem-sucedidos. Ampliar para recusas e jobs, separar identidade de serviço na expiração. Falta a publicação dos eventos de estoque e a verificação de autorização em exportações, arquivos e SSE. Sem validação de isolamento completa.
- Credencial de migração separada no Flyway, ainda injetada no processo do core. Broker compartilhado entre publicador e worker no laboratório, sem ACL por fila. Antes da entrega, isolar privilégios e testar recuperação da fila morta. O worker de diagnóstico não implementa o ciclo integral de jobs de G7.
