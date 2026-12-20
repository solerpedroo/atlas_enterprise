# 069 · Proposta de posições e rearranjos

20/12/2026 · Onda 6 · ALG-07 e PRT-03 · motor isolado

Uma posição é definida por bloco, baia, fileira e nível. O modelo da ADR 067 representa colunas disjuntas e uma unidade inteira por nível. O apoio exige ocupação contínua desde o primeiro nível, sobre unidade do mesmo comprimento, em blocos que aceitam sua massa e altura. As dimensões representam a capacidade nominal da célula. Sem inferência sobre resistência estrutural, equipamentos reais ou estabilidade.

O motor recebe uma sequência fixa de armazenagens e retiradas. Primeiro percorre os blocos por identificador, baia e fileira e seleciona a primeira coluna viável. A segunda heurística prefere não bloquear saídas próximas. Ordena por quantidade de retiradas anteriores à da unidade candidata que ficariam abaixo dela, altura da pilha e endereço. Ao retirar uma base, transfere cada bloqueador do topo para uma coluna diferente, registrando explicitamente as posições antes e depois.

O validador usa um mapa por posição e outro por contêiner. Reconstrói o estado inicial e cada movimento. Rejeita suporte ausente, sobreposição, posição divergente, movimento de uma base bloqueada, ordem trocada ou incompleta e rearranjo alheio à retirada. As duas alternativas precisam atender a todas as tarefas. Compara o número de rearranjos e preserva a referência em empate. Nenhum prefixo de uma solução incompleta é aplicável. O resultado UNKNOWN conserva a demanda pendente se a busca terminar sem plano. Essa heurística não prova inviabilidade nem otimalidade.

Até 64 blocos, 8.192 colunas, 10.000 contêineres, 500 tarefas e dez segundos de busca. A entrada JSON deve ter até 1 MiB. A ordem é determinística. A verificação final independe da busca. Não há conexão operacional ao Core nesta revisão. A aplicação de movimentos dependerá da admissão pelo portão, da revalidação de cada posição e da versão da custódia.
