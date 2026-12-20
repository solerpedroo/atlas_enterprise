# 064 · Indisponibilidade antes do despacho

20/12/2026 · Onda 5 · TMS-07 · base operacional para o cenário S03

## Contexto

O calendário recusa manutenção conflitante com uma viagem aprovada. A pane inesperada precisa impedir a saída e identificar todas as viagens afetadas. A carga antes do despacho é uma reivindicação sobre volumes lacrados na doca. O roteirizador aceita apenas visitas disponíveis. Manter a reivindicação antiga impediria calcular a substituição.

## Decisão

O transporte declara a pane na viagem planejada ou aprovada, com versão e motivo. A operação exige a confirmação de que o veículo está na base. O banco trava o veículo e confere a viagem, a unidade e o papel. Recusa deslocamentos em curso, custódia ou compromisso de socorro. A inserção da ocorrência registra todas as viagens ativas anteriores ao despacho do mesmo veículo e cancela suas cargas em ordem determinística. Se um despacho ou cancelamento concorrente já bloqueou uma linha, a operação falha por inteiro e deve ser repetida após consulta. Os gatilhos de carga e viagem liberam as reivindicações e preservam versões, vínculos, paradas e eventos. Não existe mudança física de estoque, de lacres ou das reservas do pedido.

A pane retira o veículo de circulação até a aprovação de uma ordem de serviço por outra pessoa. O reparo é independente da reatribuição. O painel mostra a situação de cada viagem, inclusive quando o veículo foi reparado e ainda falta uma substituição.

O operador calcula outra rota com a visita original, cria a carga no substituto e refaz o arranjo físico. A proposta é uma nova viagem PLANNED. Quando há interseção de volumes com uma viagem afetada, exige-se o manifesto integral, as mesmas visitas e versões, um veículo diferente e uma nova execução de rota. A proposta registra o autor. O Core revalida o plano antes da aprovação. A aprovação precisa de uma segunda pessoa. Cancelar a proposta sem despacho mantém a pendência. O índice único dos volumes ativos impede duas cargas simultâneas. Havendo nova pane, a relação mais recente referencia a viagem imediatamente anterior.

## Limites

O fluxo cobre os volumes originais ainda lacrados. Se o armazém reabrir volumes, a conferência manual da divergência continua necessária e a pendência antiga permanece visível. O laboratório não considera um veículo em trânsito como se estivesse na base. S03 como cenário de simulação comparável permanece na Onda 8. Atraso e interdição de via exigem tratamento próprio.

## Outra pane antes da saída

Se uma viagem substituta também sofrer uma pane na base, o cancelamento transfere a pendência de reatribuição para a nova ocorrência. A fila encontra essa sucessora pela chave única da viagem afetada em depot_impact. A linha anterior continua mostrando a viagem cancelada e indica o novo identificador. Depois da aprovação do reparo anterior, fica no histórico. Caso o primeiro veículo ainda esteja bloqueado, a linha permanece aberta para sua ordem de serviço. A nova pane tem revisão de reparo própria. Cancelamento comum sem nova pane continua exigindo uma proposta para a ocorrência original. Assim cada manifesto exige uma única nova proposta por vez.
