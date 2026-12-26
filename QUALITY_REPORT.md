# Qualidade da revisão
Base 96b36dc • make doctor 0. O ensaio histórico G10 não vale como aceite desta revisão.

JDK 21.0.13 + Maven 3.9.16, package 0, 79 testes Java sem falhas. Primeiro npm ci simultâneo falhou por ENOTEMPTY (217), instalação isolada concluída. Vitest 5.1.2, 37 testes em 11 arquivos (inclui fila longa e convés misto). Primeira medição da entrada com 390 px revelou largura de 394 px por extrapolação do fundo da figura. Região reduzida na revisão.

## Bateria executada neste incremento

Escopo de laboratório. Chromium 156.0.8078.79 em Linux, SwiftShader, dois vCPU e limite de memória de 8 GiB. Usados PostGIS, RabbitMQ, Keycloak, Core e Engine da aplicação com a base de demonstração. A adaptação local de execução descrita em EXECUTION_STATE.md não qualifica o empacotamento oficial.

|Verificação|Resultado observado|Saída|
|---|---|---:|
|Frontend, TypeScript estrito, ESLint e Prettier|Sem diagnósticos na repetição após os ajustes de perfil|0|
|Vite, distribuição|Build produzido. Alertas de tamanho nos módulos carregados sob demanda de MapLibre e Three/OrbitControls|0|
|Vitest com um worker|37/37, incluindo regressão geométrica do porto|0|
|Maven package|79/79, zero ignorados|0|
|pytest do Engine|127/128 na primeira execução concorrente. test_later_departure_avoids_wait_outside_trip_limit falhou em test_routing.py:217. Nova execução isolada com os limites originais, 128/128 em 17,21 s. Sensibilidade à contenção ainda precisa de acompanhamento|1 → 0|
|make test-traceability e teste do relatório de navegador|5 + 3 + 1 casos. Matriz vigente tem 24 requisitos IN_PROGRESS e uma meta BLOCKED|0|
|npm audit do web|Sem vulnerabilidades reportadas no momento da consulta. Escopo limitado ao grafo npm|0|
|make smoke|Login OIDC, cálculo de 2.300 g, recarga e saída|0|
|Playwright, workspace e perf3d-hardening|2/2. Teclado, navegação, persistência do tema, larguras e ausência de WebGL|0|
|Playwright, recorte FIN-01, separação G0, PLN-01, TWIN-02 e SIM-01|6/6 em 4,3 min. Custeio e exportação, empresas e auditor, planejamento e conflitos, revisões e falha fabril, simulação e comparação seed 42|0|

As verificações acima foram realizadas ao longo da iteração. O ajuste posterior para OTIF sem pedidos não muda o cálculo nem o exportador. Os testes com estado não reinicializam a base a cada passagem. Repetir a partir de uma instalação limpa e isolada para qualificar a entrega.

## Custo gráfico

Em apps/web, executar `node scripts/benchmark.mjs` com Chromium do Playwright ou CHROMIUM_EXECUTABLE. [Amostra bruta](docs/evidence/product-design/benchmark.json). Primeira tentativa concorrente excedeu o limite de 150 s (124). A repetição isolada concluiu (0) e verificou contagens, sem declarar aprovação da meta de FPS.

- 1440 × 900, duas malhas instanciadas, 2.000 fixas + 100 móveis, 25.200 triângulos. Dez aquecimentos e 60 intervalos. Duas chamadas por quadro. Mediana 391,65 ms, 2,6 FPS e p95 616,7 ms. Os 59,9 FPS da sondagem simples de requestAnimationFrame não medem este trabalho.
- Uma geometria antes do descarte e zero após. Uma textura interna ainda contabilizada antes de renderer.dispose(). Heap JS de 6.758.027 bytes na amostra. Sem inferência de estabilidade prolongada ou memória de GPU a partir desse ponto único.
- Perfil baixo reduz o número de pixels de rasterização para 1/1,3², cerca de 59% do médio, em canvas com as mesmas dimensões CSS. Também desativa antialiasing e reduz a geometria auxiliar. Essa relação é teórica e não equivale a ganho medido de FPS.
- Sem série comparável de FPS da versão anterior. Não há evidência de ganho percentual, nem aprovação de PERF-06. Medir também os gêmeos reais e as trocas de cena em hardware de referência.

## Revisão da interface em uso

