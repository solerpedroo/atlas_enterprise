# Guias Operacionais, Modelagem 3D, Scene Studio e Runbooks

## 1. Guia de Modelagem e Pipeline Procedural GLB (`ASSET-01`–`08`)

O pipeline procedural headless gera **40 famílias industriais (120 arquivos `.glb` em `LOD0`/`LOD1`/`LOD2`)** em conformidade com Khronos glTF 2.0, sem exigir Blender no ambiente do usuário final ([ADR 084](../adr/084-procedural-glb-asset-pipeline.md)).

- **Fonte geradora:** [scripts/3d/build_assets.mjs](../../scripts/3d/build_assets.mjs)
- **Validador de contrato/orçamento/licenças:** [scripts/3d/validate_assets.mjs](../../scripts/3d/validate_assets.mjs)
- **Manifesto versionado:** [assets/3d/manifest/catalog.json](../../assets/3d/manifest/catalog.json)
- **Licenças:** [assets/3d/licenses/LICENSES.md](../../assets/3d/licenses/LICENSES.md)

### Adicionar ou evoluir um asset 3D

1. Cadastre a nova família em `scripts/3d/build_assets.mjs` especificando `id`, `group`, dimensões métricas (`bboxM`), pivô na base (`y = 0`), subpartes articuladas (`rigNodes` + limites), sockets (`sockets`) e primitivas/materiais PBR.
2. Execute `make assets-build && make assets-validate`.
3. O validador verifica magic bytes `glTF`, versão 2.0, ausência de URIs remotas/scripts, limites de triângulos por categoria e nível LOD, presença de `rigNodes`, SHA-256 determinístico e orçamento total (`<= 250 MiB`).
4. Inspecione visualmente o novo asset em **Gêmeo 3D → Biblioteca 3D (40 Famílias)** nos três níveis LOD (`LOD0`, `LOD1`, `LOD2`) e com o clipe de rig articulado ativo.

## 2. Guia do Scene Studio (`EDT-01`–`08`)

1. **Criação / Edição:** Acesse **Gêmeo 3D → Scene Studio**. Insira equipamentos da paleta (40 famílias), ajuste translação/rotação/escala via gizmos 3D ou campos numéricos, use **Snap**, **Alinhar**, **Distribuir**, **Agrupar/Reparent** e **Undo/Redo** (até 120 níveis com agrupamento de drag).
2. **Zonas e Grafo Navegável:** Edite zonas (`OPERATIONAL`, `INTERDICTED`, `BUFFER`) e nós/arestas de navegação; o Web Worker calcula preview de validação em tempo real.
3. **Validação Server-Side & Conflito Otimista (`409`):** Ao clicar em **Salvar Rascunho** e **Validar Core**, o `TwinLayoutValidator.java` executa validação independente (OBB SAT, limites, ciclos, zonas interditadas, conectividade). Se outra sessão alterou a revisão, o banner `409 Conflict` bloqueia sobrescrita silenciosa e oferece recarga da revisão atual.
4. **Governança e Publicação:** Submeta para aprovação (`PENDING_APPROVAL`). Outro usuário autorizado aprova (Segregação de Funções — SoD) e publica (`PUBLISHED`), sem alterar tabelas operacionais diretamente. Exporte/importe layouts em JSON versionado ou gere cenários de simulação.

## 3. Runbooks de Resiliência e Operação (`REL3D-01`–`05`)

| Incidente | Comportamento Esperado | Ação Operacional |
|---|---|---|
| **Perda de contexto WebGL / GPU ausente** | `TwinViewport` captura `webglcontextlost`, ativa automaticamente `TwinFallback2D` preservando revisão, entidades e seleção (`E3D-17`). | Clique em **Tentar 3D** após estabilização do driver ou opere normalmente em **Planta 2D** / tabela sincronizada. |
| **Asset GLB ausente ou corrompido** | `GlbEntityMesh` exibe proxy estrutural vermelho com dimensões reais (`bboxM`) sem quebrar a cena. | Execute `make assets-build && make assets-validate` e reconstrua a imagem web (`scripts/compose up -d --build web`). |
| **Gap ou queda de stream SSE** | `sseClient.ts` sinaliza badge `RECONNECTING`/`STALE`, reconecta com `Last-Event-ID`, deduplica eventos e força resync completo via snapshot em caso de gap. | Clique em **Sincronizar** caso deseje forçar snapshot imediato. |
| **Baixa performance em hardware modesto** | Alterne **Perfil gráfico** para `LOW` ou `Fallback 2D` e ative **Movimento Reduzido**. Nenhuma regra de domínio ou dado operacional é ocultado. | Consulte `make bench-3d` para diagnosticar GPU/renderer e memória. |
| **Métrica de Data Center indisponível** | `DcMetricsAdapter` retorna `value: null`, `freshness: NA` (ex.: `atlas-broker`), sem mascarar como `0` e sem expor credenciais/logs. | Verifique saúde dos contêineres com `scripts/compose ps` e `scripts/wait`. |
| **Backup, Restore e Retomada** | `make backup` gera dumps PostgreSQL (`atlas.dump`, `results.dump`) + arquivos locais com SHA-256 em `.local/backups/`. | Valide integridade isoladamente com `make restore-test` (`RTO = 8 s` medido). Nunca execute `down -v` sem autorização explícita. |
