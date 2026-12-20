# 068 · Agenda de berços e guindastes

20/12/2026 · V55 · Onda 6 · ALG-07 e PRT-04

## Decisão

Uma solicitação identifica o terminal, as escalas futuras, a lista ordenada de contêineres por escala e o tempo de um içamento. O Core recupera do banco comprimento do navio e berços, capacidade em TEU, massa bruta, alcance dos recursos e reservas confirmadas. Nesta versão, os guindastes são móveis dentro do terminal e alcançam todos os seus berços. Uma escala usa um único berço, navio e guindaste simultaneamente durante o serviço inteiro. Cada unidade de 40 pés consome dois TEU. O movimento de uma unidade ocupa uma vez o intervalo de içamento. A operação de carregamento e sua precedência física continuam pendentes.

As janelas são rígidas e os intervalos incluem o início e excluem o fim. O horizonte é de até 31 dias. A origem temporal vem da primeira janela do conjunto. Inícios de serviço são arredondados para cima e fins permitidos para baixo na grade em segundos. Reservas que cruzam o horizonte são recortadas e arredondadas para fora. A consulta de disponibilidade é limitada a 4.096 reservas no período e 128 intervalos por recurso após união. O Core rejeita conjuntos acima dos limites em vez de omitir parte deles. Até 32 escalas, 100 contêineres por escala, 500 por cálculo, 32 berços e 64 guindastes. Limite de 6.000 combinações de escala, berço e guindaste.

## Cálculo e validação

O algoritmo de referência atende em ordem de chegada, prazo e identificador, escolhendo o primeiro par compatível livre. O CP-SAT escolhe um par por escala usando intervalos opcionais, exclusividade e indisponibilidades. A função objetivo é espera total em segundos multiplicada por horizonte mais um, somada ao último segundo de conclusão. Assim, reduzir um segundo de espera prevalece sobre toda melhoria possível no instante final. O maior valor na fronteira do motor, com 100 escalas, fica abaixo de 7,2 × 10¹⁴. O resultado preserva semente 42, trabalhador único, limite de 10 segundos, hash das entradas, movimentos, espera, prazo final e alternativa de referência.

O validador independente do motor reconstrói os tempos e restrições físicas. Compara o inteiro recalculado à expressão inteira da solução. A representação de ponto flutuante retornada pelo solver pode diferir do inteiro por arredondamento. Quando há prova de ótimo, o limite é o inteiro calculado. Para uma incumbente sem prova, o limite inferior é conservador, arredondado para baixo e limitado a zero. Sem incumbente conhecida após o prazo, o resultado permanece desconhecido. Uma agenda viável da referência prevalece sobre uma proposta pior. O Core refaz as contas ao receber a mensagem e ao aprovar.

## Transação e limites

A fila transporta uma cópia imutável dos dados por outbox e inbox. Cada terminal admite uma solicitação pendente. A expiração de seis minutos independe da disponibilidade do motor. O operador solicita o cálculo e outro usuário com papel administrativo e concessão na unidade aprova. A transação serializa a agenda do terminal e insere todas as reservas e sequências ou nenhuma. Restrições de unicidade e verificação no PostgreSQL impedem sobreposição e dupla reserva da escala ou do contêiner. Os cadastros são imutáveis. Aprovação não movimenta contêiner nem estoque. Esta versão ainda não cancela ou substitui uma reserva confirmada e não simula estabilidade naval. Atrasos e perda de escala exigem revisões que preservem o histórico.
