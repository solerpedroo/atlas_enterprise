# 072 · Simulação de atraso no cais

20/12/2026 · Onda 6 · PRT-04 e PRT-06

## Pergunta operacional

Quanto muda o fim dos serviços seguintes se a escala escolhida começar mais tarde, preservando as durações e a ordem de uso do berço, do guindaste e do navio? O operador precisa ver onde termina a folga e qual escala sai da janela. Uma simulação não concede autorização para movimentar cargas.

## Cálculo

A consulta exige acesso ao terminal, uma escala aprovada e atraso inteiro de zero a 604.800 segundos. Usa leitura repetível e limite de oito segundos. A escala de origem e as posteriores são ordenadas pelo início aprovado e identificador. Acima de 4.096 reservas a consulta recusa o cálculo. Uma reserva anterior à origem não pode interferir, pois a agenda aprovada já impede sobreposição e o cenário só desloca inícios para a frente.

Para cada escala, o início projetado é o máximo entre o horário aprovado acrescido do atraso direto e os três instantes de disponibilidade dos recursos. Só a escala escolhida recebe o atraso direto. A duração aprovada é somada uma vez. O fim resultante libera os três recursos. Cada folga absorve a parcela correspondente do atraso. A projeção percorre a lista uma vez após a ordenação e devolve somente a origem e as escalas afetadas.

Uma escala que termina exatamente no limite continua elegível. Ultrapassar o fim permitido significa perda da janela. Os efeitos seguintes são condicionais à manutenção da sequência, mesmo em caso de perda. O operador precisará replanejar. As alocações, o histórico de aprovações, os movimentos e os saldos permanecem intactos.

## Previsão de chegada

A duração cadastrada do trecho marítimo é acrescentada ao fim do serviço se todos os contêineres tiverem reserva vigente, carga pronta, a mesma rota ativa na versão reservada, terminais ativos e massa agregada dentro do limite da rota. O último fim de janela de entrada deve anteceder ou coincidir com o início do serviço. Quando a escala é perdida, a chegada simulada fica em branco. As mesmas regras de entrada valem para a previsão original.

Essa estimativa usa a agenda e as reservas disponíveis no momento da consulta. Pressupõe disponibilidade física ao fim da janela do portão e partida imediata após o serviço. Não comprova check-in, armazenamento, embarque ou trânsito. Não representa navegação, manifesto aduaneiro ou reserva de transporte marítimo. A confirmação posterior dependerá da custódia registrada.
