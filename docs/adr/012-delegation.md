# 012 · Delegação e revogação

Em G1, o IdP mantém a credencial e o core administra os vínculos já provisionados. Não importar senhas para a aplicação. A conta regional tem vínculos de auditor independentes. Na Demo começa sem acesso a unidades. Na Lab recebe a fábrica. O usuário pode trocar de empresa autorizada no menu da organização.

ADMIN administra apenas vínculos de AUDITOR e WAREHOUSE da própria empresa. Para evitar que uma mudança de papel atinja unidades fora de sua autoridade, o administrador deve deter todas as unidades atuais e todas as propostas. A tela e a API excluem administradores e identidades de serviço. Não há autodelegação. A suspensão mantém o histórico. O acesso é conferido no servidor a cada chamada. A alteração trava o vínculo, valida versão e grava o conjunto de unidades, papel e trilha na mesma transação. A reaplicação dos acessos iniciais exige versão 1.

A SPA usa um cache em memória separado por empresa e versão do vínculo. Reconsulta vínculos a cada dez segundos com a aba ativa e descarta o contexto quando perde acesso. A autorização de comandos já em trânsito precisa de teste de concorrência específico. Novas requisições não precisam aguardar renovação do token para refletir revogação. Um agendador sem credencial de login distingue expiração automática de liberação manual. Outros perfis e provisionamento administrativo além dos vínculos existentes permanecem pendentes.

Evidência executável em permissions.spec.ts. A alternativa de transportar todo o escopo no JWT exigiria tolerar acesso revogado até o vencimento do token ou manter outra verificação server-side.