- O primeiro roteiro contínuo de troca de perfis abortou uma navegação ao limpar a sessão (1). A versão em e2e/accessibility.spec.ts usa contextos independentes. Um problema de foco em região rolável dos itens de pedido do cliente foi identificado pelo axe-core a 390 px (3/4, saída 1). Região nomeada, foco e disposição compacta corrigidos. A verificação TypeScript inicial detectou a tipagem da biblioteca injetada e a possibilidade de uma tradução ausente (2). Ambos corrigidos.
- Revisões sucessivas de distribuição e inspeção na sessão. Na última verificação dos fontes do produto, TypeScript, ESLint, Prettier, Vite e Vitest retornaram 0. A advertência de tamanho dos módulos de renderização permanece. Nova consulta npm audit após incluir axe-core 4.10.3 em desenvolvimento retornou 0.
- workspace e warehouse-fallback, saída 0, 3/3. Navegação pelos módulos, descarte de rótulos na transição de cenas, retorno à tabela e inspeção sem WebGL. Um erro de remoção dupla de nó reproduzido no primeiro roteiro não reapareceu no teste de transição. CSP mantida e avaliação dinâmica do Zod evitada.
- Rede, porto, fallback do porto e armazém passaram na bateria de cinco testes de gêmeos. O teste de embalagem excedeu 96 s durante mudança de perfil na primeira passagem (saída 1). A repetição isolada de packing.spec.ts passou em 1,2 min, sem alterar timeout (0). Verificados lacre, concorrência, invalidação, posição física da caixa, efeitos visuais, seleção, descarga, recuperação 2D e autorização. Isso não cobre a cadeia de reinicializações de cargo-gate.spec.ts.
- Playwright em sessões separadas para acessibilidade, finanças, navegação e troca de gêmeos, 7/7 (0). Depois da edição móvel de pedidos, nova rodada de accessibility.spec.ts e ORD-01, 5/5 (0). Rodada complementar TMS-06, PLN-01, TWIN-05 fallback, SIM-01, 4/4 (0). Os conjuntos se sobrepõem.
- WCAG 2.0 e 2.1, tags A/AA do axe-core na entrada, 13 seções administrativas a 1440 px e nos acessos de motorista, cliente e porto a 1440 e 390 px. Sem violações automáticas nessa amostra após a correção. Não é certificação WCAG.
- Roteiro de inspeção com Chromium, saída 0. A ordenação alfabética dos custos retornou Ajuste, Compra, Produção e Transporte. Prévia de três unidades de 1.980 centavos mostrou R$ 59,40 e o ajuste negativo R$ -59,40, sem gravar. O seletor inicial por texto exato de Categoria expirou (1), a repetição encontrou a caixa de seleção pelo nome acessível. Filtro de resolvidos sem botão de mutação. Reprodução S08 às 4 h confirmada no relógio e em seek, e a opção de 24 h selecionada na tabela. Histórico móvel sem extrapolação após correção dos pontos. Perfil alto e ocupação do bloco A20 conferidos no navegador.

## Como repetir

No ambiente de teste inicializado, executar a partir da raiz do projeto. Os testes transacionais gravam dados de demonstração.

```sh
(cd apps/web && npm ci && npm run lint && npm run build && npm test -- --maxWorkers=1 --no-isolate)
make test-traceability
make smoke
scripts/browser accessibility.spec.ts workspace.spec.ts --timeout=120000
scripts/browser -g 'FIN-01|PLN-01|SIM-01|TMS-06|ORD-01|TWIN-02|TWIN-03|TWIN-05' --timeout=120000
scripts/browser packing.spec.ts
(cd apps/web && node scripts/benchmark.mjs)
```

Consultar o [índice das comparações](docs/evidence/product-design/README.md). Não publicar as capturas brutas nem traces de login.

## Regressões adicionais

- Novo build completo e ESLint, saídas 0. Rodada com asserções adicionais em FIN-01 e SIM-01, extrusão TWIN-01 e compra PUR-02, 4/4 em 53,6 s (0). A prévia financeira foi exercitada com os dois sinais. Na simulação S02, o histórico, a resposta de seek e o relógio concordaram ao navegar pelo teclado. A compra passou pela aprovação em sessão separada, recebimento e devolução.
- make smoke repetido, 1/1 em 7,6 s (0). Cobertura de auditoria no npm sem achados. Os testes de componentes e a inspeção de telas de entrada não qualificam integralmente os requisitos de release.

## Última rodada após a planta em corte

Build de produção, TypeScript, ESLint, formatação e Vitest com saída 0. Total atualizado de 38/38 em 11 arquivos. O novo teste verifica revisão, unidade, orientação, limites horizontais e altura das peças. As duas verificações de rede passaram em 22,3 s (0), incluindo a planta 16 × 14 × 5 m, a alternância entre volume e interior e o retorno à rede. Repetição de make smoke com os últimos assets em 8,0 s (0), cálculo de 2.300 g confirmado após recarregar. O índice contém 35 imagens, incluindo 9 comparações em pranchas. Os números dos testes Java e Python são das execuções anteriores nesta revisão, sem mudança posterior nesses serviços.
