# 038 · Exclusividade da carga antes da viagem

No Core, um rascunho agrega até 32 visitas READY da mesma base e serviço, com até 200 volumes lacrados e conferidos. A consulta apresenta destino, promessa, prioridade e janela. A escolha é do operador. A conferência usa a dimensão externa em cada orientação permitida, o volume, a massa bruta e a temperatura. O veículo precisa estar sem manutenção desde o início da primeira janela até o fim da última. A restrição original a janelas sobrepostas foi substituída pela [ADR 051](051-dispatch-window.md).

Uma consulta prévia não garante exclusividade. O comando idempotente refaz a leitura depois de bloquear o veículo e as visitas em ordem de UUID sob READ COMMITTED. O índice parcial da V30 impede que o mesmo volume tenha dois vínculos ativos. Cancelar libera os vínculos. Quando uma visita deixa READY, o banco invalida a carga, libera todos os vínculos e registra o evento na mesma transação. Mantemos a composição histórica para auditoria.

Reservar volumes não altera o ledger nem garante disponibilidade para a viagem. A aprovação futura deve confirmar arranjo físico, ordem de descarga, versões, vigência e agenda dos recursos. A baixa depende do despacho conforme ADR 034. [Testes de concorrência e reabertura](../evidence/wave-05/transport-a0bc06c.txt).
