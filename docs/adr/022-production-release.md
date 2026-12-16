# 022 · Aprovação e liberação de ordens

Uma proposta calculada e viável requer aprovação de administrador ou supervisor com acesso à fábrica, distinto de quem solicitou o cálculo. A liberação é outro comando com alçada operacional, motivo e chave de idempotência próprios. É permitido que o supervisor que aprovou também libere. O serviço considera todas as ordens da versão, pois a preparação de uma máquina pode depender da família da ordem anterior.

Ambas as etapas conferem revisão, hash, ordens e receitas congeladas, atividade dos produtos, instante de início futuro e a igualdade do calendário reconstruído sob bloqueio da fábrica. Na liberação, uma transação grava as janelas, altera as ordens para RELEASED, reserva componentes e publica os eventos no outbox. A próxima programação usa as janelas já comprometidas como indisponíveis. Uma segunda tentativa com chave diferente encontra o estado alterado e recebe conflito. O reenvio com a mesma chave e corpo recupera a resposta anterior.

A necessidade de cada componente direto é a quantidade da composição multiplicada pelo número de inícios, arredondado para cima a partir do rendimento. Subconjuntos precisam existir fisicamente antes da liberação do pai. A reserva usa o ledger em ordem FEFO, com vencimento suficiente até a primeira operação. Demais critérios de desempate são criação, lote e posição. Os movimentos de reserva ficam associados à ordem, fora da expiração das reservas manuais. Falta, quarentena ou saldo concorrente insuficiente revertem o conjunto. O registro de início é responsável pela baixa real. A liberação não gera produto acabado.

O fluxo é específico da fábrica. A aprovação integrada entre produção, fornecedor, armazém e transporte permanece na Onda 7.
