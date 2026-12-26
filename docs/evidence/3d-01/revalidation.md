# Revalidação do Workbench e do teatro em 26/12/2026

Base 86c7cf2d. Clone local isolado em .local/clock86, projeto Compose atlas_test_clock_86c7cf2d e porta 38179. O clone recebeu os arquivos alterados antes das compilações. O SHA de referência descreve os arquivos de código na main. A pilha padrão na porta 8180 foi somente consultada. Todos os dados são de laboratório. Os logs brutos e as sessões do navegador ficam fora do Git.

## Regressões reproduzidas

Em 86c7cf2d, após adicionar apenas os testes de escopo, `timeout 160 scripts/browser twin-scope.spec.ts` saiu com 1. As duas provas falharam.

- O operador de porto viu 37 unidades adicionais. A lista incluía o layout criado na fábrica. Snapshot, detalhe e exportação da fábrica retornaram 200. A leitura do terminal permitido retornou 403. A projeção usava colunas ausentes.
- A adição de um piso de armazém depois de duas máquinas manteve o cursor 2. A revisão da fábrica não representava a atualização do armazém.
- O replay local comparava uma constante consigo mesma. O relatório anterior incluía 14 cenários mesmo com somente três abertos pelo teste. Por isso a aprovação consolidada foi retirada.

## Execuções e evidências

| Escopo | Comandos | Saída | Resultado observado |
|---|---|---:|---|
| Pilha existente | `make doctor smoke` | 0 | Disponibilidade da instalação anterior |
| Laboratório separado | `make bootstrap`, `make up`, `make seed`, `make doctor smoke` | 0 | Banco e autenticação próprios |
| Core atualizado | `scripts/maven package`, `scripts/compose build core`, reinício no mesmo volume, `make doctor smoke test-contract` | 0 | Migração progressiva V70, OpenAPI e tipos conferidos |
| f6706205 | `make lint test-3d-unit`, `scripts/browser -g G3D-01` | 0 | 8 testes Java, 34 Vitest e 3 Playwright |
| b57183d3 com testes atualizados | `make lint test-unit assets-validate` | 0 | 86 Core, 128 Engine, 72 Web, 40 famílias e 120 GLB, 5.142,6 KiB |
| 25d0163d | `npm --prefix apps/web run lint`, `npm --prefix apps/web run build`, `scripts/compose build web`, reinício, `make up doctor smoke test-3d-e2e` | 0 | 17/17 Playwright em 2,2 min. A tentativa anterior ao ajuste do selo e espera passou em 1,7 min |
| Regressão base anterior à última mudança do editor | `scripts/browser accessibility.spec.ts scene.spec.ts warehouse-twin.spec.ts simulation-lab.spec.ts` | 0 | 9/9 em 39,2 s. O teste de cancelamento não comprova que o serviço de execução estava parado |
| Integração | `make test-integration` | 2, depois 0 | A primeira execução detectou troca da imagem Web no meio do teste. Após recriar a pilha, Maven registrou 86 testes e 8 IT, migrações até V70 e verificações SQL sem falha |
| 08852415 | `make test-3d-traceability` | 0 | Quatro testes estruturais e 167 identificadores |
| 08852415 | `python3 -B scripts/3d/check_traceability.py --release` | 2 | Recusa esperada, 166 itens em revisão. O alvo completo verify-3d ainda não foi reexecutado |

A nova prova de escopo exige 404 fora da unidade em snapshot, stream, detalhe, exportação e validação. Exige 200 no terminal permitido, armazém não vazio na fábrica para o administrador e 403 na leitura de comparação para o operador de porto. A cobertura de 404 entre organizações e a recusa de autoaprovação pertencem ao teste do Workbench.

O teste de recuperação provocou falha de transporte durante a leitura, sem substituir dados do servidor. Na repetição de 25d0163d, ocorreram duas interrupções. Cursor 2 após as máquinas, 3 após o piso e 6 após mais três máquinas. O navegador enviou Last-Event-ID 3, manteve duas linhas em STALE enquanto a resposta estava retida e passou a cinco linhas em LIVE. [Seleção PRO-02 preservada na planta e na tabela](resynced.png).

No [teatro](../3d-15/comparison.png), a comparação foi igual após cancelar a reprodução local, diferente após cadastrar uma máquina em outra unidade de laboratório e indisponível ao interromper a consulta. [Resultado limitado a DT-S12, DT-S13 e DT-S00](../3d-15/g3d-15-summary.json). Nenhuma destas medições demonstra invariância de todo o banco, fidelidade física ou integração dos 14 cenários com o Engine.
