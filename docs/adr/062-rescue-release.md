# 062 · Conferência de retorno e liberação da equipe de socorro

20/12/2026 · V49 · TMS-07 em andamento · depende da [execução pelo substituto](061-recovery-execution.md)

## Contexto

Uma missão pode terminar no cliente ou prever o retorno vazio à base. A disponibilidade na base exige evidência da volta. A reserva inicial também pode estar vigente quando os recursos regressam. Liberar pela hora de término da reserva permitiria reutilizar uma equipe ainda em trânsito. Excluir a missão apagaria o vínculo com as entregas e permitiria outro socorro para a mesma carga.

## Decisão

O motorista confirma COMPLETE após o tempo do percurso aprovado. Transporte ou administração da unidade conferem a presença do motorista e do veículo vazio e enviam a referência exata dessa conclusão e uma justificativa. O Core trava a viagem e o banco trava os recursos em ordem de identificador. O gatilho exige a base ativa, o papel autorizado na unidade, o último vértice de retorno igual à base, todos os volumes transferidos com recibo e o último ato do plano aprovado. O relógio do banco determina o instante. A confirmação é declaratória em ambiente sintético.

Uma linha imutável em rescue_release identifica a conferência por missão e por conclusão. A operação usa Journal e publica RescueReleased sem o motivo no evento. O histórico original permanece em rescue_mission. A projeção rescue_duty contém apenas equipes que já saíram e continuam sem liberação. O mesmo critério alimenta a frota, a escolha de veículo de carga e rota, os indicadores e a proteção contra alocações simultâneas. O fim da ocupação em fleet_assignment é o menor entre o fim planejado e a conferência. Depois do fim planejado, rescue_duty mantém o bloqueio de campo até a conferência.

## Consequências

A equipe substituta volta a obedecer à agenda normal, inclusive pausas e manutenções. A viagem original permanece FAILED e sua pane continua aberta. O bloqueio de novo socorro da mesma ocorrência sobrevive à liberação. A volta de uma equipe sem trecho de retorno aprovado exige outra decisão operacional. Faltam também a recuperação da equipe original, o reparo do veículo, o tratamento de prazo vencido e de nova falha de entrega.
