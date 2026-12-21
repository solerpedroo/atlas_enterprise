# 074 · Aprovação de viagem até o terminal

21/12/2026 · Onda 6 · PRT-02 e PRT-06 · V59

## Vínculo e conferência

O operador escolhe uma alternativa da rota. A proposta referencia a carga, o arranjo e a reserva de origem. Antes de registrar e antes de aprovar, o Core reproduz o resultado de roteamento e o arranjo de carga. Confere terminal, janela, coordenadas, veículo, massa e volume. Exige o mesmo conjunto de visitas prontas e versionadas e pedidos de exportação confirmados. Uma rota comum não autoriza viagem de exportação.

A conferência compara os arcos consecutivos do caminho dirigido com cada trecho rodoviário da reserva. Cada trecho precisa continuar ativo na versão gravada, com capacidade suficiente, nós na ordem esperada e soma exata das durações. Reservas antigas sem evidência do acesso terrestre exigem nova reserva. O acesso ao histórico da viagem e às decisões verifica a base e as concessões nos dois terminais.

O registro mantém uma coleta e uma entrega lógica por visita de doca. Os vínculos de uma mesma operação física compartilham o intervalo de serviço. O roteamento calcula distância, custo, massa e duração uma única vez. A parada de destino corresponde ao portão.

## Exclusividade

Durante o planejamento a janela continua ocupando o caminhão. Na aprovação, o gatilho bloqueia veículo e motorista por ordem de identificador e verifica conflitos. A única exceção é a janela exata da própria reserva ainda sem viagem. A visão gate_duty associa uma viagem ativa à janela. Na fleet_assignment, o caminhão fica ocupado do menor início até o maior fim entre reserva e viagem. O motorista permanece alocado apenas na viagem. O fim da janela continua protegido mesmo com serviço curto.

Cancelar a viagem restaura a ocupação da janela. Cancelar a carga também libera a reserva. Os vínculos históricos permanecem. Não há transição de estoque na aprovação. A confirmação de despacho de exportação depende de implementação e ensaio próprios.
