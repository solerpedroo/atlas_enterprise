# 063 · Reparo no encontro e retorno do veículo original

20/12/2026 · Onda 5 · TMS-07 · depende da [conferência da equipe substituta](062-rescue-release.md)

## Contexto

O veículo avariado e seu motorista permanecem indisponíveis no ponto de encontro mesmo após a entrega pelo substituto. A ordem de serviço evidencia o reparo. A volta à base exige movimento e verificação próprios. A viagem que falhou e as entregas confirmadas devem permanecer consultáveis.

## Decisão

Neste fluxo o reparo ocorre no ponto de encontro depois da liberação da equipe substituta. A mesma ordem de serviço sintética passa por proposta e revisão por pessoas diferentes da unidade. A aprovação permite ao motorista original iniciar o retorno vazio. A ocorrência permanece visível em aberto até a conferência na base. A modalidade de reparo antes da partida, na V40, segue com seu critério de liberação original.

O Core calcula a volta no sentido encontro → base com o grafo congelado e exclui as vias fechadas. O banco verifica os arcos, distâncias e tempos, a habilitação do motorista original, o turno, a pausa, as indisponibilidades e os conflitos de agenda. O motorista confirma a partida e depois a chegada, respeitando a duração mínima. Transporte ou administração conferem o retorno da dupla. O banco trava a viagem e os dois recursos, preserva a sequência e a autoria e usa o relógio operacional. Cada ato gera um evento e um registro de auditoria. A frota só volta a consultar a agenda normal após a conferência. A projeção histórica de socorro conserva a missão mesmo depois do fechamento da pane.

## Limites

O laboratório usa declaração de presença e ordem de serviço sintética. Não há telemetria GPS, integração com oficinas, guincho ou liberação por decurso do prazo. Sem caminho viável, turno suficiente ou confirmação de retorno, os recursos continuam bloqueados. Uma interdição nova durante o deslocamento requer tratamento específico. A necessidade de socorro com entrega frustrada ou janela vencida continua pendente.
