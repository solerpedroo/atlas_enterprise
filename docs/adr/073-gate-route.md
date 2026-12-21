# 073 · Rota do contêiner até o portão

20/12/2026 · Onda 6 · PRT-02 e PRT-06 · V58

Uma reserva identifica um contêiner e pode reunir volumes de várias visitas de doca. Usar cada visita como uma entrega ao cliente multiplicaria a tara e o atendimento no porto. O Core preserva todas as visitas e versões em route_visit e envia uma única remessa ao ALG-04. O identificador da remessa é o da reserva. O campo opcional appointment_id em route_run distingue os dois casos e a chave estrangeira inclui organização e base.

A coleta usa a interseção dos horários das docas. O serviço no terminal deve caber na janela reservada. A maior prioridade das visitas vale para o contêiner inteiro. O Core lê a massa bruta, as dimensões externas e o caminhão da reserva. O formulário solicita condutor, turno, tempos de serviço, retorno e motivo. Só a ocupação da própria janela ainda sem viagem pode ser desconsiderada. Indisponibilidade, pausa, manutenção e as demais atribuições continuam no calendário.

O comando exige concessões na origem e nos dois terminais antes da repetição idempotente. A consulta de propostas também filtra os terminais. Vigência, elegibilidade, versão da frota e limites de tamanho são verificados no Core. No máximo uma solicitação pendente por reserva e quatro por organização. A rede sintética micro-1 precisa conter as coordenadas dos extremos. O motor recebe dois segundos de busca e semente 42. O Core reproduz as alternativas contra os arcos congelados.

Uma proposta parcial pode omitir o contêiner. Uma proposta viável ainda depende de aprovação da viagem e de confirmação da expedição física. Não há baixa, troca de custódia ou chegada automática nesta etapa. A [ADR 074](074-gate-trip.md) trata a aprovação.
