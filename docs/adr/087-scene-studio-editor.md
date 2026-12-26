# ADR 087 — Scene Studio: Editor Profissional de Layouts 3D com Versionamento e Aprovação (Onda 3D-05)

- **Data:** 2026-12-26
- **Status:** Aceito
- **Requisitos cobertos:** `EDT-01`–`EDT-08`, `PROD-04`, `INT-03`, `INT-07`, `E3D-03`, `E3D-04`, `DT-S10`

## Contexto

O contrato `EDT-01`–`08` exige um editor industrial completo integrado ao Atlas: biblioteca pesquisável de assets, árvore hierárquica com reparenting sem ciclos, gizmos de transformação (`translate` / `rotate` / `scale`), snap linear/angular, alinhamento, distribuição, inputs numéricos com lock por eixo, edição de zonas/colisores/grafo navegável/vínculos, histórico reversível Command Pattern com ≥50 níveis de undo/redo, autosave de draft com concorrência otimista (`expectedRevision`), validador independente client + server (`TwinLayoutValidator`), workflow `DRAFT → VALIDATED → PENDING_APPROVAL → PUBLISHED → ARCHIVED` com separação de funções, exportação/importação versionada JSON e geração de cenário isolado.

## Decisão

1. **Command History reversível (`apps/web/src/features/twin/editor/history.ts`)**:
   - Padrão Command imutável com pilha `undoStack` e `redoStack` suportando capacidade ≥100 comandos (requisito mínimo: 50), agrupamento de gestos de drag (`coalesceKey`), transações atômicas de múltiplas mudanças (ex.: alinhamento/distribuição/duplicação em lote) e detecção de estado `dirty`.
   - Invariante testada em Vitest: aplicar N=60 comandos e executar 60 `undo` restaura exatamente o estado inicial; 60 `redo` restaura exatamente o estado final.

2. **Operações de cena puras e prevenção de ciclos (`editorModel.ts`)**:
   - `reparentEntity` verifica aciclicidade na cadeia de ancestrais e preserva pose global via `worldToLocalPose` quando solicitado (`EDT-02`).
   - `alignEntities` (minX/centerX/maxX/minZ/centerZ/maxZ) e `distributeEntities` (eixo X ou Z), `snapValue`, bloqueio por eixo (`axisLock`), e proteção dimensional para entidades operacionais (escala livre só altera `bboxM` em entidades decorativas ou variantes explícitas).
   - Edição completa de `zones` (`WORK_ZONE`, `INTERDICTED`, `SAFETY_EXCLUSION`, `STAGING`) e `navGraph` (`nodes` + `edges` com largura/velocidade/capacidade).

3. **Integração real com Core `/api/v1/twin/layouts` (`SceneStudio.tsx`)**:
   - Modo `EDIT`, `PREVIEW` e `SIMULATION` explicitamente separados; rascunhos salvos com `PUT /api/v1/twin/layouts/{id}` + `expectedRevision`.
   - Conflito HTTP `409` nunca sobrescreve silenciosamente: exibe banner com ações **Recarregar revisão atual** ou **Duplicar como novo rascunho**.
   - Validação local imediata via `TwinWorkerClient` + validação autoritativa server-side via `POST /validate`, `POST /submit`, `POST /approve` (separação de funções), `POST /publish`, `GET /export` (JSON versionado sanitizado) e `POST /to-scenario`.
   - Alternativa 100% acessível via tabela/formulário numérico e planta 2D sem exigir GPU ou clique 3D.
