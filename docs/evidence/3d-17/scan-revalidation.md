# Auditoria parcial de segurança em 26/12/2026

Em 7bdba0ce o scanner passou a propagar o erro de npm audit. Antes o comando tinha `|| true` e permitia uma conclusão positiva mesmo se nenhuma auditoria fosse possível. O limite do processo é 90 segundos e o corte de bloqueio inclui severidade alta. A busca por padrões de segredos imprime somente nomes de arquivos. O ensaio usou a cópia local de laboratório descrita na [revalidação](../3d-01/revalidation.md).

| Comando | Saída | Evidência |
|---|---:|---|
| `bash -n scripts/security-scan` | 0 | Sintaxe aceita |
| `timeout 135 scripts/security-scan` | 0 | Core e Engine com UID 10001, Web com UID 101, verificações SQL e cabeçalhos concluídos. As sete rotas amostradas retornaram 401 sem autenticação, inclusive sites, layouts e leitura do Core |
| `npm_config_offline=true timeout 110 scripts/security-scan` | 0 | Não reproduziu indisponibilidade do registro. Inconclusivo como teste negativo |
| `npm_config_registry=http://127.0.0.1:1/ npm_config_fetch_retries=0 timeout 100 scripts/security-scan` | 1 | ECONNREFUSED no endpoint de auditoria. Nenhuma linha de aprovação final |
| `timeout 135 scripts/security-scan` | 0 | Repetição com configuração normal. npm audit não apontou vulnerabilidades nas dependências de produção do frontend |
| `make -n verify-3d` em 77ea6310 | 0 | Inspeção de ordem apenas. Inclui a integração PostgreSQL e a conferência da matriz na saída |

Na main, a consulta de nomes sensíveis retornou zero arquivos e git grep para as assinaturas do scanner retornou 1, sem correspondências. Não se trata de avaliação completa dos componentes, das dependências de desenvolvimento, de segredos, das licenças ou do SBOM. SEC3D-04 continua em revisão.
