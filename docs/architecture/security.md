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
| Repúdio na API e worker | ator no job, correlationId em outbox e logs | retenção e alertas por domínio |
| Dados expostos em consultas, exportações e SSE | query por vínculo e tenant, 403 e 404, token em memória, CSP e ausência de access log | arquivos duráveis e política de retenção |
| Saturação por payload ou job | 32 KiB no gateway, 100 massas, cota de pendências, worker limitado | rate limit por identidade, backpressure, quotas de importação e de solver |
| Escalada entre bancos e empresas | conexão engine→atlas negada, auditor bloqueado, vínculos limitados ao escopo do administrador | isolar migrações em processo separado e testar revogação em trânsito |

Não expor serviços internos, consoles, OpenAPI ou métricas na internet. Apenas dados sintéticos. Nenhuma garantia regulatória. Para investigar problemas, consultar logs pelo ID da execução. Não exportar headers, .env, tokens ou sessão do browser.

## Onda 1

| Escopo | ADMIN | WAREHOUSE | AUDITOR |
|---|---|---|---|
| Produtos, exportação da página | leitura | leitura | leitura |
| Cadastro de produto, unidade, ligação e CSV | criar e revisar | negado | negado |
| Auditoria administrativa | consulta | negado | ações próprias, produtos e jobs |
| Saldos, movimentações, contagens e SSE | por unidade | por unidade | por unidade |
| Entrada, inspeção, transferência, reserva, consumo, descarte e devolução | por unidade | por unidade | negado |
| Abrir e informar contagem | negado | por unidade, somente própria | negado |
| Revisar e ajustar contagem | por unidade, outro ator | negado | negado |
| Diagnóstico assíncrono | submeter e consultar | consultar | consultar |

O operador estoque.demo tem grant apenas na FAB-01. O seed concede ao administrador e ao auditor Demo acesso às unidades da fixture. A conta multi.demo começa sem unidade na Demo e com acesso à FAB-01 na Lab. Somente o administrador pode alterar vínculos e escopos, conforme [ADR 012](../adr/012-delegation.md). Uma unidade adicional criada pelo administrador não herda concessões amplas. O filtro de unidade não se aplica ao catálogo de produtos da empresa. A segregação foi testada com sessões distintas. Proteção adicional contra comprometimento do banco, revisão de acesso extremo a extremo e política de retenção permanecem fora da validação atual.

Arquivamento CSV exige administrador e o download persistido exige também autoria dentro da empresa. Recusas 4xx autenticadas com vínculo guardam método, modelo da rota, status e correlação. Sem vínculo, não há registro no diário da organização alheia. O agendador de expiração e as conclusões assíncronas usam ator de sistema sem login. Ver [ADR 013](../adr/013-export-storage.md).

## Onda 2

As operações internas de leitura de produtos, unidades e posições também estão disponíveis para BUYER e PLANNER no seu escopo. Nenhum desses dois papéis altera estoque diretamente. O comando de recebimento de compra afeta o ledger somente por um documento autorizado.

| Recurso | ADMIN | BUYER | PLANNER | AUDITOR | WAREHOUSE | CUSTOMER |
|---|---|---|---|---|---|---|
| Pedidos | leitura e comandos | leitura | leitura | leitura | leitura | apenas próprios |
| Ofertas e histórico | leitura e publicação | leitura e publicação | negado | leitura | negado | negado |
| Solicitar compra | negado | permitido | negado | negado | negado | negado |
| Aprovar compra | permitido, outro ator | negado | negado | negado | negado | negado |
| Emitir, cancelar, receber, devolver e informar atraso | permitido | permitido | negado | somente leitura | negado | negado |
| Observar demanda e ajustar plano diário | leitura e escrita | negado | leitura e escrita | leitura | negado | negado |

Pedidos internos exigem concessão de origem e destino. Compras exigem concessão de fornecedor e destino. A demanda é consultada por unidade. Uma ocorrência mostra somente pedidos com destino autorizado. O cliente não recebe dados de saldo livre, compras previstas ou risco de fornecimento. Um vínculo com o cliente DEST-01 não equivale a uma concessão de unidade.

## Materiais e compras

ADMIN e PLANNER podem calcular o MRP e liberar suas próprias necessidades. AUDITOR consulta as composições autorizadas. BUYER consulta a fila das fábricas sob seu escopo e solicita uma compra usando uma oferta acessível. A ação não dá acesso ao restante do cálculo do planejador. ADMIN aprova a compra em identidade distinta. A relação entre necessidade e compra não pode ser modificada ou excluída pelo papel do Core. O consumidor valida períodos contra o snapshot original antes de aceitar o resultado.
