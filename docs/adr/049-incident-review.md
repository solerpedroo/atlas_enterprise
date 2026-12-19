# 049 · Bloqueio mecânico e revisão de reparo

O registro original do motorista permanece imutável. A V40 substitui a restrição de uma única pane durante a vida do veículo pelo controle de uma única pane aberta sob os bloqueios de viagem e veículo. A visão open_incident exclui custódia e ocorrências com aprovação de reparo. Frota, criação de carga, arranjo, roteamento, despacho, execução, disponibilidade e estimativa de posição usam a mesma distinção. A lista por base pagina ocorrências em aberto e resolvidas em grupos de 50. O detalhe do motorista prioriza custódia e pane vigente.

## Reparo na origem

O fluxo se aplica somente ao veículo despachado ainda na base, com todas as paradas pendentes. A autoridade operacional é o Core. A equipe informa o código sintético da ordem de serviço e justifica a liberação depois de conferir o reparo. Outra pessoa com permissão de transporte na base aprova ou recusa, mantendo a referência da proposta. A recusa mantém o impedimento e permite uma nova proposta. A aprovação encerra a ocorrência e consome o código da ordem de serviço na organização. Uma pane posterior exige novo relato. O código é uma declaração dos operadores do laboratório, sem integração com oficina externa.

O banco serializa a decisão com o relato e as transições da viagem. Revalida o estado, a base ativa, a sequência de revisões, a separação entre proponente e revisor e a ausência de manutenção vigente para aprovação. Cada decisão acrescenta uma linha, o diário e um evento IncidentReviewed no agregado do relato, depois do DriverReported inicial. A chave idempotente recupera a mesma revisão. O evento não distribui o texto da justificativa nem o código da ordem.

## Consequências

A liberação mecânica conserva viagem, custódia, paradas, horários, recursos, carga e estoque. O veículo permanece atribuído. A saída continua sujeita às validações do motorista, do relógio, da agenda e das paradas na [ADR 046](046-trip-execution.md). Nenhuma posição de veículo ou carga muda com uma decisão de reparo.

Atrasos, vias bloqueadas e panes após a partida permanecem na fila. A recuperação na origem não implementa a reatribuição a outro recurso, o desvio em trânsito ou o congelamento de paradas em uma nova versão de plano.
