# 058 · Deslocamento até a pane

19/12/2026 · TMS-07 parcial · V45 · complementa a [reserva](057-rescue-assignment.md)

## Decisão

O motorista da viagem interrompida confirma um vértice do último trecho percorrido. A visão rescue_checkpoint restringe a escolha aos vértices alcançáveis entre a partida e o bloqueio, pelo tempo acumulado da geometria aprovada. Na falha em parada só vale o destino. A confirmação é declaratória, sem GPS. Não interpolamos a posição de uma carga retida.

O Core verifica a integridade da entrada persistida e usa Dijkstra no grafo dirigido daquela execução, sem as arestas fechadas. Minimiza segundos e desempata por metros. A busca aceita até 256 vértices, 4.096 arestas e um dia de percurso. Um caminho inviável ou sem tempo para a chegada impede a confirmação. O banco confere o sentido, a continuidade, os totais e os limites do percurso.

Só o motorista substituto pode registrar partida e chegada. A partida revalida base, turno, pausa, afastamento, manutenção, conflitos de uso e ocorrências impeditivas. O banco usa seu próprio relógio, trava a viagem e os recursos e rejeita chegada anterior à partida acrescida do percurso. Uma chegada tardia pode ser registrada. O vencimento da janela não libera uma equipe em deslocamento.

## Consequências

Cada ato tem identidade própria em rescue_step, auditoria e evento RescueMoved. A viagem original permanece FAILED. A chegada mantém a custódia original até a [conferência pelos dois motoristas](059-rescue-handover.md). Uma interdição aberta na viagem impede a partida. Um desvio por interdição posterior e a extensão de uma missão vencida ainda requerem tratamento específico.
