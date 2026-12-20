# Relatório parcial da Onda 5 em 19/12/2026

O intervalo de implementação começou em a1b7b23 na main. O último código da aplicação nesta avaliação é 1bf3cb3. A verificação da matriz foi adicionada em efe4b89. O registro descreve um laboratório local com dados sintéticos. A avaliação independente da versão final permanece pendente.

## Resultado

A [matriz](../../TRACEABILITY.md) distingue 93 requisitos dos controles de avaliação. Dos 93, há 24 PASS, 31 IN_PROGRESS e 38 NOT_STARTED. G0 a G4 passaram em revisões anteriores. G5 continua em validação. Dezenove fluxos E2E têm três PASS, cinco em curso e onze sem execução formal. Quatro de oito metas de desempenho têm PASS. Os dez cenários S00 a S09 continuam sem aceite formal. A contagem de testes Playwright é independente dos fluxos E2E do contrato.

Há 11 requisitos aprovados de 12 na Onda 5. O critério para mudar de onda inclui concluir TMS-07 e repetir a [conferência de G5](g5.md) na revisão candidata. A porcentagem por requisito não estima prazo ou esforço. Os gates já aprovados não atestam conclusão de todos os requisitos das ondas anteriores.

## Resultados reproduzíveis

| Revisão | Ensaio | Resultado observado |
| --- | --- | --- |
| e32136c | [Duas origens](kit-regional-e32136c.txt) | FAB-01 e CD-01. Referência v2 e OR-Tools com [114 km e R$ 572,05](regional-e32136c.png) por alternativa. Histórico e duas aprovações persistiram. |
| 99999be | [Reprogramação](kit-schedule-99999be.txt) | Coleta preservada. O serviço na parada 2 foi adiado em 43 s. Tentativa sem sucesso, dois comprovantes, 12 kits entregues e retorno obrigatório. |
| ba37407 | [Encerramento por falha](kit-failure-ba37407.txt) | Uma saída, uma parada pulada com autorização e dois volumes ainda sob custódia após reinício. O saldo permaneceu igual ao do despacho. |
| 3783672 | [Atualização da V43 para a V44](kit-rescue-3783672.txt) | Conflito com manutenção, aprovação por segunda pessoa, proteção do turno e reserva preservada. Viagem original encerrada e pane aberta. |
| 3783672 | [Regressão local](verify-3783672.txt) | make doctor smoke e make verify com saída 0. Passaram 41 testes Java, oito integrações PostGIS, 82 testes do motor, 34 da web e 41 testes Playwright. |
| 1bf3cb3 | [Separação entre motoristas](kit-scope-1bf3cb3.txt) | A equipe reservada não acessou a viagem da outra pessoa, não recebeu custódia e não conseguiu ler o histórico restrito de decisões. |

O [circuito completo em clone limpo](kit-rescue-1bf3cb3.txt) retornou 0. A desmontagem precisou forçar a saída do Core. A [correção em cb5de12](kit-stop-cb5de12.txt) foi validada separadamente em dois desligamentos e um reinício com o mesmo histórico.

As imagens de [horários](schedule-99999be.png), [custódia](failure-ba37407.png) e [reserva](rescue-3783672.png) correspondem aos ensaios identificados. Não foram usados dados pessoais de clientes ou motoristas reais. Não houve publicação.

## Limites da avaliação

Ainda não ocorreu transferência física da carga após pane. A reserva do socorro somente impede conflitos de agenda. Para retomar, implementar a confirmação do ponto de encontro e o deslocamento da dupla substituta antes de admitir a conferência dos volumes. Preservar a custódia anterior até a transferência, depois validar a continuidade da entrega e as exceções de via bloqueada e atraso. Ver [ADR 057](../../adr/057-rescue-assignment.md), [limitações](../../KNOWN_LIMITATIONS.md) e [registro experimental](../../EXPERIMENT_LOG.md).

Execução por Codex na main, Git, Podman rootless, Maven, Python, Node e Playwright. Sem nova intervenção humana durante esta retomada. Tempo ativo, tokens, custo, versão exata do modelo, severidade agregada de defeitos e notas de prontidão não foram medidos. Não houve revisão independente.
