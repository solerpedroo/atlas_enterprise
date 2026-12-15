# Autorização no laboratório

| Ação | ADMIN | AUDITOR | Sem vínculo |
|---|---|---|---|
| Listar vínculos próprios | Sim | Sim | Lista vazia |
| Listar ou consultar jobs da organização | Sim | Sim | 403 |
| Submeter diagnóstico | Sim | 403 | 403 |
| Recurso de outra empresa sob contexto próprio | 404 | 404 | 403 |
| Acessar sem JWT | 401 | 401 | 401 |

As permissões futuras são negadas por padrão. Planejador propõe planos, aprovação exige permissão própria. Comprador opera POs. Supervisor opera fábrica. Operador de armazém atua por unidade, reconciliação exige permissão distinta. Gestor de transporte planeja e despacha. Operador portuário atua no terminal. Motorista vê viagens atribuídas e cliente só seus pedidos. Financeiro fecha custos. Auditor somente lê. A delegação não pode ampliar a autoridade do concedente. Validar por teste a cada nova API antes de liberar o papel.

## STRIDE

| Risco | Controle já testável | Trabalho pendente |
|---|---|---|
| Identidade falsa na SPA ou API | PKCE S256, JWT com issuer e audience, 401 sem token | rotação, regressão JWKS e TLS fora do loopback |
| Evento ou comando adulterado | hash e validação de resultado, confirmação e PKs, 409 por chave | ACL por fila, versão, assinatura de artefatos, controle de uploads |
| Repúdio na API e worker | ator no job, correlationId em outbox e logs | auditoria append-only de ações e rejeições por domínio |
| Dados expostos em consultas, exportações e SSE | query por vínculo e tenant, 403 e 404, token em memória, CSP e ausência de access log | autorização em stream, cache e arquivos, expiração, proteção de CSV |
| Saturação por payload ou job | 32 KiB no gateway, 100 massas, cota de pendências, worker limitado | rate limit por identidade, backpressure, quotas de importação e de solver |
| Escalada entre bancos e empresas | conexão engine→atlas negada, auditor bloqueado, API não altera vínculos | isolar migrações em processo separado, grants por site, testes de delegação |

Não expor serviços internos, consoles, OpenAPI ou métricas na internet. Apenas dados sintéticos. Nenhuma garantia regulatória. Para investigar problemas, consultar logs pelo ID da execução. Não exportar headers, .env, tokens ou sessão do browser.

## Onda 1

| Escopo | ADMIN | WAREHOUSE | AUDITOR |
|---|---|---|---|
| Produtos, exportação da página | leitura | leitura | leitura |
| Cadastro de produto, unidade e CSV | criar | negado | negado |
| Auditoria administrativa | consulta | negado | negado |
| Saldos, movimentações, contagens e SSE | por unidade | por unidade | por unidade |
| Entrada, inspeção, transferência e reserva | por unidade | por unidade | negado |
| Abrir e informar contagem | negado | por unidade, somente própria | negado |
| Revisar e ajustar contagem | por unidade, outro ator | negado | negado |
| Diagnóstico assíncrono | submeter e consultar | consultar | consultar |

O operador estoque.demo tem grant apenas na FAB-01. O seed concede ao administrador e auditor Demo acesso às quatro unidades iniciais. Uma unidade adicional criada pelo administrador não herda concessões amplas. O filtro de unidade não se aplica ao catálogo de produtos da empresa. A segregação foi testada com sessões distintas. Proteção adicional contra comprometimento do banco, revisão de acesso extremo a extremo e política de retenção permanecem fora da validação atual.
