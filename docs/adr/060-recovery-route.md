# 060 · Plano de entrega após transferência

19/12/2026 · TMS-07 parcial · V47 · depende da [custódia aceita](059-rescue-handover.md)

## Contexto

Uma viagem encerrada por pane conserva a baixa, os eventos, a geometria e os comprovantes. As unidades que a equipe de socorro recebeu estão fora do estoque. Criar uma segunda coleta na base duplicaria o despacho e ignoraria a posição do veículo.

## Decisão

O plano tem origem no ponto declarado de encontro e identifica a revisão aprovada do socorro. A visão recovery_stop agrupa somente os volumes retidos, conferidos e ainda sem comprovante por visita FAILED ou SKIPPED. Mantemos a sequência de descarga do arranjo aceito. O Core rejeita qualquer omissão, repetição ou mudança de destino. São até 64 visitas. Não há liberdade para trocar a ordem sem validar o arranjo novamente.

O operador escolhe uma partida futura. O Core verifica o hash da entrada original e as coordenadas da base e dos destinos. Calcula os trechos dirigidos na rede sintética conforme a [ADR 058](058-rescue-travel.md). O serviço usa a duração congelada e a interseção da janela original com o expediente vigente. Preservamos a política original de retorno à base. Uma via interrompida na viagem ainda impede a aprovação.

O custo previsto usa as tarifas do substituto. Conta a ida até o encontro, a permanência no ponto desde a chegada, o serviço, os deslocamentos restantes e eventual retorno vazio. A duração vai da partida registrada na base ao fim previsto e arredonda para cima em segundos. Somamos o custo fixo uma vez, a parcela por distância em metros dividida por mil e a parcela por tempo em segundos dividida por 3.600. Cada parcela variável arredonda para cima em centavos. Não há lançamento de despesa. Distância total limitada a 2.000 km e duração limitada à reserva de até 24 horas.

## Revisão e integridade

O transporte propõe. Outra pessoa habilitada aprova ou recusa a mesma proposta. A aprovação recalcula o plano com a base e os destinos travados para leitura e exige igualdade com o documento anterior. O banco serializa a decisão pela viagem, confere custódia, intervalo, turno e impedimentos, verifica a sequência e os totais e permite uma única aprovação. A recusa também funciona após expiração da proposta e permite uma nova revisão. Cada evento RecoveryReviewed identifica a decisão e a revisão, sem expor o plano ou a justificativa.

O portal do substituto consulta apenas o plano aprovado. O motorista original não ganha acesso à nova programação. A aprovação mantém a pane, a viagem FAILED e a custódia. A execução das novas etapas, a recuperação da equipe original e a baixa dos impedimentos exigem comandos próprios.
