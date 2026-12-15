# 013 · Arquivos de catálogo do laboratório

O download direto continua disponível sem materializar arquivo no servidor. O administrador pode arquivar a página corrente por 24 h para repetir o download após alterações no catálogo. A interface ObjectsStore usa o volume local exports no perfil lite. Não há caminho fornecido pelo usuário. O nome é composto de UUID da empresa e do arquivo com extensão fixa. O processo escreve sem seguir links e não sobrescreve arquivo existente.

A transação persiste metadados com autor, página, bytes e SHA-256 e desfaz o arquivo em rollback conhecido. Um encerramento abrupto entre escrita e commit pode deixar arquivo órfão, inacessível pela API. Inventário de órfãos e backup conjunto dos volumes ainda necessários. Evitamos armazenar conteúdo no banco transacional para manter a fronteira de armazenamento prevista no contrato. A implementação S3 do perfil full permanece pendente.

Listagem e leitura exigem administrador ativo da empresa e autoria. A consulta filtra o prazo antes de ler o volume. A resposta inclui checksum e no-store. Arquivo ausente ou divergente interrompe o download. O agendador remove até 50 arquivos vencidos por minuto e mantém os metadados. Os registros de auditoria contêm metadados, sem corpo do arquivo. A remoção não depende de acesso do usuário.
