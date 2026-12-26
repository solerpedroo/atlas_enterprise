# Estado da execução 3D em 26/12/2026

Branch main. Auditoria inicial G3D-00 mantida. **Onda atual 3D-01 reaberta.** O histórico em 86c7cf2d indicava conclusão integral. A [revalidação](../evidence/3d-01/revalidation.md) demonstrou regressões que invalidam aquele parecer. Ver [matriz](TRACEABILITY.md), [limites](KNOWN_LIMITATIONS.md) e [parecer parcial](RELEASE_REPORT.md). G10 da base continua parcial.

## Retomada

1. Ler AGENTS.md, os dois contratos, docs/STATUS.md e este arquivo. Conferir `git status -sb`, índice e alterações desde 45ed0665. Não sobrescrever trabalho concorrente. Um commit local por arquivo e incremento, sem publicação.
2. A pilha padrão em 8180 foi apenas consultada. As correções foram compiladas e exercitadas na cópia .local/clock86 em 38179. A cópia parte de 86c7cf2d e contém os arquivos de produto e testes atualizados. Verificar identidade do código antes de reutilizá-la. As tarefas de laboratório executam via serviço de usuário Podman. Conferir saídas locais de draftgreen, draftchecks, draftall, draftclock, grantfresh e grantall antes de repetir comandos.
3. Conferir `make doctor smoke` com a pilha ativa. Para a cópia isolada, entrar em .local/clock86 e definir `export COMPOSE_PROJECT_NAME=atlas_test_clock_86c7cf2d` no processo. Não substituir volumes locais nem propagar segredos. Para nova reprodução usar clone local limpo, projeto atlas_test exclusivo, bootstrap, ATLAS_ENV=test e porta livre antes de build, up e seed.
4. Continuar em INT-03. Repetir validação, submissão, aprovação, publicação e criação de cenário após perda da resposta. Verificar uma única transição e um único evento, chave divergente 409 e acesso revogado. A revogação durante o stream e a troca A/B já têm prova em twin-grant.spec.ts. Testar expiração de sessão e autorização dos controladores rail, métricas e assets.
5. Para G3D-01 ainda conferir vínculos e versões, manifesto por revisão, deltas, worker e igualdade de estado entre API, tabela e malha. Preservar as dependências da matriz, rever o catálogo em G3D-02 e reexecutar as ondas dependentes. Manter os objetivos do contrato original.

## Evidências e decisões

- [ADR 091](../adr/091-twin-projection-clock.md) e [ensaio de escopo](../evidence/3d-01/revalidation.md) para grants, projeções e cursor.
- [ADR 092](../adr/092-theater-measurement.md) e [resultado do teatro](../evidence/3d-15/g3d-15-summary.json) para as duas leituras operacionais.
- [ADR 093](../adr/093-twin-draft-retry.md) e [ensaio de reenvio](../evidence/3d-01/draft-retry.md) para POST e PUT de rascunho.
- Em main, executar `make test-3d-traceability`. O verificador em modo `--release` deve continuar retornando 2 enquanto houver revisão pendente. O parecer final exige a execução completa do contrato.

## Último ciclo encerrado em 26/12/2026

Em 45ed0665, as seis verificações focadas de escopo e rascunhos passaram. A [execução de navegador completa da suíte 3D atual](../evidence/3d-01/playwright-45ed0665.json) terminou com 20/20 em 2,1 min, saída 0. A cobertura ainda é parcial em relação aos MUST. A [auditoria de dependências](../evidence/3d-17/scan-revalidation.md) agora propaga falhas. A conferência estrutural da matriz passou em cinco casos. A validação de liberação retornou 2 conforme esperado. Não há testes pendentes deste ciclo. A pilha isolada ficou ativa em 38179.

Próxima alteração concreta em TwinSceneController.validateLayoutEndpoint e SceneStudio.runLifecycleAction. Reproduzir primeiro a duplicação de LayoutValidated após resposta perdida, contando os eventos da mesma revisão. Reutilizar o Journal transacional com autorização verificada antes da consulta. Não aprovar INT-03 apenas com a cobertura do PUT.
