# 067 · Cadastro do terminal e capacidade física

20/12/2026 · V54 · Onda 6 · PRT-01

## Decisão

O terminal é uma unidade TERMINAL de Cadastros. Reutilizamos a chave da rede, coordenadas, fuso horário, empresa e concessões. O perfil PORT_OPERATOR só acessa o domínio portuário. O administrador também cadastra, e o auditor e o planejador consultam os terminais concedidos. Para registrar, o Core exige unidade ativa e bloqueia sua desativação durante a gravação. A chave de comando, o pedido, o motivo, o identificador resultante e o evento de domínio são persistidos na mesma transação. Somente o identificador de unidade vai no corpo público do evento.

Cada recurso possui identidade estável. As referências compostas conferem empresa, unidade e tipo do pai. O código de navio ou contêiner é exclusivo na empresa. A matrícula de origem continua estável durante a futura viagem. O código CX- é interno e não atesta certificação. Uma escala é um pedido de janela no intervalo de 1970 até 2100 UTC, com duração positiva de até 30 dias e precisão máxima de microssegundos. O cadastro não consome berço nem guindaste. A tela exibe as janelas no fuso do terminal. A entrada usa UTC explícito.

O bloco pertence a um pátio. Baias, fileiras e níveis definem posições inteiras a partir de um. O produto das três dimensões é a capacidade nominal, no máximo 32.000 posições por bloco. O endereço físico é composto por bloco, baia, fileira e nível. Uma posição de 40 pés não recebe duas unidades de 20. No laboratório, os comprimentos externos são 6.058 e 12.192 mm, a largura é 2.438 mm e as alturas aceitas são 2.591 e 2.896 mm. A massa bruta inclui a tara e usa gramas inteiros. Os limites de massa e altura são inclusivos. A aptidão de uma posição vazia é independente da ocupação, da ordem de remoção e do apoio a verificar no movimento. As dimensões externas não substituem a validação do espaço útil interno para packing de exportação.

## Verificação

O ensaio PRT-01 exerce o cadastro, filtro por unidade, vínculos de tipos incompatíveis, chaves repetidas, concorrência, isolamento, recarga e viewport de 390 px. O teste de reinício relê o contêiner, o bloco e a escala. A integração compara cadastro, auditoria e evento, excluindo recursos iniciais e blocos de identidade determinística gerados pela carga sintética.
