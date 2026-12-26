# Contrato de Cenas e Eventos — `TwinSnapshotV2` (`INT-01`–`INT-08`)

## 1. Convenção de coordenadas (`INT-05`)

- **Sistema global (macro / Network World):** WGS84 `(lon, lat)` em graus decimais, altitude em metros.
- **Sistema local de site (micro):** frame métrico **ENU adaptado para Three.js** (mão direita):
  - `X`: Leste (metros)
  - `Y`: Vertical / cima (metros; piso operacional em `Y = 0`)
  - `Z`: Sul (metros; `+Z` aponta para frente/sul na planta, coerente com `FactoryScene`, `WarehouseScene` e `PortScene`)
- **Conversão WGS84 ↔ Local (`coordinates.ts`):** projeção equiretangular tangente local centrada na origem `(originLat, originLon)` do site (`R_earth = 6_378_137 m`), com **origin rebasing** por chunk no mundo macro para evitar perda de precisão `float32` em distâncias regionais (>10 km).
- **Rotações:** quaternions normalizados `[qx, qy, qz, qw]` com `|‖q‖ - 1| < 1e-6`.
- **Packing (ALG-05):** mantido em milímetros (`mm`) e gramas (`g`) inteiros no solver e no validador Core; convertido para metros (`÷ 1000`) e quilogramas (`÷ 1000`) apenas na projeção visual.

## 2. Schema `TwinSnapshotV2`

```ts
export type TwinContext = "OPERATIONAL" | "SIMULATION" | "EDITOR_DRAFT";
export type Provenance = "OBSERVED" | "SIMULATED" | "ESTIMATED" | "STATIC";
export type EntityClassification = "OPERATIONAL" | "DECORATIVE";

export interface TwinSnapshotV2 {
  schemaVersion: 2;
  sceneId: string;
  tenantId: string;
  siteId: string;
  sceneType: "WORLD" | "FACTORY" | "WAREHOUSE" | "CARGO" | "PORT" | "RAIL" | "DATACENTER" | "CUSTOM";
  context: TwinContext;
  sceneRevision: number;
  layoutVersion: string;
  cursor: string;
  logicalTimeMs: number;
  runId?: string;
  coordinateFrameId: string;
  assetManifestVersion: string;
  entities: SceneEntity[];
}
```

## 3. Fluxo de eventos e reconciliação (`INT-02`, `INT-03`, `INT-04`)

- Streaming autenticado via SSE (`/api/v1/twin/.../stream`, token no cabeçalho `Authorization`, **nunca em URL**).
- Cada evento carrega `eventId`, `tenantId`, `siteId`, `aggregateId`, `sequence`, `cursor`, `schemaVersion`, `context`, `logicalTimeMs`, `layoutVersion`, `assetManifestVersion`, `correlationId` e `cause`.
- O contador da V70 pertence à organização e à unidade. A revisão específica de um domínio pode permanecer igual mesmo quando o cursor muda.
- O primeiro snapshot define a posição de partida do SSE. Cada reconexão usa `Last-Event-ID` com o último cursor aplicado, inclusive zero.
- Eventos já aplicados são ignorados. Tanto o avanço contíguo quanto uma lacuna invalidam a leitura. A implementação atual obtém o snapshot completo, sem deltas incrementais.
- Enquanto houver invalidação pendente a cena fica `STALE`. Só após validar escopo, versão do contrato, sequência mínima e entidades é que a projeção substitui o estado anterior. Seleção é mantida para IDs presentes na mesma cena. Revogação limpa a cena. Ver [ADR 091](../adr/091-twin-projection-clock.md).
- Estados locais de ação (`preview`, `pending`, `confirmed`, `rejected`) nunca são promovidos a estado operacional sem confirmação do Core.

## 4. Compatibilidade v1

- Endpoints v1 (`/api/v1/manufacturing/scene`, `/api/v1/port/twin`, etc.) permanecem intactos para regressão zero.
- O adaptador `fromV1FactorySnapshot` / `TwinSceneController` converte e projeta o mesmo estado do Core para `TwinSnapshotV2`, garantindo igualdade verificável por ID entre tabela, API e cena 3D.

## 5. Repetição de comandos de rascunho

As rotas POST de criação e PUT de edição aceitam Idempotency-Key em formato UUID. O cliente envia uma chave por comando e reutiliza a mesma na tentativa seguinte sem alteração do corpo, da rota ou da organização. A revisão esperada é obrigatória na edição. Uma chave de edição já usada com outro corpo ou layout retorna 409. Se o estado tiver avançado após o primeiro salvamento, é necessário recarregar o layout. Ver [ADR 093](../adr/093-twin-draft-retry.md). Esta regra ainda exige extensão às ações de ciclo de vida.
