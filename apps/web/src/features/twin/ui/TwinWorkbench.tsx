import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Box,
  Eye,
  Focus,
  Layers,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Scan,
} from "lucide-react";
import { api } from "../../../session";
import type { Membership } from "../../../Jobs";
import { bindTwinHotkeys } from "../engine/camera/controller";
import {
  detectRendererCapabilities,
  type GraphicsProfile,
} from "../engine/renderer/adapter";
import type { SceneEntityV2 } from "../engine/scene/contract";
import { useTwinStore } from "../engine/scene/store";
import { connectTwinStream } from "../engine/stream/sseClient";
import { AssetLibrary } from "../assets/AssetLibrary";
import { entityColor, TwinFallback2D } from "./TwinFallback2D";
import { TwinViewport } from "./TwinViewport";
import "./twinWorkbench.css";

const PhysicsLab = lazy(() => import("./PhysicsLab"));
const MechanismViewer = lazy(() => import("./MechanismViewer"));
const SceneStudio = lazy(() => import("../editor/SceneStudio"));
const NetworkWorld3D = lazy(() => import("../world/NetworkWorld3D"));
const SmartFactory3D = lazy(() => import("../factory/SmartFactory3D"));
const RobotizedWarehouse3D = lazy(
  () => import("../warehouse/RobotizedWarehouse3D"),
);
const CargoEngineering3D = lazy(() => import("../cargo/CargoEngineering3D"));
const PortTerminal3D = lazy(() => import("../port/PortTerminal3D"));
const RailYard3D = lazy(() => import("../rail/RailYard3D"));
const DataCenter3D = lazy(() => import("../datacenter/DataCenter3D"));
const MultiAgentTrafficLab = lazy(
  () => import("../navigation/MultiAgentTrafficLab"),
);
const SimulationTheater3D = lazy(
  () => import("../theater/SimulationTheater3D"),
);

type WorkbenchTab =
  | "scene"
  | "world"
  | "factory"
  | "warehouse"
  | "cargo"
  | "port"
  | "rail"
  | "datacenter"
  | "nav"
  | "theater"
  | "assets"
  | "physics"
  | "mechanisms"
  | "editor";

interface TwinSiteView {
  id: string;
  code: string;
  name: string;
  kind: string;
  latitude: number;
  longitude: number;
  zone: string;
  active: boolean;
  publishedLayoutVersion: string | null;
  publishedRevision: number;
}

const PROVENANCE_LABEL: Record<string, string> = {
  OBSERVED: "Observado (Core)",
  SIMULATED: "Simulado",
  ESTIMATED: "Estimado",
  STATIC: "Estático (Layout)",
};

const FRESHNESS_TONE: Record<string, "live" | "warn" | "bad" | "accent"> = {
  LIVE: "live",
  RECONNECTING: "warn",
  STALE: "warn",
  OFFLINE: "bad",
  NA: "accent",
};

