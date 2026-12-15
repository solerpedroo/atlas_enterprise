# 010 · Rede operacional e revisões

Decisão em G1. Um fornecedor ou cliente do conjunto de referência possui uma unidade com coordenadas, fuso e calendário. Partner tem identidade própria e referência composta à unidade. Para cadastrar, criar uma unidade SUPPLIER ou DESTINATION. Edições passam pela unidade. Clientes com múltiplos endereços exigirão relação adicional quando houver esse caso de uso. As ligações direcionadas têm limite em kg, tempo em segundos e custo em centavos. SEA requer dois terminais. A elegibilidade exige ligação e ambas as unidades ativas e a leitura exige acesso às duas pontas. Tempos fictícios da fixture não são rotas calculadas nem promessa de ETA.

A edição exige motivo e versão. Conflito retorna 409. Não renomear SKU, alterar unidade base ou mudar a exigência de validade em material existente, para não reinterpretar histórico. Inativar preserva referência. Uma unidade com físico ou chegada pendente deve esvaziar antes de ser desativada. O banco sincroniza novos lançamentos e transferências com a alteração do estado. A alternativa de apagar linhas destruiria a rastreabilidade ou exigiria quebrar chaves estrangeiras.

Uma janela diária no fuso da unidade vale nos dias ISO escolhidos. O padrão local de segunda a sexta das 08h às 18h e capacidade de 10.000 kg pode ser alterado. Múltiplos turnos de produção e feriados precisam de modelagem própria nas ondas industriais. A capacidade é um parâmetro de planejamento. O cadastro não transforma kg em limite de posição por volume.

Evidência em network.spec.ts e scripts/check-fixture no clone 7fd09b3. Semente 42, unidades e produtos com IDs reprodutíveis por empresa e código. Nenhuma afirmação de que as fixtures de produção, embarque e pedidos já existam.
