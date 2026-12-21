# 070 · Reserva de portão para a carga de exportação

20/12/2026 · Onda 6 · PRT-02 · V56

## Decisão

O responsável pelo transporte escolhe uma carga de exportação conferida, um cálculo completo e vigente, contêiner, terminal de entrada, trecho marítimo, portão, faixa e janela. O Core exige papel de transporte ou administração e concessões na base e nos dois terminais. Uma reserva identifica a carga e a proposta pela chave composta do tenant. O operador portuário consulta apenas a agenda de seu terminal, incluindo o veículo, o contêiner e a massa. Essa leitura dispensa acesso ao pedido, ao motorista, ao custo e ao restante da frota.

## Limites físicos

O Core valida novamente as poses da proposta de carga. O contêiner seco usa largura externa de 2.438 mm, comprimento de 6.058 ou 12.192 mm e altura cadastral. O veículo precisa acomodar esse invólucro e a massa bruta, que deve equivaler à tara mais a massa dos volumes, em gramas. A câmara simplificada admite 2.350 mm de largura, abertura central de 2.330 mm, profundidade de 5.890 ou 12.000 mm e altura externa menos 320 mm. O Core centraliza o conjunto e o encosta no fundo por uma translação única em X e Z. Assim preserva as relações de suporte, as orientações e o acesso pela porta. Uma recusa pode exigir outro arranjo. A busca original usou o veículo. O modelo não certifica equipamento, amarração ou estabilidade.

## Acesso terrestre

O início mais cedo é o maior entre o horário do banco e as aberturas de todas as docas. A busca de Dijkstra percorre os trechos ROAD ativos da organização, dirigidos e com duração positiva, da base ao portão por centros de distribuição ativos. A massa bruta precisa respeitar a capacidade de cada trecho e das unidades nas duas pontas. Até 4.096 arcos candidatos são admitidos. O Core rejeita uma rede maior sem truncar o cálculo. A chegada mínima deve preceder o fim exclusivo da janela. O diário preserva as versões e durações escolhidas, capacidades efetivas e horários calculados. É um limite inferior sem serviço, descansos ou fila. O despacho exigirá revalidar o plano e o calendário de veículo e condutor.

## Concorrência e custódia

A transação bloqueia a carga, confere as versões e protege a leitura da rede. A V56 serializa a disputa de reservas por organização. Os índices parciais garantem uma reserva ativa por carga e por contêiner. O banco impede sobreposição de intervalos do veículo ou da mesma faixa no portão. Intervalos adjacentes podem compartilhar a fronteira. O diário mantém a chave idempotente, o hash de entrada e a translação. Cancelar ou invalidar o rascunho libera a reserva na mesma transação e emite o segundo evento. O estado RELEASED da reserva é distinto da liberação física de um contêiner no destino.

A agenda separa reservas pendentes das vencidas e liberadas. O relógio não registra check-in, chegada ou entrega. Uma janela vencida exige revisão e continua vinculada até o cancelamento ou invalidação da carga. As indicações de revisão conferem a carga e a versão do trecho marítimo. A aproximação terrestre é a estimativa no instante da reserva. Apenas o futuro despacho poderá transferir a custódia do estoque para a viagem.