export default function TwinWorkbench({ member }: { member: Membership }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [caps] = useState(detectRendererCapabilities);
  const [profile, setProfile] = useState<GraphicsProfile>(
    caps.recommendedProfile,
  );
  const [force2D, setForce2D] = useState(!caps.webgl2);
  const [contextLost, setContextLost] = useState(false);
  const [treeCollapsed, setTreeCollapsed] = useState(false);
  const [selectedSiteId, setSelectedSiteId] = useState("");
  const [sceneTypeOverride, setSceneTypeOverride] = useState("");
  const [activeTab, setActiveTab] = useState<WorkbenchTab>("scene");
  const [drillContext, setDrillContext] = useState<{
    siteId?: string;
    logicalTimeMs?: number;
    orderRef?: string;
  }>({ orderRef: "KIT-A" });

  const store = useTwinStore();
  const {
    applySnapshot,
    applyEvent,
    select,
    toggleSelect,
    clearSelection,
    setHovered,
    setSearchQuery,
    toggleLayer,
    setClipY,
    requestCamera,
    setFreshness,
    resetScope,
  } = store;

  // Reset normalized store cleanly whenever organization changes (INT-06, SEC3D-01)
  useEffect(() => {
    setSelectedSiteId("");
    setSceneTypeOverride("");
  }, [member.tenantId]);

  const client = useQueryClient();
  const sitesKey = useMemo(
    () => ["twin", member.tenantId, member.version, "sites"],
    [member.tenantId, member.version],
  );
  const sitesQuery = useQuery({
    queryKey: sitesKey,
    queryFn: () => api<TwinSiteView[]>("twin/sites", member.tenantId),
  });

  const activeSite = useMemo(() => {
    const list = sitesQuery.data ?? [];
    if (list.length === 0) return null;
    return (
      list.find((s) => s.id === selectedSiteId) ??
      list.find((s) => s.code === "FAB-01") ??
      list.find((s) => s.code === "CD-01") ??
      list.find((s) => s.code === "PORT-01") ??
      list.find((s) => s.kind === "FACTORY") ??
      list[0] ??
      null
    );
  }, [sitesQuery.data, selectedSiteId]);

  const [reload, refresh] = useState(0);
  const siteId = activeSite?.id;
  useLayoutEffect(() => {
    resetScope();
    return resetScope;
  }, [member.tenantId, siteId, sceneTypeOverride, resetScope]);

  useEffect(() => {
    if (!siteId) return;
    return connectTwinStream({
      siteId,
      tenantId: member.tenantId,
      sceneType: sceneTypeOverride,
      onEvent: applyEvent,
      onSnapshot: applySnapshot,
      onStatus: setFreshness,
      onRevoked: () => {
        resetScope();
        setActiveTab("scene");
        setSelectedSiteId("");
        setSceneTypeOverride("");
        setDrillContext({});
        void client.cancelQueries({ queryKey: sitesKey });
        client.setQueryData<TwinSiteView[]>(sitesKey, []);
        void client.invalidateQueries({ queryKey: ["memberships"] });
      },
    });
  }, [
    siteId,
    member.tenantId,
    sceneTypeOverride,
    applyEvent,
    applySnapshot,
    setFreshness,
    resetScope,
    client,
    sitesKey,
    reload,
  ]);

  // Keyboard shortcuts (UX3D-02, UX3D-04)
  useEffect(() => {
    return bindTwinHotkeys(containerRef.current, {
      onPreset(preset) {
        if (preset === "focus") {
          const primary = store.selectedIds[0]
            ? store.entitiesById[store.selectedIds[0]]
            : undefined;
          if (primary) requestCamera("focus", primary.pose.positionM);
        } else {
          requestCamera(preset);
        }
      },
      onClearSelection: clearSelection,
      onToggle2D: () => setForce2D((v) => !v),
    });
  }, [store.selectedIds, store.entitiesById, requestCamera, clearSelection]);

  const allEntities = useMemo(
    () =>
      store.entityOrder
        .map((id) => store.entitiesById[id])
        .filter((e): e is SceneEntityV2 => !!e),
    [store.entityOrder, store.entitiesById],
  );

  const assetLayers = useMemo(
    () => Array.from(new Set(allEntities.map((e) => e.assetRef))).sort(),
    [allEntities],
  );

  const visibleEntities = useMemo(() => {
    const q = store.searchQuery.trim().toLowerCase();
    return allEntities.filter((e) => {
      if (store.hiddenLayers[e.assetRef]) return false;
      if (!q) return true;
      const code = String(e.metadata?.code ?? "").toLowerCase();
      return (
        e.id.toLowerCase().includes(q) ||
        code.includes(q) ||
        e.assetRef.toLowerCase().includes(q) ||
        e.state.toLowerCase().includes(q)
      );
    });
  }, [allEntities, store.hiddenLayers, store.searchQuery]);

  const primaryEntity = useMemo(() => {
    const primaryId = store.selectedIds[0];
    return primaryId ? (store.entitiesById[primaryId] ?? null) : null;
  }, [store.selectedIds, store.entitiesById]);

  const use3D =
    !force2D && !contextLost && profile !== "fallback" && caps.webgl2;
  const fallbackReason = !caps.webgl2
    ? "WebGL2 indisponível neste navegador. A planta 2D e a tabela exibem o mesmo snapshot do Core."
    : contextLost
      ? "Contexto WebGL perdido. Modo 2D seguro ativado; clique em 'Tentar 3D' para recuperar."
      : profile === "fallback" || force2D
        ? "Modo planta 2D selecionado. Mesma revisão, entidades e seleção do gêmeo 3D."
        : undefined;

  return (
    <div ref={containerRef} className="twin-wb" data-testid="twin-workbench">
      <header className="twin-wb-bar">
        <div>
          <p className="eyebrow">Atlas Digital Twin Engine · TwinSnapshotV2</p>
          <h1>Workbench 3D Unificado</h1>
        </div>
        <div
          className="twin-tabs"
          role="tablist"
          aria-label="Módulos do Workbench 3D"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "scene"}
            onClick={() => setActiveTab("scene")}
          >
            Cena Operacional
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "world"}
            onClick={() => setActiveTab("world")}
          >
            Network World
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "factory"}
            onClick={() => setActiveTab("factory")}
          >
            Smart Factory
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "warehouse"}
            onClick={() => setActiveTab("warehouse")}
          >
            Armazém 3D
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "cargo"}
            onClick={() => setActiveTab("cargo")}
          >
            Cargo 3D
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "port"}
            onClick={() => setActiveTab("port")}
          >
            Porto 3D
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "rail"}
            onClick={() => setActiveTab("rail")}
          >
            Ferrovia 3D
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "datacenter"}
            onClick={() => setActiveTab("datacenter")}
          >
            Data Center 3D
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "nav"}
            onClick={() => setActiveTab("nav")}
          >
            Navegação & 1k Agentes
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "theater"}
            onClick={() => setActiveTab("theater")}
          >
            Simulation Theater 3D
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "assets"}
            onClick={() => setActiveTab("assets")}
          >
            Biblioteca 3D (40 Famílias)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "physics"}
            onClick={() => setActiveTab("physics")}
          >
            Laboratório Físico
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "mechanisms"}
            onClick={() => setActiveTab("mechanisms")}
          >
            Mecanismos & IK
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "editor"}
            onClick={() => setActiveTab("editor")}
          >
            Scene Studio
          </button>
        </div>
        {activeTab === "scene" ? (
          <div className="twin-wb-badges">
            <span
              className="twin-pill"
              data-tone={FRESHNESS_TONE[store.freshness] ?? "accent"}
              data-testid="twin-freshness"
            >
              {store.freshness}
            </span>
            <span className="twin-pill" data-tone="accent">
              {store.context}
            </span>
            <span className="twin-pill" data-testid="twin-revision">
              Rev. {store.sceneRevision} · {store.layoutVersion || "—"}
            </span>
            <span className="twin-pill" title={caps.rendererLabel}>
              {use3D ? `WebGL2 (${profile.toUpperCase()})` : "Fallback 2D"}
            </span>
          </div>
        ) : (
          <span data-testid="twin-mode" className="twin-pill" data-tone="warn">
            {activeTab === "editor"
              ? "Editor · Rascunhos e versões"
              : activeTab === "assets"
                ? "Catálogo local"
                : activeTab === "datacenter"
                  ? "Laboratório · Métricas observadas e sintéticas"
                  : activeTab === "rail"
                    ? "Laboratório · Operação ferroviária"
                    : "Simulação de laboratório"}
          </span>
        )}
      </header>

      {activeTab === "world" ? (
        <Suspense fallback={<p role="status">Carregando Network World 3D…</p>}>
          <NetworkWorld3D
            member={member}
            initialContext={drillContext}
            onDrillIn={(ctx) => {
              setDrillContext({
                siteId: ctx.siteId,
                logicalTimeMs: ctx.logicalTimeMs,
                orderRef: ctx.orderRef,
              });
              if (ctx.targetEnv !== "rail") setSelectedSiteId(ctx.siteId);
              setActiveTab(ctx.targetEnv);
            }}
          />
        </Suspense>
      ) : activeTab === "factory" ? (
        <Suspense fallback={<p role="status">Carregando Smart Factory 3D…</p>}>
          <SmartFactory3D
            member={member}
            siteId={activeSite?.id ?? null}
            orderRef={drillContext.orderRef ?? "KIT-A"}
            onBackToWorld={() => setActiveTab("world")}
          />
        </Suspense>
      ) : activeTab === "warehouse" ? (
        <Suspense
          fallback={<p role="status">Carregando Armazém Robotizado 3D…</p>}
        >
          <RobotizedWarehouse3D
            member={member}
            siteId={activeSite?.id ?? null}
            onBackToWorld={() => setActiveTab("world")}
          />
        </Suspense>
      ) : activeTab === "cargo" ? (
        <Suspense
          fallback={<p role="status">Carregando Engenharia de Carga 3D…</p>}
        >
          <CargoEngineering3D />
        </Suspense>
      ) : activeTab === "port" ? (
        <Suspense
          fallback={<p role="status">Carregando Terminal Portuário 3D…</p>}
        >
          <PortTerminal3D
            member={member}
            siteId={activeSite?.id ?? null}
            onBackToWorld={() => setActiveTab("world")}
          />
        </Suspense>
      ) : activeTab === "rail" ? (
        <Suspense
          fallback={<p role="status">Carregando Pátio Ferroviário 3D…</p>}
        >
          <RailYard3D
            member={member}
            onBackToWorld={() => setActiveTab("world")}
          />
        </Suspense>
      ) : activeTab === "datacenter" ? (
        <Suspense fallback={<p role="status">Carregando Data Center 3D…</p>}>
          <DataCenter3D member={member} />
        </Suspense>
      ) : activeTab === "nav" ? (
        <Suspense
          fallback={<p role="status">Carregando Navegação Multiagente…</p>}
        >
          <MultiAgentTrafficLab />
        </Suspense>
      ) : activeTab === "theater" ? (
        <Suspense
          fallback={<p role="status">Carregando Simulation Theater 3D…</p>}
        >
          <SimulationTheater3D key={member.tenantId} member={member} />
        </Suspense>
      ) : activeTab === "assets" ? (
        <AssetLibrary />
      ) : activeTab === "physics" ? (
        <Suspense fallback={<p role="status">Carregando Rapier 3D WASM…</p>}>
          <PhysicsLab />
        </Suspense>
      ) : activeTab === "mechanisms" ? (
        <Suspense
          fallback={<p role="status">Carregando Viewer de Mecanismos…</p>}
        >
          <MechanismViewer />
        </Suspense>
      ) : activeTab === "editor" ? (
        <Suspense fallback={<p role="status">Carregando Scene Studio…</p>}>
          <SceneStudio member={member} siteId={activeSite?.id ?? null} />
        </Suspense>
      ) : (
        <>
          <div className="twin-wb-bar">
            <div className="flex flex-wrap gap-3 items-center">
              <label>
                Unidade / Site
                <select
                  aria-label="Unidade do gêmeo 3D"
                  value={activeSite?.id ?? ""}
                  onChange={(e) => {
                    setSelectedSiteId(e.target.value);
                    setSceneTypeOverride("");
                  }}
                >
                  {(sitesQuery.data ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} · {s.name} ({s.kind})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Visão da cena
                <select
                  aria-label="Tipo de cena"
                  value={sceneTypeOverride}
                  onChange={(e) => setSceneTypeOverride(e.target.value)}
                >
                  <option value="">Padrão do site ({store.sceneType})</option>
                  <option value="FACTORY">Fábrica (FACTORY)</option>
                  <option value="WAREHOUSE">Armazém (WAREHOUSE)</option>
                  <option value="PORT">Porto (PORT)</option>
                  <option value="RAIL">Ferrovia (RAIL)</option>
                  <option value="DATACENTER">Data Center (DATACENTER)</option>
                </select>
              </label>
              <label>
                Perfil gráfico
                <select
                  aria-label="Perfil gráfico do motor 3D"
                  value={profile}
                  onChange={(e) => {
                    const next = e.target.value as GraphicsProfile;
                    setProfile(next);
                    setForce2D(next === "fallback");
                    if (next !== "fallback") setContextLost(false);
                  }}
                >
                  <option value="low">Baixo (LOW)</option>
                  <option value="medium">Médio (MEDIUM)</option>
                  <option value="high">Alto (HIGH)</option>
                  <option value="fallback">Fallback 2D</option>
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              <button
                type="button"
                onClick={() => {
                  if (!siteId || sitesQuery.isError) void sitesQuery.refetch();
                  else refresh((n) => n + 1);
                }}
                disabled={
                  sitesQuery.isFetching ||
                  (!!siteId && store.freshness === "RECONNECTING")
                }
              >
                <RefreshCw size={15} />
                Sincronizar
              </button>
              <button
                type="button"
                aria-pressed={force2D}
                onClick={() => {
                  setForce2D((v) => !v);
                  setContextLost(false);
                }}
              >
                <Eye size={15} />
                {force2D ? "Voltar ao 3D" : "Planta 2D"}
              </button>
            </div>
          </div>

          {!siteId && sitesQuery.isSuccess && !sitesQuery.isFetching && (
            <p role="status">
              Nenhuma unidade disponível. Sincronize para consultar suas
              permissões.
            </p>
          )}
          {(sitesQuery.isError ||
            store.freshness === "OFFLINE" ||
            store.freshness === "STALE") && (
            <p role="alert">
              {sitesQuery.error?.message ??
                (store.freshness === "OFFLINE"
                  ? "Acesso à unidade interrompido."
                  : "Dados desatualizados. Tentando sincronizar…")}
            </p>
          )}

          <div
            className="twin-wb-grid"
            data-tree-collapsed={treeCollapsed ? "true" : "false"}
          >
            {!treeCollapsed && (
              <aside className="twin-panel" aria-label="Árvore de entidades">
                <div className="flex items-center justify-between gap-2">
                  <strong>Entidades ({visibleEntities.length})</strong>
                  <button
                    type="button"
                    aria-label="Recolher árvore"
                    onClick={() => setTreeCollapsed(true)}
                  >
                    <PanelLeftClose size={15} />
                  </button>
                </div>
                <input
                  type="search"
                  aria-label="Buscar entidade por ID, código ou estado"
                  placeholder="Buscar ID, código ou estado…"
                  value={store.searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {assetLayers.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {assetLayers.map((layer) => {
                      const hidden = !!store.hiddenLayers[layer];
                      return (
                        <button
                          key={layer}
                          type="button"
                          className="twin-pill"
                          aria-pressed={!hidden}
                          onClick={() => toggleLayer(layer)}
                        >
                          <Layers size={12} />
                          {layer}
                        </button>
                      );
                    })}
                  </div>
                )}
                <ul className="twin-tree-list">
                  {visibleEntities.map((ent) => {
                    const isSel = store.selectedIds.includes(ent.id);
                    const code = String(
                      ent.metadata?.code ?? ent.id.slice(0, 8),
                    );
                    return (
                      <li key={ent.id}>
                        <button
                          type="button"
                          className="twin-tree-item"
                          aria-pressed={isSel}
                          onClick={(ev) =>
                            ev.shiftKey ? toggleSelect(ent.id) : select(ent.id)
                          }
                        >
                          <span className="flex items-center gap-2">
                            <span
                              className="twin-dot"
                              style={{ background: entityColor(ent.state) }}
                            />
                            <span>{code}</span>
                          </span>
                          <small>{ent.state}</small>
                        </button>
                      </li>
                    );
                  })}
                  {visibleEntities.length === 0 && (
                    <li>
                      <small>Nenhuma entidade nesta cena ou filtro.</small>
                    </li>
                  )}
                </ul>
              </aside>
            )}

            <section className="twin-viewport-shell" aria-label="Viewport 3D">
              <div className="twin-toolbar">
                {treeCollapsed && (
                  <button
                    type="button"
                    aria-label="Expandir árvore"
                    onClick={() => setTreeCollapsed(false)}
                  >
                    <PanelLeftOpen size={15} />
                  </button>
                )}
                <button
                  type="button"
                  title="Isométrica (1 / H)"
                  onClick={() => requestCamera("iso")}
                >
                  <Box size={15} /> Iso
                </button>
                <button
                  type="button"
                  title="Superior (2)"
                  onClick={() => requestCamera("top")}
                >
                  <Scan size={15} /> Topo
                </button>
                <button
                  type="button"
                  title="Frontal (3)"
                  onClick={() => requestCamera("front")}
                >
                  Frente
                </button>
                <button
                  type="button"
                  title="Lateral (4)"
                  onClick={() => requestCamera("side")}
                >
                  Lateral
                </button>
                <button
                  type="button"
                  title="Focar seleção (F)"
                  disabled={!primaryEntity}
                  onClick={() =>
                    primaryEntity &&
                    requestCamera("focus", primaryEntity.pose.positionM)
                  }
                >
                  <Focus size={15} /> Focar
                </button>
                <button
                  type="button"
                  title="Aproximar (+)"
                  onClick={() => requestCamera("in")}
                >
                  <Plus size={15} />
                </button>
                <button
                  type="button"
                  title="Afastar (-)"
                  onClick={() => requestCamera("out")}
                >
                  <Minus size={15} />
                </button>
                <label className="flex items-center gap-2 ml-auto text-xs">
                  Corte Y (m)
                  <input
                    type="range"
                    min={1}
                    max={Math.max(12, Math.ceil(store.boundsM.heightM))}
                    step={0.5}
                    value={store.clipY ?? Math.ceil(store.boundsM.heightM)}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setClipY(v >= store.boundsM.heightM ? null : v);
                    }}
                  />
                </label>
                {contextLost && caps.webgl2 && (
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      setContextLost(false);
                      setForce2D(false);
                    }}
                  >
                    Tentar 3D
                  </button>
                )}
              </div>

              {use3D ? (
                <TwinViewport
                  bounds={store.boundsM}
                  entities={visibleEntities}
                  selectedIds={store.selectedIds}
                  hoveredId={store.hoveredId}
                  clipY={store.clipY}
                  profile={profile}
                  cameraPreset={store.cameraPreset}
                  cameraTarget={store.cameraTarget}
                  cameraRequestSeq={store.cameraRequestSeq}
                  onSelect={(id, additive) =>
                    additive ? toggleSelect(id) : select(id)
                  }
                  onHover={setHovered}
                  onContextLost={() => setContextLost(true)}
                />
              ) : (
                <TwinFallback2D
                  bounds={store.boundsM}
                  entities={visibleEntities}
                  selectedIds={store.selectedIds}
                  onSelect={(id) => select(id)}
                  reason={fallbackReason}
                />
              )}

              <div className="twin-shortcuts">
                <span>
                  Atalhos: 1/H Iso · 2 Topo · 3 Frente · 4 Lateral · F Focar · P
                  Planta 2D · Esc Limpar
                </span>
                <span>
                  Frame: {store.sceneId ?? "—"} · Manifest:{" "}
                  {store.assetManifestVersion}
                </span>
              </div>
            </section>

            <aside className="twin-panel" aria-label="Inspetor de entidade">
              <strong>Inspetor</strong>
              {!primaryEntity ? (
                <p className="text-sm">
                  Selecione uma entidade na cena, árvore ou tabela para
                  inspecionar seu vínculo operacional e estado.
                </p>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h3>
                      {String(
                        primaryEntity.metadata?.code ??
                          primaryEntity.id.slice(0, 12),
                      )}
                    </h3>
                    <span className="twin-pill" data-tone="accent">
                      {primaryEntity.state}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <span className="twin-pill" data-tone="live">
                      {PROVENANCE_LABEL[primaryEntity.provenance] ??
                        primaryEntity.provenance}
                    </span>
                    <span className="twin-pill">
                      {primaryEntity.classification}
                    </span>
                  </div>
                  <dl className="twin-kv">
                    <dt>ID</dt>
                    <dd data-testid="inspector-entity-id">
                      {primaryEntity.id}
                    </dd>
                    <dt>Asset</dt>
                    <dd>
                      {primaryEntity.assetRef}@{primaryEntity.assetVersion}
                    </dd>
                    <dt>Vínculo</dt>
                    <dd>
                      {primaryEntity.domainRef
                        ? `${primaryEntity.domainRef.type} · ${primaryEntity.domainRef.id}`
                        : "Sem vínculo operacional (decorativo/rascunho)"}
                    </dd>
                    <dt>Posição (m)</dt>
                    <dd>
                      {primaryEntity.pose.positionM
                        .map((n) => n.toFixed(2))
                        .join(" / ")}
                    </dd>
                    <dt>Dimensões (m)</dt>
                    <dd>
                      {primaryEntity.bboxM.map((n) => n.toFixed(2)).join(" × ")}
                    </dd>
                    <dt>Revisão</dt>
                    <dd>{primaryEntity.entityRevision}</dd>
                    {Object.entries(primaryEntity.metadata ?? {}).map(
                      ([k, v]) => (
                        <div key={k} style={{ display: "contents" }}>
                          <dt>{k}</dt>
                          <dd>
                            {v === null || v === undefined ? "N/A" : String(v)}
                          </dd>
                        </div>
                      ),
                    )}
                  </dl>
                </>
              )}
            </aside>
          </div>

          <section
            className="twin-panel"
            aria-label="Tabela sincronizada da cena"
          >
            <div className="flex items-center justify-between gap-2">
              <strong>Tabela sincronizada (igualdade cena ↔ Core)</strong>
              <small>
                {visibleEntities.length} registros · Revisão{" "}
                {store.sceneRevision}
              </small>
            </div>
            <div className="overflow-x-auto">
              <table>
                <thead>
                  <tr>
                    <th>Código / ID</th>
                    <th>Asset</th>
                    <th>Estado</th>
                    <th>Classificação</th>
                    <th>Origem</th>
                    <th>Posição (X, Y, Z m)</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleEntities.map((ent) => {
                    const isSel = store.selectedIds.includes(ent.id);
                    return (
                      <tr key={ent.id} className={isSel ? "selected" : ""}>
                        <td>
                          <button
                            type="button"
                            className="link"
                            aria-pressed={isSel}
                            onClick={() => select(ent.id)}
                          >
                            {String(ent.metadata?.code ?? ent.id.slice(0, 12))}
                          </button>
                        </td>
                        <td>{ent.assetRef}</td>
                        <td>{ent.state}</td>
                        <td>{ent.classification}</td>
                        <td>{ent.provenance}</td>
                        <td>
                          {ent.pose.positionM
                            .map((n) => n.toFixed(2))
                            .join(", ")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
