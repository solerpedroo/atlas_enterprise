# Estúdio de carga

1. Com uma conta de administração ou transporte, abra Transporte, selecione a base da doca e entre em Cargas. Use volumes preparados conforme o [roteiro de armazém](warehouse.md). A janela precisa estar vigente ou no futuro.
2. Selecione o veículo e as visitas. Confira prioridade e destino, promessa, massa, volume e restrições. Resolva bloqueios antes de informar o motivo e reservar os volumes. O histórico da base permite retomar a carga.
3. No Estúdio de carga, antecipe destinos até obter a sequência desejada. Deixe os limites em branco para usar a porta inteira e a carga útil em cada faixa. Uma abertura ou limite menor testa uma restrição adicional. Informe o motivo e calcule. A confirmação de recebimento da fila não garante encaixe.
4. Compare proposta e referência na mesma execução. Os volumes omitidos aparecem fora da cena, com o motivo. Uma busca sem posição não demonstra impossibilidade matemática. Uma carga parcial ou expirada não pode seguir para despacho.
5. Selecione a caixa ou o identificador na tabela para inspecionar apoio, massa acumulada e orientação. A tabela informa o canto inferior em mm e as dimensões já rotacionadas. O desenho usa o centro em metros. A vista explodida e o corte são só para inspeção. O corte inclui caixas cujo início Z é anterior ao limite. A porta está em Z zero.
6. Alterne entre carregamento e descarga. Avance uma etapa por vez. Os indicadores representam a proposta inteira, mesmo durante o corte. Uma caixa pode contribuir integralmente para duas faixas. A perda do contexto gráfico mantém a tabela e o inspetor disponíveis.
7. Depois de reabrir uma embalagem, consulte o histórico e confira a perda de vigência. Prepare uma nova visita e um novo rascunho. Nenhuma destas operações expede o estoque.

## Repetição

Na pilha lite já configurada, execute `make doctor smoke`, `timeout 130 scripts/browser -g TMS-02` e `scripts/integration`. O teste cria dados sintéticos. As duas imagens ficam em .local. Em clone limpo sem .env nem .local, use `ATLAS_CARGO_GATE=1 timeout 1200 scripts/accept-warehouse` para executar também a cadeia de 12 kits e verificar a persistência após recriação. Consulte [decisões](../adr/040-cargo-jobs.md) e [resultados da lite](../evidence/wave-05/studio-8b41476.txt).
