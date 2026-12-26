# Parecer técnico parcial do Atlas Digital Twin Engine

**Liberação suspensa em 26/12/2026.** A auditoria inicial G3D-00 conserva seu registro histórico. A revalidação começa em G3D-01. O relatório anterior e sua pontuação, disponíveis no histórico de 86c7cf2d, foram retirados como referência de aceite. A base original mantém G10 parcial.

## Motivo da revisão

O operador de um terminal tinha acesso indevido a informações de outra unidade da mesma organização. Uma mudança de armazém podia passar despercebida na projeção. O teatro apresentava uma constante como prova de integridade e o relatório incluía cenários não abertos no navegador. A repetição de comandos do editor não distinguia uma gravação já concluída de um conflito real.

## Evidências do incremento

No laboratório isolado, a V70 e os clientes atualizados corrigem os casos reproduzidos de acesso, entrega de eventos e reaplicação dos rascunhos. O teatro mostra a origem sintética dos eventos e consulta duas vezes o Core para comparar um conjunto explícito de entradas. Consulte os [resultados de regressão](../evidence/3d-01/revalidation.md), os [ensaios do editor](../evidence/3d-01/draft-retry.md) e a [auditoria visual](VISUAL_AUDIT.md).

A [matriz](TRACEABILITY.md) cobre os identificadores de 114 requisitos, 14 cenários, 20 fluxos de ponta a ponta e 19 gates. A verificação automática confere estrutura, histórico e presença de evidência. A suficiência funcional de cada prova ainda exige revisão. O estado IN_PROGRESS também inclui código que já existe e aguarda validação individual.

## O que impede o aceite final

- Validar todos os caminhos de autorização, comandos, eventos de domínio, persistência e compatibilidade de versões. Revisar todas as condições de G3D-01 antes de aceitar os dependentes.
- Revisar cada família, variante, rig, material, física, colisão e ambiente, com proveniência e testes de integração. Provar a cadeia KIT-A de ponta a ponta e a execução persistida dos cenários no Engine.
- Repetir benchmarks nas cenas exigidas com tempos de renderização, memória e hardware documentados. Os números anteriores servem para diagnóstico.
- Reexecutar a regressão original, os ensaios de segurança, SBOM, backup, restauração e instalação limpa no candidato final. Fechar pendências do [plano original](../TRACEABILITY.md), especialmente G10.

Não há pontuação final, publicação ou recomendação de uso operacional. O [checkpoint](EXECUTION_STATE.md) registra as próximas verificações e o ambiente.
