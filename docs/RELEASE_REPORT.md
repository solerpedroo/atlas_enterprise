# Atlas Enterprise · relatório técnico parcial

20/12/2026 · laboratório local · **PARTIAL** · Onda 5

O recorte atual acompanha uma falha antes do despacho. O G5 exige o fechamento de TMS-07 e uma execução conjunta dos critérios. Permanecem pendentes a Onda 6 de portos e transporte multimodal, planejamento integrado, simulação, finanças, experiência transversal e os controles finais de segurança e confiabilidade. A [matriz](TRACEABILITY.md) também registra os MUST ainda abertos das ondas anteriores.

## Medição pelo contrato

| Grupo | Aceitos | Demais estados |
| --- | ---: | --- |
| Gates | 5/11 | G5 em curso e G6 a G10 sem execução formal |
| Requisitos da Onda 5 | 11/12 | TMS-07 em curso |
| MUST do produto | 24/93 | 31 em curso e 38 sem início |
| Fluxos de aceitação E2E | 3/19 | 5 em curso, 11 sem execução formal, nenhum classificado como FAIL ou BLOCKED |
| Metas PERF | 4/8 | PERF-01, 05, 06 e 07 sem execução formal |
| Cenários de simulação | 0/10 | S00 a S09 sem execução formal |

G0 a G4 têm aprovações históricas no escopo dos gates. O número de requisitos aprovados não mede esforço restante. Os testes Playwright individuais são distintos dos dezenove fluxos formais.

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

## Segurança e integridade

A [decisão de bloqueio](adr/064-depot-fault.md) separa confirmação na base, cancelamento, nova atribuição e reparo. As recusas exercitadas incluem tenant alheio, papel de motorista, versão obsoleta, tentativa de despacho, autoaprovação e troca da evidência de reparo. O [backup pré-migração](evidence/wave-05/restore-v50-05e27a3.txt) foi restaurado em uma instância isolada. Permanecem pendentes a restauração conjunta com identidade e arquivos, a validação de recuperação completa e a revisão independente de segurança.

## Reprodução e limites

Para executar cada variante sem misturar históricos, siga a [conferência de G5](evidence/wave-05/g5.md) e o [roteiro do laboratório](DEMO_SCRIPT.md). Para retomar a implementação, consulte o [estado atual](STATUS.md) e os [limites conhecidos](KNOWN_LIMITATIONS.md). A indisponibilidade da operação na base contribui para testar a regra de S03. O cenário de simulação exige relógio, comparação e isolamento da operação na Onda 8.
