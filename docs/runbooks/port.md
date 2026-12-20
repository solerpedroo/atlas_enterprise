# Operar o cadastro portuário

Use o ambiente sintético descrito no [README](../../README.md). Em um clone novo, execute make bootstrap, make up e make seed. Para atualizar um laboratório de desenvolvimento antigo com a V54 em execução, use scripts/upgrade-realm e make seed. A carga demo dá acesso aos dois terminais de exemplo. O comando scripts/check-fixture exige um laboratório novo de teste.

1. Entre com porto.demo usando a credencial local. Selecione PORT-01 em **Porto**. Um administrador pode cadastrar outra unidade do tipo TERMINAL em Cadastros. A concessão inicial da unidade criada é do administrador que a cadastrou.
2. Confira o pátio PAT-01, seus dois blocos e os recursos de cais. Use **Novo cadastro** para criar pátio, bloco, portão, berço, guindaste ou navio. Informe os limites indicados e o motivo. Os registros são permanentes.
3. Para cadastrar um contêiner, digite somente o sufixo do identificador interno, por exemplo TESTE-01. Selecione 20 pés, altura 2591 mm, tara 2150 kg e massa bruta 30000 kg. Salve e filtre **Compatibilidade por contêiner** pelo novo código CX-TESTE-01. O bloco A20 aceita essas dimensões. B40 deve ficar fora da seleção. A capacidade é nominal, sem indicar ocupação.
4. Para solicitar uma escala, escolha um navio, código e intervalo em UTC. A janela aparece no fuso local. A agenda de recursos e as movimentações ainda dependem dos incrementos seguintes da Onda 6.

Para conferir o fluxo com novos identificadores, execute `timeout 120 scripts/browser -g PRT-01` e `timeout 135 scripts/integration`. O teste de persistência roda em make test-resilience no clone isolado. Não execute reset-demo para repetir os ensaios.
