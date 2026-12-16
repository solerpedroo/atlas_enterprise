# 036 · Recursos e disponibilidade de transporte

O Core mantém o cadastro de cada veículo ou motorista na base (fábrica ou CD) e uma agenda por recurso. A classe do motorista representa a habilitação fictícia para uma classe de veículo. A localização é a base cadastrada, não telemetria. Dimensões internas em mm, massa útil em g, volume calculado em mm³ e custos em centavos BRL (fixo, por km e por hora). Os veículos podem ser próprios ou de terceiros. A agenda representa regras de laboratório, sem certificação de jornada.

ADMIN e TRANSPORT registram recursos, programam intervalos e cancelam entradas futuras com motivo. PLANNER e AUDITOR têm leitura. As operações exigem associação e acesso à unidade; a escrita requer base ativa. Chave de idempotência, bloqueio do recurso e versão protegem a agenda. A transação registra auditoria e outbox. O banco rejeita intervalos do mesmo tipo sobrepostos. Ausência pode interceptar turno e tem prioridade sobre pausa.

Em Transporte, selecione a base. O padrão consulta o instante atual do banco a cada 15 s. Em “Consultar intervalo”, informe início e término no fuso do navegador. A consulta se mantém ao alternar entre veículos e motoristas. O histórico mostra o fuso da unidade. “Ver agora” retorna à leitura instantânea.

`GET /api/v1/transport/fleet` recebe `siteId`, `kind` e `page` (50 recursos), com `startsAt` e `endsAt` opcionais em conjunto. O período é `[início, fim)`, de duração positiva até 24 h, com precisão até microssegundos. A disponibilidade contínua exige um só turno cobrindo todo o período, sem pausa ou ausência que o intercepte. Para veículo, qualquer interseção com manutenção bloqueia a janela. Uma base inativa prevalece. Intervalos cancelados não contam. Não basta testar os dois extremos: ambos podem estar livres e ainda existir um bloqueio no meio.

A consulta não reserva recursos, não combina classes nem aprova viagens. A futura aprovação deve revalidar a agenda e impedir dupla alocação de motorista e veículo na transação do Core. Não há baixa do estoque nesta etapa.
