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

## Reservar a chegada de uma exportação

No ambiente demo, use uma conta com acesso de escrita à base e aos dois terminais, como admin.demo. Em **Transporte**, selecione a fábrica e abra **Cargas**. A remessa deve estar conferida e vinculada ao veículo. Calcule o arranjo para a carga de exportação. Com encaixe completo e vigente, abra a proposta e consulte **Agendamento de exportação**. A referência comparativa não aceita reservas.

1. Em **Porto**, cadastre um contêiner seco para o terminal de embarque. Para os oito kits em duas caixas, a massa dos volumes é 9 kg. Uma tara de 2.200 kg resulta em 2.209 kg de massa bruta. O caminhão precisa comportar o contêiner inteiro.
2. Na proposta, selecione o trecho PORT-01 → PORT-02, o portão, a faixa e o contêiner. Os dois horários do formulário estão em UTC. Considere a abertura da doca, o trajeto mínimo de 4 h 10 min por CD-01, atendimento e margem de espera. A janela pode durar até 24 horas. Informe o motivo e use **Reservar janela no portão**.
3. Com porto.demo, abra PORT-01 e consulte **Agenda de portões** no fuso do terminal. Filtre por portão e período. Uma janela aberta não confirma chegada. Vencimento ou revisão necessária exige reavaliar a carga. Cancelar a carga em rascunho libera a janela e mantém as reservas de estoque. A ação também desfaz a composição da carga e exige nova preparação para reagendar.
4. Para o circuito sintético em outro clone limpo, sem .env ou .local, execute `ATLAS_EXPORT_GATE=1 timeout 1700 scripts/accept-warehouse`. O laboratório usa a porta 38195, produz os 20 kits e prepara 12 domésticos e oito de exportação. Não combine com os circuitos de viagem doméstica. Confira em scripts/integration a contagem de reservas e os eventos de liberação. O aceite integral de G6 inclui também despacho, check-in e etapas posteriores ainda em desenvolvimento.

## Simular atraso de berço

Abra uma proposta aprovada em **Porto**. Em **Simular atraso de berço**, escolha a escala e informe o atraso em segundos. Zero reproduz a agenda. O painel compara o fim aprovado com o projetado e lista as outras escalas afetadas por recursos comuns. Uma chegada vazia indica que faltam condições para calculá-la. Confira a situação, o vínculo dos contêineres ao trecho marítimo, a capacidade e o fim das janelas de entrada.

Uma escala perdida exige replanejamento. As projeções seguintes mantêm a ordem original para mostrar o impacto caso o serviço continue. Essa consulta não altera a agenda nem executa o embarque. O laboratório de exportação também exercita o cálculo da previsão e a recuperação da mesma simulação após reinício.

## Planejar o transporte até o terminal

Em **Transporte → Cargas**, abra a carga com a proposta de arranjo usada para reservar o portão. Na seção **Rota até o terminal**, selecione o condutor e o turno em UTC. O motorista precisa ter a classe do caminhão. Informe o tempo de coleta do contêiner e o de serviço no portão em segundos. Inclua retorno à base se o veículo realmente tiver de voltar no turno. Registre o motivo e calcule.

Em **Rotas**, abra a execução identificada por **Porto**. Compare referência e OR-Tools. Uma proposta parcial lista a remessa omitida. Verifique as janelas da doca e do portão, o regime de retorno, as pausas e as manutenções. Uma nova tentativa exige recalcular depois de ajustar os recursos ou a reserva. A viagem de ida de FAB-01 via CD-01 até PORT-01 no grafo micro-1 exige 15.000 segundos de condução, além de serviço e espera.

Na alternativa viável, confira carga, arranjo, quilômetros e custos. Informe o motivo da viagem e use **Planejar viagem ao portão**. Confira as paradas em **Viagens da base**. A aprovação precisa ocorrer antes do início previsto. A viagem aprovada ocupa a dupla. O caminhão permanece ocupado até o fim da janela se o atendimento acabar antes. Cancelar a viagem antes do despacho mantém a reserva do portão. Se a reserva perdeu validade, revise a carga antes de tentar novamente. A agenda portuária usa o fuso do terminal.
