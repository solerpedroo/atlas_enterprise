# Atlas Enterprise · relatório técnico parcial

20/12/2026 · laboratório local · **PARTIAL** · Onda 6

O recorte atual cobre as contingências antes do despacho e em trânsito, inclusive a recuperação de volumes e o prazo da equipe. O [aceite de G5](evidence/wave-05/g5.md) aprovou os onze critérios em e37369b. Permanecem pendentes a Onda 6 de portos e transporte multimodal, planejamento integrado, simulação, finanças, experiência transversal e os controles finais de segurança e confiabilidade. A [matriz](TRACEABILITY.md) também registra os MUST ainda abertos das ondas anteriores.

## Medição pelo contrato

| Grupo | Aceitos | Demais estados |
| --- | ---: | --- |
| Gates | 6/11 | G6 a G10 sem execução formal |
| Requisitos da Onda 5 | 12/12 | G5 aprovado em e37369b |
| MUST do produto | 25/93 | 30 em curso e 38 sem início |
| Fluxos de aceitação E2E | 3/19 | 5 em curso, 11 sem execução formal, nenhum classificado como FAIL ou BLOCKED |
| Metas PERF | 4/8 | PERF-01, 05, 06 e 07 sem execução formal |
| Cenários de simulação | 0/10 | S00 a S09 sem execução formal |

G0 a G5 têm aprovações históricas no escopo dos gates. O número de requisitos aprovados não mede esforço restante. Os testes Playwright individuais são distintos dos dezenove fluxos formais.

## Ambiente e rastreabilidade

Codex em Linux com Podman rootless, Java 21, Spring, PostgreSQL/PostGIS, Python, OR-Tools, Keycloak, RabbitMQ, React e Chromium. Consulte as [dependências](architecture/dependencies.md) e o [procedimento local](../README.md). Apenas dados fictícios. A base desta sequência na main é a1b7b23. A retomada da implementação da V51 partiu de 9bb5dcb. Cada ensaio identifica o código que usou. Não houve publicação nem intervenção manual necessária na V51.

Não há medição independente da versão exata do modelo, custos, tokens, total de turnos, alterações humanas ou tempo ativo acumulado. O [diário](EXPERIMENT_LOG.md) registra os incidentes de teste e os resultados das repetições. Não há contagem validada de defeitos por severidade nem pontuação independente de prontidão. O relatório final e a atribuição de notas dependem da aceitação integral na mesma revisão.

## Resultados operacionais

| Código | Evidência | Interpretação |
| --- | --- | --- |
| f65a657 | [Duas entregas domésticas](evidence/wave-05/kit-double-f65a657.txt) | A referência v2 e o OR-Tools chegaram a 24.908 centavos cada, sem omissões, com os recursos e janelas do ensaio. O empate não evidencia ganho da otimização. |
| a0bc06c | [Benchmark sintético de transporte](evidence/wave-05/performance-a0bc06c.json) | Sementes 42, 43 e 44. Para 100 paradas e 20 veículos, referência de 1.977.661 centavos e OR-Tools de 1.143.507, sem omissões do solver. Máximo de 27,005 s incluindo validação de rota. No empacotamento, pior repetição de 0,644 s, com 198 volumes posicionados e duas omissões por massa e dimensões. Não são tempos de resposta da plataforma completa. |
| 3b3d4b9 | [Entrega pelo socorro](evidence/wave-05/kit-relief-3b3d4b9.txt) | Doze kits, dois volumes, sem segunda baixa. Validação de 240 m, 287 s e 25.659 centavos no percurso do substituto. |
| 23af30c | [Retorno após reparo](evidence/wave-05/kit-field-23af30c.txt) | A equipe original aguardou o reparo, o percurso de 50 m e a recepção. A [viagem](evidence/wave-05/field-23af30c.png) permaneceu encerrada por falha. |
| 05e27a3 | [Pane na base](evidence/wave-05/kit-depot-05e27a3.txt) | A baixa ainda não havia ocorrido. A viagem aprovada foi cancelada. Outro operador aprovou a substituta com o mesmo manifesto de dois volumes. O saldo foi preservado. A [tela](evidence/wave-05/depot-05e27a3.png) corresponde à situação após reinício. |
| 05e27a3 | [Regressão após despacho](evidence/wave-05/kit-driver-05e27a3.txt) | O motorista não pôde partir com o veículo bloqueado. A revisão de reparo exigiu outra pessoa. A reincidência voltou a impedir o uso. |
| b6a5dc4 | [Disputa pela carga](evidence/wave-05/lock-b6a5dc4.txt) | Durante o bloqueio da carga outra transação recebeu 55P03. A repetição após liberação cancelou os vínculos no interior da transação de teste. O rollback preservou o estado de entrada. |
| ba77cdb | [V52](evidence/wave-05/detour-ba77cdb.txt) | 51 testes unitários do Core, oito de integração e 34 da web. A pilha foi atualizada após o [ensaio de restauração](evidence/wave-05/restore-v51.txt). |
| 7b0d857 | [V53](evidence/wave-05/permit-7b0d857.txt) | 52 testes unitários do Core, oito de integração, 34 da web e 1.534 posições conciliadas. [Restauração da V52](evidence/wave-05/restore-v52.txt). |

