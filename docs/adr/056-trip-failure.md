# 056 · Encerramento de viagem com volumes sob custódia

19/12/2026 · TMS-05 · V43

## Decisão

Falha de tentativa permite nova tentativa. O encerramento da viagem é uma decisão distinta, exclusiva de transporte ou administração com acesso à base. Exige partida, custódia, coleta concluída e pane aberta ou tentativa sem sucesso. Uma parada em chegada ou atendimento requer primeiro o desfecho do motorista. Apenas entregas ainda pendentes podem receber SKIPPED. O operador deve identificar todas elas e todos os volumes sem comprovante, mesmo se nenhuma parada precisar ser pulada.

O comando trava a viagem e confere a versão. Sob bloqueio dos recursos, o banco compara as listas ordenadas com o conjunto persistido. Omissões, duplicações, paradas executadas e volumes já entregues impedem a gravação. O registro trip_failure conserva a decisão e as identidades. A mesma transação atualiza as paradas e a viagem, grava a auditoria e publica na outbox TripFailed com contagens, sem justificativa livre. O evento consome uma versão da viagem e não produz um ato do motorista.

## Consequências

A viagem termina em FAILED. Não se cria comprovante, estorno ou segunda baixa. A pane permanece aberta. O portal do motorista mostra a custódia e bloqueia novos atos. A projeção de telemetria limita o trecho ao primeiro bloqueio aplicável. A retenção independe do fim estimado. Veículo e motorista ficam indisponíveis enquanto a recuperação física estiver pendente.

A V43 não libera a custódia. Aprovar reparo na origem não se aplica a uma viagem encerrada em trânsito. A recuperação exige identificar recursos disponíveis, registrar o deslocamento e conferir os volumes antes de trocar a responsabilidade.
