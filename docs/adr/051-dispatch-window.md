# 051 · Janela de despacho para várias docas

Substitui a regra de sobreposição da [ADR 038](038-transport-loads.md). A [saída doméstica](044-domestic-dispatch.md) transfere a custódia de todos os volumes no mesmo instante. A V34 exige que cada doca esteja aberta nesse instante. Exigir intervalos disjuntos na formação de carga tornava impossível despachar duas visitas.

O Core aceita a interseção dos intervalos das docas quando o maior início é estritamente anterior ao menor fim. No planejamento e na revalidação da viagem, restringe de novo o intervalo entre a partida planejada e o término da última coleta. O início é inclusivo e o fim exclusivo. A coincidência de uma fronteira não basta. O calendário de manutenção conserva o bloqueio conservador da primeira abertura ao último encerramento. A exclusividade de uma mesma doca no banco permanece inalterada.

A consulta calcula o intervalo com as janelas vinculadas à composição histórica da carga. Uma viagem antiga sem interseção permanece consultável e a tela indica a impossibilidade de saída. A apresentação do horário não autoriza o despacho. A transação confere a hora do banco, custódia, recursos, lacres e reservas. Sem alteração de esquema, sem reescrita das viagens e sem antecipar a baixa. [Testes dos limites](../evidence/wave-05/window-12deec3.txt) e [leitura de viagem histórica](../evidence/wave-05/kit-window-12deec3.txt).