## Regressão e cobertura

Em V53, a [regressão na base de desenvolvimento](evidence/wave-05/lite-failure-7b0d857.txt) terminou com 39 de 41 testes do navegador. Os [pilotos de atraso e desvio](evidence/wave-05/attempts-ba77cdb.txt) conferiram os novos planos, mas não chegaram à entrega. Em bc2d9f7, o cenário de pane aguardou o prazo real e prorrogou a missão. A verificação falhou por comparar os textos dos horários. Na [retomada com o teste e37369b](evidence/wave-05/kit-retry-resumed-e37369b.txt), houve uma recusa, autorização de nova tentativa, dois atendimentos, um comprovante para doze kits e retorno vazio. O teste dirigido não abrangeu a liberação na base. A [conferência dos dez cenários](evidence/wave-05/g5-e37369b.txt) terminou com 0 em e37369b. A [regressão limpa](evidence/wave-05/verify-ccb2e2c.txt) passou em 41 de 41 testes de navegador. A [repetição de resiliência](evidence/wave-05/kit-restart-0234d5d.txt) confirmou o encerramento ordenado dos serviços.

A [primeira execução de make verify](evidence/wave-05/verify-05e27a3.txt) e a [segunda execução](evidence/wave-05/verify-586100b.txt) retornaram 0. A segunda usou a aplicação de 586100b e executou 50 testes unitários do Core, oito integrações com PostGIS, 82 testes do motor, 34 da interface e 41 testes Playwright. O [cenário de panes sucessivas](evidence/wave-05/kit-successor-586100b.txt) confirmou, após reinício, a [referência à ocorrência seguinte](evidence/wave-05/successor-586100b.png), o saldo preservado e uma única reatribuição pendente. A [checagem da lite](evidence/wave-05/final-78a1305.txt) confirmou seis serviços saudáveis e 1.534 posições sem diferença física, reservada ou bloqueada.

O [ensaio com JaCoCo no Core](evidence/wave-05/kit-coverage-ba4d7bb.txt) e a [extensão dos casos negativos](evidence/wave-05/kit-limits-901440c.txt) medem o processo atendendo a API. A classe DepotFaults atingiu 56/56 linhas e 7/8 ramos. Em transport, os resultados acumulados deste circuito foram 1.538/2.558 linhas e 499/1.231 ramos. As medições são parciais. Não há comprovação de cobertura integral do domínio. A segunda medição reutilizou o clone com as duas panes. A execução inicial do clone antecedeu os novos casos de limites.

## Segurança e integridade

A [decisão de bloqueio](adr/064-depot-fault.md) separa confirmação na base, cancelamento, nova atribuição e reparo. As recusas exercitadas incluem tenant alheio, papel de motorista, versão obsoleta, tentativa de despacho, autoaprovação e troca da evidência de reparo. O [backup pré-migração](evidence/wave-05/restore-v50-05e27a3.txt) foi restaurado em uma instância isolada. Permanecem pendentes a restauração conjunta com identidade e arquivos, a validação de recuperação completa e a revisão independente de segurança.

## Reprodução e limites

O lançador de make demo foi alterado durante a primeira preparação e a execução terminou com código 2 após o ensaio. A correção passou pela [reabertura da base anterior](evidence/wave-05/kit-reopen-d2eb0d9.txt) e pela [repetição completa em um novo clone](evidence/wave-05/kit-guided-d2eb0d9.txt), ambas com código 0 e resposta HTTP 200. O laboratório de d2eb0d9 executou o circuito sintético e confirmou o histórico no navegador. A revisão de testes 901440c acrescentou os limites da paginação e da revisão. Naquela medição, o código de aplicação e os contratos eram os de 586100b.

Para executar cada variante sem misturar históricos, siga a [conferência de G5](evidence/wave-05/g5.md) e o [roteiro do laboratório](DEMO_SCRIPT.md). Para retomar a implementação, consulte o [estado atual](STATUS.md) e os [limites conhecidos](KNOWN_LIMITATIONS.md). A indisponibilidade da operação na base contribui para testar a regra de S03. O cenário de simulação exige relógio, comparação e isolamento da operação na Onda 8.
