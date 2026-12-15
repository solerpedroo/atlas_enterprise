# 005 · Contratos dimensionais

Entradas de packing em mm e g inteiros, resultados de soma em bigint. Até 100 massas positivas de até um bilhão de gramas no diagnóstico. Usar unidade base por SKU e conversão explícita. Para custos, centavos BRL com rateio de restos por ordem estável e valor decimal exato na conversão. Rejeitado float para lançamentos pela divergência acumulada. Posições geográficas em graus WGS84 lon,lat. Distância em m, duração em s e tempo de cálculo em ms indicado no nome.

Persistir instantes como timestamptz, serializar com offset e usar zona IANA para calendário local. Horário de Brasília explícito na tela. Relógio de simulação separado. Os limites e a conservação de massa são exercitados por pytest e Vitest.
