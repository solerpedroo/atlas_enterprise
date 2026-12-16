# 027 · Replanejamento de ordens liberadas

Na transação da parada ou da mudança de capacidade, o Core identifica as operações ainda abertas da máquina. A parada considera a interseção com a reserva em intervalo semiaberto e também uma execução iniciada antes do fim da parada. A capacidade afeta toda a agenda pendente do recurso. A versão do cadastro protege alterações concorrentes.

A V22 separa ordens liberadas de ordens iniciadas ou pausadas. Estas últimas requerem intervenção do operador e permanecem fixas. Um gatilho rejeita mudanças de alocação após o início da ordem. Quando só há ordens fixas, o incidente fica em REVIEW. Sem impacto não se cria solicitação.

O Core lê até oito solicitações por ciclo, em intervalos de 1,5 s. Usa o identificador do incidente para idempotência e atribui a solicitação ao autor da mudança. O cálculo parte da primeira reserva ou de agora mais 120 segundos, o que ocorrer por último. A janela cobre ao menos um dia e vai até uma hora após o último prazo. Prazo vencido, mais de 150 ordens ou janela maior que 31 dias exigem revisão do escopo. Fila cheia admite nova tentativa. Conflito de versão invalida a solicitação.

O calendário exclui apenas as próprias reservas das ordens a reprogramar. PROPOSED indica a existência de um cálculo vinculado. O resultado pode ser inviável. Aprovação independente e aplicação são comandos separados. Ambos conferem versão, calendário, hash e viabilidade. A aplicação ainda verifica a validade dos lotes na nova data, guarda os horários e máquinas anteriores e incrementa a versão de cada ordem. Preserva os movimentos de reserva e a receita congelada. A ordem só muda de máquina após a aplicação. O início volta a conferir capacidade e disponibilidade.
