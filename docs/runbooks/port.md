# Operar o cadastro portuário

Use o ambiente sintético descrito no [README](../../README.md). Em um clone novo, execute make bootstrap, make up e make seed. Para atualizar um laboratório de desenvolvimento antigo com a V54 em execução, use scripts/upgrade-realm e make seed. A carga demo dá acesso aos dois terminais de exemplo. O comando scripts/check-fixture exige um laboratório novo de teste.

1. Entre com porto.demo usando a credencial local. Selecione PORT-01 em **Porto**. Um administrador pode cadastrar outra unidade do tipo TERMINAL em Cadastros. A concessão inicial da unidade criada é do administrador que a cadastrou.
2. Confira o pátio PAT-01, seus dois blocos e os recursos de cais. Use **Novo cadastro** para criar pátio, bloco, portão, berço, guindaste ou navio. Informe os limites indicados e o motivo. Os registros são permanentes.
3. Para cadastrar um contêiner, digite somente o sufixo do identificador interno, por exemplo TESTE-01. Selecione 20 pés, altura 2591 mm, tara 2150 kg e massa bruta 30000 kg. Salve e filtre **Compatibilidade por contêiner** pelo novo código CX-TESTE-01. O bloco A20 aceita essas dimensões. B40 deve ficar fora da seleção. A capacidade é nominal, sem indicar ocupação.
4. Para solicitar uma escala, escolha um navio, código e intervalo em UTC. A janela aparece no fuso local. A agenda de recursos e as movimentações ainda dependem dos incrementos seguintes da Onda 6.

Para conferir o fluxo com novos identificadores, execute `timeout 120 scripts/browser -g PRT-01` e `timeout 135 scripts/integration`. O teste de persistência roda em make test-resilience no clone isolado. Não execute reset-demo para repetir os ensaios.

## Agenda de cais

Entre com porto.demo. Cadastre uma janela futura e contêineres internos do mesmo terminal. Abra **Planejar escalas**. Escolha uma escala, unidades na ordem da lista e duração de cada içamento em segundos. Use **Incluir na proposta** e repita para cada escala do lote. Informe o motivo e selecione **Calcular agenda**. A consulta se atualiza enquanto o cálculo aguarda o motor.

Outro usuário com papel administrativo e acesso ao terminal abre **Porto**, seleciona o terminal e expande a proposta. Confira escala, sequência, massa, berço, guindaste, início e fim. Só confirme **Aprovar agenda** quando quiser reservar os intervalos. A aprovação é permanente nesta versão. Uma reserva posterior incompatível impede aplicar o cálculo anterior. Confira o histórico e calcule uma alternativa com escalas e contêineres livres.

Em clone limpo, `timeout 1680 scripts/accept-port` prepara as duas bases sintéticas em sequência no mesmo laboratório, confere contrato, navegador, banco e reinício. Não execute em diretório de trabalho com dados existentes. A verificação cobre cadastro e agenda, sem liberar o G6.

### Recuperar mensagem sem resposta

Para desenvolvimento e testes, confira o pedido em quay_run, domain_outbox e domain_inbox e o motivo da rejeição nos logs locais. Após corrigir o worker e conferir a imagem, use `timeout 55 scripts/replay-quay UUID_DO_EVENTO` com o request_event original. O comando valida o identificador e o hash, exige publicação anterior e ausência de resposta e não remove mensagens da fila de descarte. A confirmação do broker é apenas o primeiro passo. Confira a resposta e rode `timeout 135 scripts/integration`. Uma resposta após expiração registra consumo sem reativar a proposta. Não altere o snapshot nem marque recebimento manualmente.
