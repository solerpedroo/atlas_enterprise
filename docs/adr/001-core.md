# 001 · Core Java modular

O fluxo de venda requer consistência entre pedido, reserva e saldo. Manter um processo transacional Java 21 e módulos por domínio com APIs públicas estreitas. Usar JDBC para comandos que exigem locks e contagens de linhas, com PostGIS e Flyway. Rejeitada a separação por serviço de cada domínio pelo custo de transações distribuídas. Alterações do core compartilham implantação. O motor Python comunica propostas via broker e não participa do commit de inventário.

A [matriz oficial do Modulith](https://docs.spring.io/spring-modulith/reference/appendix.html) associa 1.4 a Boot 3.5. O build 21 e ArchitectureTest verificam compilação, ciclos e acessos entre módulos. Revisar suporte e vulnerabilidades antes da release.
