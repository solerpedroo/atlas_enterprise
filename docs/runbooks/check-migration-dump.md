# Verificação de um backup do banco operacional

Use apenas dumps de laboratório confiáveis, com dados sintéticos, na pasta local ignorada pelo Git. A execução exige a imagem PostGIS de compose.yaml já disponível e o mesmo acesso ao Podman ou Docker da pilha. Crie um arquivo novo e guarde o checksum calculado na origem em local separado do dump. Não redirecione para um backup anterior.

```bash
set -euo pipefail
umask 077
dump=$(mktemp .local/core_XXXXXXXX.dump)
timeout 120 scripts/compose exec -T db pg_dump -Fc -U postgres atlas >"$dump"
sha256sum "$dump"
timeout 60 scripts/compose exec -T db pg_restore --list <"$dump" | wc -l
```

Confira a versão do Flyway na origem antes de atualizar a aplicação. Para uma cópia da V50, substitua os valores de arquivo e hash pela referência preservada e rode `timeout 360 scripts/check-migration-dump .local/core_XXXXXXXX.dump "$hash" 50`.

O script exige um arquivo regular local, um checksum SHA-256 e uma versão numérica. Cada ensaio usa uma instância sem rede, um volume novo, papéis sem login e uma única transação de restauração. O verificador rejeita versão inesperada, migrações com falha, divergências na reconciliação, permissões de alteração dos movimentos e inconsistências nos totais dos cálculos de massa concluídos. Imprime apenas identificadores de laboratório e valores agregados. A versão, as contagens e os hashes das tabelas devem ser comparados com uma referência do mesmo instantâneo. Uma comparação entre duas restaurações comprova repetibilidade no laboratório. Não comprova a igualdade com uma origem que já recebeu novas operações.

O código 2 indica argumentos ou arquivo inválidos e o código 3 indica checksum divergente antes de criar o ambiente. Em falha de restauração, confira a mensagem do PostgreSQL em log privado. Os contêineres ficam parados e seus volumes são preservados. Não remova volumes sem autorização. O ensaio trata apenas o banco atlas. O backup integrado de identidade, resultados, arquivos e a retomada completa da aplicação permanecem no escopo de REL-03 e E2E-14.
