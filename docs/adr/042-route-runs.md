# 042 · Propostas de rota por base

A V32 congela a rede micro, as visitas READY ainda sem carga, os recursos, o turno e os bloqueios no pedido. A base e os destinos ativos precisam coincidir com nós georreferenciados. Cada execução atende um serviço, com uma base e até 64 visitas. Cada uma das 32 duplas possíveis usa códigos de veículo e motorista exclusivos, mesma classe, turno vigente na revisão selecionada e retorno configurável. As dimensões e temperatura de cada volume condicionam a elegibilidade. A capacidade acumulada em massa e volume não garante arranjo físico.

O Core arredonda o início de disponibilidade para cima e o fim para baixo, em segundos relativos à origem UTC. Faz o inverso para interrupções e reúne intervalos contíguos. Considera manutenção, ausência, pausa, janela da doca, dia útil e expediente no fuso do destino e data prometida. Horários locais ambíguos ou inexistentes são rejeitados. Horizonte de 31 dias, limite de 24 horas e 2.000 km por viagem. São parâmetros do laboratório.

Cada pedido passa pelo diário, com até quatro pendências por organização. O hash cobre o texto de entrada do outbox. A resposta do motor passa pela verificação da [ADR 041](041-route-geometry.md) no Core antes de aparecer no histórico. As duas alternativas permanecem disponíveis, inclusive omissões. Propor não reserva a frota, não aprova a viagem e não altera saldos.

O mapa usa os vértices da proposta em WGS84 no MapLibre com worker local, sem tiles externos. A tabela preserva a sequência na ausência do WebGL. A camada planejada não representa posições executadas. O ensaio lê a fonte GeoJSON da camada e compara com o grafo e o caminho persistidos. [Execuções](../evidence/wave-05/routes-85cecbf.json) e [mapa](../evidence/wave-05/map-dee4995.png).
