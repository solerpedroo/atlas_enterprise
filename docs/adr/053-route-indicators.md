# 053 · Separação de indicadores operacionais e simulados

19/12/2026 · TMS-08 · V40

## Decisão

A aba Operação usa o relatório de eventos do Core conforme a [ADR 048](048-transport-indicators.md). Simulações lê uma execução de ALG-04 por vez, pelo mesmo histórico paginado de Rotas. As chaves da consulta incluem organização, base e, para o detalhe, execução e estado. A interface confirma a identidade, o hash informado, o grafo e as tarifas com o mesmo leitor do mapa. O Core continua responsável pela autorização e pela validação das alternativas. A consulta não solicita novo cálculo, aprovação ou despacho.

## Medidas

Cada coluna representa uma alternativa da mesma entrada. A proposta do solver só aparece se existir. As tarifas em centavos excluem penalidades de atraso e omissão. O denominador do custo por entrega é o número de visitas de entrega planejadas. Uma remessa sem rota aparece separadamente. O atraso compara o fim do serviço na entrega com o fim da janela de destino. O percurso vazio inclui trechos sem carga e a volta ao depósito quando prevista.

Ocupação projetada em massa e volume usa picos independentes por viagem divididos pelas respectivas capacidades somadas. Veículos ociosos ficam fora do cálculo. Na operação a ocupação usa a carga registrada na partida. Divisão sem denominador resulta em N/A. A projeção rejeita remessa perdida, entrega duplicada, omissão de remessa já atribuída e ocupação excessiva. O teste de atendimento integral no prazo, as falhas de execução e a disponibilidade corrente dependem de fatos operacionais. Não se atribui sucesso a uma visita planejada.

## Consequências

O recorte operacional por período fica preservado ao voltar da simulação. Os custos previstos não compõem o total de despesas. O seletor usa o horário local da base e permite consultar propostas históricas. O escopo é a comparação das rotas persistidas da Onda 5. Os cenários integrados de produção e transporte permanecem na Onda 7.
