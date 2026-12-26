# ADR 091 · Sincronização e autorização das projeções por unidade

Decisão adotada em 26/12/2026 após os dois casos negativos de 86c7cf2d. Ver [ensaio de regressão](../evidence/3d-01/revalidation.md).

## Contexto

A revisão da fábrica, a revisão do estoque, o número de contêineres e a sequência de um layout representam coisas diferentes. Tomar o máximo ocultava alterações. O navegador avançava o cursor antes da resposta HTTP e a seleção podia continuar ligada a dados antigos. A concessão por unidade também precisava valer para as consultas de detalhe e as operações com layouts.

## Decisão

V70 mantém um relógio de invalidação por par organização e unidade. Triggers adiados avançam o contador no máximo uma vez por transação com alterações relevantes. Dados anteriores compõem a base zero. Eventos intermediários podem ser agrupados. A história dos agregados continua nos registros de domínio.

O Core lê cursor e entidades na mesma transação REPEATABLE READ. O cliente consome uma resposta por vez e só confirma o cursor após validar a projeção. Na reconexão, envia o último cursor aplicado. O escopo muda de forma atômica na interface. A revogação limpa a projeção. O Core verifica a associação e a concessão a cada ciclo do stream e restringe layouts com unidade por site_grant. Rascunhos sem unidade ficam privados ao criador. As mutações de layout bloqueiam o registro autorizado dentro da transação.

## Consequências

A leitura completa por invalidação custa mais que deltas e pode atualizar outra visão da mesma unidade. Há uma escrita serializada por unidade afetada. Testar volume e contenção com operações concorrentes antes do aceite de carga. Ainda faltam deltas por setor, publicação de vínculos sobre as projeções de domínio e revisão dos fluxos de edição sem unidade. A migração preserva fatos existentes e exige cliente e Core compatíveis. Para recuperar uma instalação, aplicar migrações progressivas e abrir novamente o workbench.
