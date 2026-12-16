# 030 · Três vistas do armazém

Uma consulta transacional retorna a revisão de planta, cursor do inventário, instante do banco, data local da unidade e ocupação de todos os endereços. A identificação da cena é derivada da unidade. O cliente valida estrutura, limites, capacidade e unicidade antes de substituir o mapa de entidades por UUID. Um evento do inventário, inclusive o snapshot de reconexão, força a releitura. A tabela, a planta e a cena 3D consultam o mesmo detalhe por endereço e exibem os UUIDs dos saldos e lotes. A data de validade ainda é utilizável no próprio dia na unidade. A indicação de proximidade de vencimento usa sete dias corridos.

O renderizador recebe centros e dimensões em metros, calculados a partir do canto em mm e da meia dimensão em cada eixo. Uma malha de instâncias associa cada peça ao endereço de origem. Caixas e paletes representam presença de carga. A altura e a cor indicam utilização, sem correspondência unitária entre objetos e embalagens. O nome do endereço selecionado e o inspector permitem conferir o cadastro. O corte mantém os níveis inferiores ao selecionado e o próprio nível.

A cena carrega sob demanda, com três perfis de resolução e controle explícito de zoom. A perda de WebGL mantém a navegação por planta e tabela. Estado de tarefas de coleta, caminhos e veículos exigem eventos próprios. Nenhuma trajetória é inferida dos saldos. A carga usada no teste de interação tem 36 elementos. Não é um benchmark de GPU.

## Reprodução de picking

A prévia opera sobre as arestas do cálculo e o acesso de cada tarefa. O cliente valida extremos, corredor, ortogonalidade, distância e sequência antes de exibir o percurso. O controle por distância localiza o segmento por busca binária. O símbolo da empilhadeira e a velocidade são ilustrativos. A simulação visual só inicia sob comando. Com movimento reduzido restam os controles manuais. A prévia não gera eventos nem atualiza o estoque. Os movimentos confirmados chegam pelo fluxo de inventário e invalidam a planta e o inspetor pelo mesmo identificador de unidade. A geometria de percurso deixa de aparecer ao mudar a revisão da planta.
