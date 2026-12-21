# 071 · Disponibilidade do veículo na janela do portão

20/12/2026 · Onda 6 · PRT-02 · V57

Uma reserva de entrada pode ocupar o mesmo veículo que a manutenção, uma entrega ou um socorro. A proteção exclusiva entre reservas da V56 não cobria esses outros calendários.

A V57 preserva a projeção das viagens e do socorro em trip_assignment. A visão fleet_assignment une essa projeção às janelas SCHEDULED. As linhas portuárias têm appointment_id e deixam trip_id nulo. Assim o veículo está ocupado sem inventar uma viagem. A liberação deixa a reserva no histórico e remove sua ocupação.

A inserção da janela toma o bloqueio do veículo usado pelos escritores da frota e testa manutenção e atribuições existentes. Os caminhos de criação de calendário e aprovação de viagem já consultam fleet_assignment sob o mesmo bloqueio. Em prorrogações, as comparações de identificador de viagem não selecionam linhas com trip_id nulo. Dois gatilhos adicionais conferem a projeção após reprogramação de viagem e após extensão de socorro. A migração recusa conflitos preexistentes. Intervalos que apenas se tocam permanecem compatíveis.

A reserva ocupa o veículo somente durante a janela. O futuro vínculo à viagem terrestre terá de substituir essa ocupação por uma única atribuição da mesma carga sob bloqueio e conservar a exclusividade da faixa. Não excluir genericamente as reservas de portão do teste de disponibilidade. A reserva não cobre tempo de deslocamento, turno do motorista ou movimentação de estoque.
