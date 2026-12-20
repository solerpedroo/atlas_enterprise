# Dependências do laboratório

Inventário direto de G0. As versões transitivas estão no package-lock.json, uv.lock e dependency management do parent de Spring Boot. Imagens por digest em compose.yaml e nos Dockerfiles. Esta relação não substitui o SBOM nem a revisão de licenças de distribuição da Onda 10.

| Componente | Versão observada ou fixada | Licença principal |
|---|---|---|
| Java de build e runtime | Microsoft 21.0.12.1, Temurin 21.0.13.1 | GPLv2 com Classpath Exception |
| Spring Boot, Modulith, Maven | 3.5.16, 1.4.14, 3.9.16 | Apache-2.0 |
| PostgreSQL, PostGIS | 17.11, 3.6 | PostgreSQL, GPL-2.0-or-later |
| Keycloak, RabbitMQ, Nginx | 26.8.3, 4.2.9, 1.30.9 | Apache-2.0, MPL-2.0, BSD-2-Clause |
| Python | 3.12.15 no host e 3.12.16 no worker | PSF-2.0 |
| React, Vite, Tailwind | 19.3.1, 8.4.4, 4.3.5 | MIT |
| TypeScript, Playwright | 5.9.3, 1.66.0 | Apache-2.0 |
| Inter via Fontsource | 5.3.2 | OFL-1.1 |
| Podman e podman-compose | 6.2.1, 1.5.0 | Apache-2.0, GPL-2.0 |
| [OR-Tools](https://pypi.org/project/ortools/9.15.6755/) no motor | 9.15.6755 | Apache-2.0 |
| Three.js, React Three Fiber, Drei, Zustand, tipos de Three.js | 0.187.0, 9.8.2, 10.7.9, 5.1.0, 0.187.0 | MIT |
| [ZXing Core](https://central.sonatype.com/artifact/com.google.zxing/core/3.5.3) para QR offline | 3.5.3 | [Apache-2.0](https://repo.maven.apache.org/maven2/com/google/zxing/zxing-parent/3.5.3/zxing-parent-3.5.3.pom) |
| MapLibre GL JS, mapa de rede e rotas | 5.24.2 | BSD-3-Clause |

Em 19/12/2026, a auditoria npm apontou um alerta crítico na versão 5.18.0. O [aviso do projeto sobre a sanitização de HTML](https://github.com/advisories/GHSA-jrc7-96c5-q579) identifica 5.24.1 como primeira versão corrigida. Adotamos 5.24.2 com versão exata e integridade no lockfile. Mantivemos o worker local, a política de conteúdo e os testes sem tráfego externo. A auditoria npm cobre apenas os avisos conhecidos pelo registro no momento da consulta.
