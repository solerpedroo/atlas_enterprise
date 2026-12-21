# 075 · Expedição e custódia terrestre de exportação

21/12/2026 · Onda 6 · PRT-02 e PRT-06 · V60

## Decisão

A aprovação ocupa a frota. Para confirmar a expedição, o operador precisa estar na janela comum de coleta e confirmar a baixa. A viagem deve continuar aprovada na versão enviada. O Core escolhe o modo pelo vínculo da rota à reserva. Na exportação o banco também exige veículo na reserva, janela ainda válida e conta de motorista ativa para o condutor.

A transação reaproveita a baixa SHIP por tarefa, as chaves únicas do ledger e a confirmação de volumes, docas e carga. O pedido passa de CONFIRMED a FULFILLING. O recebimento da carga pelo motorista é outro evento. A partida exige custódia e fim das coletas. Se o motorista não tem conta vinculada, o despacho falha e a viagem precisa ser revista antes de tentar de novo.

A visão inland_container deriva INLAND do despacho e da carga expedida vinculada à reserva. A agenda do porto exibe a posição física separada da situação da janela. A previsão mantém o trecho marítimo elegível após a saída. O motorista vê a massa bruta com tara do contêiner e o número de volumes internos.

## Limites

A viagem de aproximação termina no terminal. As ações de entrega ao cliente, o reagendamento de paradas domésticas e o encerramento doméstico por falha são incompatíveis com essa custódia. O motorista pode registrar ocorrências. A resolução multimodal, a transferência física e o check-in exigem comandos portuários específicos. O relógio por si só não cria eventos.

Em laboratório isolado, a variante ATLAS_EXPORT_DISPATCH_GATE usa o mesmo grafo de 15.000 s da exportação. Ajusta previamente a janela agendada à abertura da doca e aos 120 s de coleta. O teste espera o relógio real antes de cada confirmação. A conta motorista2.demo pertence ao condutor DRV-02 da frota sintética. Nenhuma atualização direta de timestamp ou de saldo participa do ensaio.
