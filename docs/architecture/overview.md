# Atlas · Onda 0

## C4 nível 1 · Contexto

Usuários fictícios do laboratório usam navegador para entrar no Atlas, selecionar a organização autorizada e consultar execuções. Administradores podem iniciar diagnósticos. Não há integração empresarial externa nem transmissão de dados reais.

## C4 nível 2 · Contêineres

```mermaid
flowchart LR
 Browser[Operador com SPA React] -->|localhost| Gateway[Nginx]
 Gateway -->|OIDC| Auth[Keycloak]
 Gateway -->|REST Bearer| Core[Spring Boot]
 Core -->|JWKS| Auth
 Auth --> Identity[(identity)]
 Core --> Ops[(atlas.operations)]
 Core -->|atlas.request| MQ[RabbitMQ]
 MQ --> Engine[Python]
 Engine --> Results[(results)]
 Engine -->|atlas.result| MQ
 MQ --> Core
```

## C4 nível 3 · Componentes

Security valida o JWT e atribui correlação. Jobs usa Access para conferir membership e transaciona com JdbcClient. Delivery publica outbox com confirmação e consome resultados. O loop consume do engine usa Request, compute e persist, com FastAPI expondo saúde e métricas somente na rede interna. Os três bancos compartilham uma instância PostgreSQL com credenciais distintas.

## ERD e chaves

```mermaid
erDiagram
 ORGANIZATION ||--o{ MEMBERSHIP : possui
 MEMBERSHIP ||--o{ JOB : solicita
 JOB ||--|| OUTBOX : origina
 JOB ||--o| INBOX : recebe
 ORGANIZATION { uuid id PK }
 MEMBERSHIP { uuid tenant_id PK,FK
 uuid subject PK
 text role }
 JOB { uuid id PK
 uuid tenant_id FK
 uuid actor FK
 uuid command_key
 text state }
 OUTBOX { uuid event_id PK
 uuid job_id FK
 uuid tenant_id FK }
 INBOX { uuid event_id PK
 uuid job_id FK
 uuid tenant_id FK }
 ENGINE_INBOX { uuid event_id PK
 uuid tenant_id
 uuid job_id
 jsonb response }
```

A associação da inbox do engine ao evento é lógica, sem FK entre bancos. A tabela de migração não é acessível ao runtime.

## Sequência de diagnóstico

```mermaid
sequenceDiagram
 Browser->>Keycloak: Code + PKCE S256
 Browser->>Core: POST /jobs/smoke + JWT, tenant, chave
 Core->>DB: vínculo, cota, job e outbox
 Core-->>Browser: 202 com id
 Core->>Rabbit: SmokeRequested v1
 Rabbit-->>Core: confirmação da publicação
 Rabbit->>Worker: entrega
 Worker->>Results: gravar ou recuperar evento
 Worker->>Rabbit: JobCompleted v1
 Rabbit-->>Worker: confirmação
 Worker->>Rabbit: ack da solicitação
 Rabbit->>Core: resultado
 Core->>DB: validar, inserir inbox e concluir
 Core->>Rabbit: ack após commit
 Browser->>Core: GET /jobs/{id}
```
