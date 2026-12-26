# Rascunhos, concorrência e integridade transacional em 26/12/2026

Ensaios no mesmo laboratório de [revalidação](revalidation.md), com Core, PostgreSQL, Keycloak e navegador reais. A falha foi induzida no caminho de retorno, depois de receber e conferir o HTTP 201 ou 200 do servidor. O teste não fornece nenhuma resposta sintética.

## Repetição

- Em 25d0163d com a nova prova, `timeout 125 scripts/browser twin-retry.spec.ts` saiu com 1. Duas requisições PUT idênticas e concorrentes obtiveram 200 e 409. O POST confirmado no servidor e interrompido no retorno deixou a mensagem inicial na tela por mais de 12 segundos.
- Em 97dc508c, `scripts/maven package`, builds Core e Web, `npm --prefix apps/web run lint`, `make up doctor smoke contracts test-contract` saíram com 0. Contrato PUT regenerado com Idempotency-Key opcional.
- `timeout 180 scripts/browser twin-retry.spec.ts twin-editor-3d05.spec.ts` saiu com 0, três testes em 19,7 s. Os dois PUT concorrentes retornaram 200 para a revisão 2 do mesmo objeto. Reutilizar a chave com conteúdo diferente resultou em 409. Uma edição independente válida avançou para 3. A repetição antiga retornou 409 e preservou a nova edição.
- Ao interromper a resposta do POST e depois a do PUT, a tela informou falta de confirmação. Cada nova tentativa manteve a chave da operação correspondente. A consulta direta confirmou o mesmo ID, revisão 1 após criar e 2 após atualizar.
- `make lint test-unit assets-validate` e `make test-integration` saíram com 0. 86 testes Core, 128 Engine, 73 Web, 8 testes de integração Java e verificações SQL. O teste de histórico verifica que um gesto posterior ao salvamento não sobrescreve o ponto salvo.
- `timeout 380 make test-3d-e2e` saiu com 0 em 97dc508c. Os 19 testes de navegador passaram em 2,3 min. A contagem é de testes, sem equivalência com os 19 gates.

## Contador da projeção

Após incluir `TwinProjectionClockIT` em 4c543c25, `timeout 480 make test-integration` saiu com 0. Os 86 testes unitários e 9 testes de integração Java passaram. O caso novo levou 5,948 s em Testcontainers, com PostGIS e migrações até V70. Usou duas organizações com o código FAB-01, verificou o adiamento até o commit, um incremento por unidade e transação, rollback após forçar a execução dos triggers e isolamento do segundo contador. A tentativa de alteração direta pelo papel da aplicação retornou SQLSTATE 42501.

A recuperação do editor cobre o reenvio do último conteúdo idêntico na sessão aberta. As transições posteriores ao rascunho e reenvios após nova sessão ainda requerem validação, conforme [ADR 093](../../adr/093-twin-draft-retry.md).
