# 048 · Despesas e indicadores de transporte

## Recorte

O Core lê a base autorizada em uma transação com snapshot repetível. O intervalo começa à meia-noite da primeira data local e termina no instante da consulta. A API aceita de 1 a 90 dias corridos incluindo o atual. O painel oferece 7, 30 e 90 dias. O recorte de viagem é o instante de conclusão. Cada viagem contribui uma vez para os totais, mesmo com vários volumes, documentos, tentativas ou recebimentos parciais.

## Medidas

- A distância usa a geometria do plano congelado entre marcos efetivamente executados. É a distância de rede entre os marcos, sem GPS. O retorno à origem após a última entrega soma quilômetros vazios. Um trecho sem distância identificável interrompe a consulta. A telemetria simulada não entra nas contas.
- A ocupação na partida divide a massa bruta embarcada pela capacidade de carga somada das viagens. O volume usa a soma das dimensões cúbicas externas das embalagens sobre o espaço útil somado. Não se calcula a média simples dos percentuais.
- A entrega é a conclusão de uma parada de destino. O atraso de parada compara esse evento com o fim do serviço planejado. Falhas contam tentativas sem sucesso no intervalo, mesmo em viagens abertas e mesmo após nova tentativa bem-sucedida.
- O OTIF usa pedidos domésticos confirmados, não cancelados, cuja data prometida terminou dentro do período na zona da base. Só o evento de entrega completa até essa data conta no numerador. A fila vencida inclui também pendências anteriores ao período. As parciais vencidas são um subconjunto dessa fila.
- Disponibilidade é instantânea. Considera base ativa, manutenção, falha, escala vigente e viagens despachadas ou em andamento mesmo com janela expirada.
- Sem denominador, o painel mostra N/A. O total de despesas também fica sem valor enquanto não houver documento.

## Despesas

Transporte ou administração registra uma despesa após conclusão da viagem. O documento interno é único por organização e o valor é inteiro de 1 a 1.000.000.000 de centavos de BRL. A gravação acrescenta um lançamento, o diário de auditoria e o evento TripExpenseRecorded na mesma transação. A chave idempotente protege reenvios e o índice protege uma segunda submissão com chave diferente. O evento distribuído omite documento e texto livre. O histórico pagina de 50 em 50.

O custo por entrega divide a soma documentada pela quantidade de entregas das viagens com ao menos um lançamento. A cobertura é explícita. Um lançamento tardio atualiza o período da viagem. A estimativa do roteirizador continua restrita ao plano. Estorno, rateio financeiro, fechamento e custos de cenários ficam fora desta apuração operacional.
