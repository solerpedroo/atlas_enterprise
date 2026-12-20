# Demonstração local do KIT-A · parcial até a Onda 5

Este percurso mostra a rastreabilidade de uma carga doméstica até a segunda pane na base. A preparação usa o Core, o motor, PostgreSQL, Keycloak, RabbitMQ e o navegador. A demonstração integral do contrato ainda depende da torre integrada, do porto, da simulação e da avaliação das seis cenas.

## Preparação antes da apresentação

1. Siga os [pré-requisitos](../README.md) e reserve localhost na porta 38191. Execute `make demo` a partir de uma cópia limpa do repositório, sem COMPOSE_PROJECT_NAME. O comando prepara um novo clone em .local com um projeto Compose próprio. Permita tempo para a instalação, o cálculo e os reinícios. O limite do ensaio de preparação é 1.250 segundos. Cada nova preparação mantém o laboratório anterior.
2. Guarde o diretório e os dois comandos que o programa imprime. Eles param e reabrem a mesma pilha. A senha sintética fica no arquivo privado .env do clone. Não exiba o arquivo em tela. Depois da conferência no navegador, abra [o laboratório](http://localhost:38191) com admin.demo para percorrer os módulos ou transporte.demo para conferir a frota.
3. Identifique a visita em .local/warehouse-kit.json no clone. Anote os primeiros oito caracteres de original e replacement em .local/kit-fault.json. Use esses identificadores para evitar confundir operações dos outros testes. Faça a apresentação em consulta. A reabertura verifica que a segunda pane continua pendente.

## Percurso sugerido de seis minutos

| Minuto | Onde verificar | O que conferir |
| --- | --- | --- |
| 0–1 | Pedidos e fábrica | Use o pedido da visita. Dos 20 kits fabricados, 12 foram reservados para esta entrega. Confira a [produção](evidence/wave-03/production-118755e.txt) e as quantidades do ensaio atual. |
| 1–2 | Armazém | Confira a separação dos 12 kits, a visita à doca e os dois volumes de 6.500 g. A carga permaneceu na base. |
| 2–3 | Transporte → FAB-01 → Cargas | Consulte o histórico dos arranjos da VAN-KIT. Compare a porta de 299 mm, com omissão, à de 300 mm, com os dois volumes. Selecione um volume e confira os dados da tabela. |
| 3–4 | Transporte → Rotas | Confira a execução inicial, a pausa e os trechos de ida e volta. Alterne entre referência e solver. Consulte o identificador da viagem original e o da substituta. Ambas foram canceladas em momentos diferentes. |
| 4–5 | Transporte → Ocorrências → Resolvidas | Confira VEH-01, a aprovação do reparo OS-BASE-01 e o vínculo para a nova pane da VAN-KIT. A primeira aprovação aparece na [captura anterior à segunda pane](evidence/wave-05/depot-05e27a3.png). |
| 5–6 | Ocorrências → Em aberto | Localize a nova referência e os dois volumes. A VAN-KIT está bloqueada e aguarda proposta. Confira o histórico, o saldo e a [conferência do G5](evidence/wave-05/g5.md). |

As durações são sugestões de apresentação. O ensaio termina antes do despacho. Os comprovantes de entrega em [outro circuito](evidence/wave-05/kit-field-23af30c.txt) pertencem a outro banco. A reatribuição, o reparo e o retorno têm [instruções operacionais](runbooks/routes.md) separadas.
