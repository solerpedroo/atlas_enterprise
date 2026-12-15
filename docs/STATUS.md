# 15/12/2026 · PARTIAL · Onda 2

Base cead8b6, main. G0 PASS em 924316c, regressão no [clone f530bb3](evidence/wave-01/ci-f530bb3.txt), scripts/ci (0). [Ambiente](evidence/wave-00/initial.txt), [versões](architecture/dependencies.md). [G1 PASS](evidence/wave-01/gate-bb7c74c.txt) no recorte de aceite da seção 7, bb7c74c, scripts/browser e scripts/integration (0). G2–G10 NOT_RUN. Sem deploy.

V1–V8 aplicadas. 50 reservas, 10 aceites, 40 conflitos. 33 posições sem divergência. Leitura, gravação, exportação, arquivo, job e stream isolados nos casos de teste. [Propriedades do ledger](evidence/wave-01/ledger-properties.txt), scripts/test-ledger (0), 115 casos. [Renovação e expiração OIDC](evidence/wave-01/session.txt), scripts/browser -g IAM-01 (0). Aprovação do gate não certifica cobertura global, outros papéis, eventos ou domínio de produção. Consulte [matriz](TRACEABILITY.md) e [limites](KNOWN_LIMITATIONS.md).

A regressão [8a4108b](evidence/wave-01/ci-8a4108b.txt) confirmou reinício, arquivo e job na V8. Na pilha lite V9 e V10 aplicadas, [pedidos e broker](evidence/wave-02/orders-c4aff06.txt) em c4aff06, ADR 014. [Pedido parcial](evidence/wave-02/order-partial.png) e [portal](evidence/wave-02/order-portal.png). G2 ainda aberto.

Retomar com git status, make doctor smoke e make verify. Caso a pilha esteja parada, make up seed. Em clone novo, make bootstrap antes. Para realm dev anterior ao portal usar scripts/upgrade-realm. Próximo incremento PUR-01 e PUR-02, depois ranking, demanda e aceite dos três pedidos micro com reinício. Sem credenciais externas pendentes.
