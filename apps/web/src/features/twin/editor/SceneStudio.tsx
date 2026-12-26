import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Line, OrbitControls, TransformControls } from "@react-three/drei";
import { Group, Object3D } from "three";
import {
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FilePlus2,
  FlaskConical,
  Plus,
  Redo2,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  Undo2,
  Upload,
} from "lucide-react";
import { apiRequest } from "../../../session";
import type { Membership } from "../../../Jobs";
import {
  StudioEnvironment,
  useIndustrialFloorTexture,
} from "../engine/renderer/StudioEnvironment";
import { GlbEntityMesh } from "../assets/GlbEntityMesh";
import { loadAssetCatalog, type AssetFamilyEntry } from "../assets/registry";
import { TwinWorkerClient } from "../engine/workers/client";
import type { SceneEntityV2 } from "../engine/scene/contract";
import { TwinFallback2D } from "../ui/TwinFallback2D";
import { CommandHistory } from "./history";
import {
  alignEntities,
  createTemplateDoc,
  distributeEntities,
  entityYawDeg,
  makeEntity,
  parseImportedSceneJson,
  reparentEntity,
  transformEntity,
  type AxisLock,
  type EditorEntity,
  type EditorSceneDoc,
} from "./editorModel";

interface ServerLayoutSummary {
  id: string;
  siteId: string | null;
  sceneType: EditorSceneDoc["sceneType"];
  name: string;
  layoutVersion: string;
  revision: number;
  state: string;
  checksum: string;
  entityCount: number;
  valid: boolean;
}

interface ServerValidationIssue {
  severity: string;
  code: string;
  entityId: string | null;
  message: string;
}

interface ServerLayoutDetail extends ServerLayoutSummary {
  boundsM: EditorSceneDoc["boundsM"];
  entities: EditorEntity[];
  zones: EditorSceneDoc["zones"];
  navGraph: EditorSceneDoc["navGraph"];
  validationReport: {
    valid: boolean;
    hardViolations: ServerValidationIssue[];
    warnings: ServerValidationIssue[];
  };
  approvedBy: string | null;
}

type StudioMode = "EDIT" | "PREVIEW" | "SIMULATION";

function GizmoHandle({
  entity,
  mode,
  space,
  onCommit,
}: {
  entity: EditorEntity;
  mode: "translate" | "rotate";
  space: "world" | "local";
  onCommit: (pos: [number, number, number], yawDeg: number) => void;
}) {
  const proxyRef = useRef<Group>(null);

  useEffect(() => {
    const obj = proxyRef.current;
    if (!obj) return;
    obj.position.set(...entity.pose.positionM);
    obj.rotation.set(0, (entityYawDeg(entity) * Math.PI) / 180, 0);
  }, [entity]);

  return (
    <>
      <group ref={proxyRef} />
      {proxyRef.current && (
        <TransformControls
          object={proxyRef.current as Object3D}
          mode={mode}
          space={space}
          onMouseUp={() => {
            const obj = proxyRef.current;
            if (!obj) return;
            onCommit(
              [
                Number(obj.position.x.toFixed(2)),
                Math.max(0, Number(obj.position.y.toFixed(2))),
                Number(obj.position.z.toFixed(2)),
              ],
              Math.round((obj.rotation.y * 180) / Math.PI),
            );
          }}
        />
      )}
    </>
  );
}

/**
 * Professional 3D Industrial Scene Studio (Wave 3D-05, EDT-01..08, PROD-04, E3D-03..04, DT-S10).
 * Persists drafts to Core /api/v1/twin/layouts with optimistic locking, server validation,
 * separation-of-duties approval/publish, >=50-level undo/redo, JSON export/import, and 2D fallback.
 */
export default function SceneStudio({
  member,
  siteId,
}: {
  member: Membership;
  siteId: string | null;
}) {
  const floorTex = useIndustrialFloorTexture("concrete", 12);
  const canEdit = [
    "ADMIN",
    "PLANNER",
    "SUPERVISOR",
    "WAREHOUSE",
    "PORT_OPERATOR",
  ].includes(member.role);
  const canApprove = ["ADMIN", "PLANNER"].includes(member.role);

  const historyRef = useRef(
    new CommandHistory<EditorSceneDoc>(
      createTemplateDoc("industrial-lab"),
      120,
    ),
  );
  const workerRef = useRef<TwinWorkerClient | null>(null);

  const [doc, setDoc] = useState<EditorSceneDoc>(() =>
    historyRef.current.current(),
  );
  const [historyTick, setHistoryTick] = useState(0);
  const [mode, setMode] = useState<StudioMode>("EDIT");
  const [gizmoMode, setGizmoMode] = useState<"translate" | "rotate">(
    "translate",
  );
  const [gizmoSpace, setGizmoSpace] = useState<"world" | "local">("world");
  const [snapLinearM, setSnapLinearM] = useState(0.5);
  const [snapAngleDeg, setSnapAngleDeg] = useState(15);
  const [axisLock, setAxisLock] = useState<AxisLock>({
    x: false,
    y: true,
    z: false,
  });
  const [use2D, setUse2D] = useState(false);

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    doc.entities[0] ? [doc.entities[0].id] : [],
  );
  const [catalog, setCatalog] = useState<AssetFamilyEntry[]>([]);
  const [assetSearch, setAssetSearch] = useState("");

  const [layouts, setLayouts] = useState<ServerLayoutSummary[]>([]);
  const [activeLayoutId, setActiveLayoutId] = useState<string | null>(null);
  const [activeRevision, setActiveRevision] = useState<number>(1);
  const [activeState, setActiveState] = useState<string>("LOCAL_NEW");
  const [serverErrors, setServerErrors] = useState<ServerValidationIssue[]>([]);
  const [previewIssues, setPreviewIssues] = useState<
    Array<{ code: string; entityId: string; message: string }>
  >([]);
  const [conflictBanner, setConflictBanner] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string>(
    "Template industrial carregado (10 entidades, 6+ famílias). Edite e salve no Core.",
  );
  const [importText, setImportText] = useState("");
  const [showImport, setShowImport] = useState(false);

  const refreshLayouts = useCallback(async () => {
    const res = await apiRequest<ServerLayoutSummary[]>(
      "GET",
      "twin/layouts",
      member.tenantId,
    );
    if (res.data) setLayouts(res.data);
  }, [member.tenantId]);

  useEffect(() => {
    void refreshLayouts();
    void loadAssetCatalog()
      .then((c) => setCatalog(c.families))
      .catch(() => {});
    const worker = new TwinWorkerClient(false);
    workerRef.current = worker;
    return () => {
      worker.dispose();
      workerRef.current = null;
    };
  }, [refreshLayouts]);

  // Run responsive spatial worker preview validation on every doc edit
  useEffect(() => {
    const w = workerRef.current;
    if (!w) return;
    void w
      .validateSpatial(
        doc.boundsM,
        doc.entities.map((e) => ({
          id: e.id,
          parentId: e.parentId,
          positionM: e.pose.positionM,
          rotationQuat: e.pose.rotationQuat,
          bboxM: e.bboxM,
          solid: e.solid,
        })),
      )
      .then((r) => {
        if (!r.stale) setPreviewIssues(r.issues);
      })
      .catch(() => {});
  }, [doc]);

  const commit = useCallback(
    (label: string, nextDoc: EditorSceneDoc, coalesceKey?: string) => {
      const saved = historyRef.current.push(label, nextDoc, coalesceKey);
      setDoc(saved);
      setHistoryTick((t) => t + 1);
    },
    [],
  );

  const handleUndo = useCallback(() => {
    const prev = historyRef.current.undo();
    setDoc(prev);
    setHistoryTick((t) => t + 1);
  }, []);

  const handleRedo = useCallback(() => {
    const next = historyRef.current.redo();
    setDoc(next);
    setHistoryTick((t) => t + 1);
  }, []);

  // Keyboard Undo / Redo hotkeys (EDT-04)
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) return;
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z") {
        ev.preventDefault();
        if (ev.shiftKey) handleRedo();
        else handleUndo();
      } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "y") {
        ev.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleUndo, handleRedo]);

  const loadServerLayout = async (id: string) => {
    const res = await apiRequest<ServerLayoutDetail>(
      "GET",
      `twin/layouts/${id}`,
      member.tenantId,
    );
    if (!res.data) {
      setFeedback(`Falha ao abrir layout: ${res.errorText ?? "erro"}`);
      return;
    }
    const d = res.data;
    const loaded: EditorSceneDoc = {
      name: d.name,
      layoutVersion: d.layoutVersion,
      sceneType: d.sceneType,
      boundsM: d.boundsM,
      entities: d.entities,
      zones: d.zones,
      navGraph: d.navGraph,
    };
    historyRef.current.reset(loaded);
    setDoc(loaded);
    setActiveLayoutId(d.id);
    setActiveRevision(d.revision);
    setActiveState(d.state);
    setServerErrors(d.validationReport?.hardViolations ?? []);
    setConflictBanner(null);
    setSelectedIds(d.entities[0] ? [d.entities[0].id] : []);
    setHistoryTick((t) => t + 1);
    setFeedback(
      `Layout '${d.name}' (rev. ${d.revision}, ${d.state}) carregado do Core.`,
    );
  };

  const saveRequest = useRef<{ body: string; key: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const saveDraft = async (copy = false) => {
    if (!canEdit || saving) return;
    const create = !activeLayoutId || copy;
    const path = create ? "twin/layouts" : `twin/layouts/${activeLayoutId}`;
    const payload = {
      name: copy ? `${doc.name} (Cópia)` : doc.name,
      boundsM: doc.boundsM,
      entities: doc.entities,
      zones: doc.zones,
      navGraph: doc.navGraph,
      ...(create
        ? {
            siteId,
            sceneType: doc.sceneType,
            layoutVersion: doc.layoutVersion,
            parentLayoutId: activeLayoutId,
            reason: "Criação de rascunho no Scene Studio",
          }
        : {
            expectedRevision: activeRevision,
            reason: "Atualização de rascunho no Scene Studio",
          }),
    };
    const body = JSON.stringify([member.tenantId, path, payload]);
    if (saveRequest.current?.body !== body) {
      saveRequest.current = { body, key: crypto.randomUUID() };
    }
    setSaving(true);
    setFeedback("Aguardando confirmação do Core…");
    try {
      const res = await apiRequest<ServerLayoutDetail>(
        create ? "POST" : "PUT",
        path,
        member.tenantId,
        payload,
        saveRequest.current.key,
      );
      if (!res.data) {
        if (res.status === 409 && !create) {
          setConflictBanner(
            "Conflito de revisão (HTTP 409). Recarregue a revisão atual ou duplique seu rascunho.",
          );
        }
        setFeedback(`Erro ao salvar: ${res.errorText ?? res.status}`);
        return;
      }
      const saved = res.data;
      saveRequest.current = null;
      if (create && (saved.revision !== 1 || saved.state !== "DRAFT")) {
        setFeedback("O layout já foi alterado. Abra a versão atual no Core.");
        return;
      }
      if (copy) {
        historyRef.current.reset({ ...doc, name: saved.name });
        setDoc(historyRef.current.current());
      } else {
        historyRef.current.markSaved();
      }
      setActiveLayoutId(saved.id);
      setActiveRevision(saved.revision);
      setActiveState(saved.state);
      setServerErrors(saved.validationReport.hardViolations);
      setConflictBanner(null);
      setHistoryTick((t) => t + 1);
      setFeedback(
        create
          ? `Rascunho salvo no Core (ID ${saved.id.slice(0, 8)}, rev. ${saved.revision}).`
          : `Rascunho atualizado no Core (rev. ${saved.revision}).`,
      );
      void refreshLayouts().catch(() =>
        setFeedback("Rascunho salvo. Lista de layouts indisponível."),
      );
    } catch {
      setFeedback(
        "Salvamento sem confirmação. Tente salvar novamente sem alterar o rascunho para repetir a mesma solicitação.",
      );
    } finally {
      setSaving(false);
    }
  };

  const runLifecycleAction = async (
    action: "validate" | "submit" | "approve" | "publish" | "to-scenario",
    reason: string,
  ) => {
    if (!activeLayoutId) {
      setFeedback(
        "Salve o rascunho no Core antes de executar ações de ciclo de vida.",
      );
      return;
    }
    const res = await apiRequest<ServerLayoutDetail & { scenarioId?: string }>(
      "POST",
      `twin/layouts/${activeLayoutId}/${action}`,
      member.tenantId,
      action === "validate" ? undefined : { reason },
    );
    if (!res.data) {
      setFeedback(
        `Ação '${action}' rejeitada (HTTP ${res.status}): ${res.errorText ?? ""}`,
      );
      if (action === "validate") {
        await loadServerLayout(activeLayoutId);
      }
      return;
    }
    if (action === "to-scenario") {
      setFeedback(
        `Cenário isolado criado no Simulation Lab (ID ${res.data.scenarioId?.slice(0, 8)}).`,
      );
      return;
    }
    setActiveState(res.data.state);
    setActiveRevision(res.data.revision);
    setServerErrors(res.data.validationReport?.hardViolations ?? []);
    setFeedback(`Ação '${action}' concluída -> estado ${res.data.state}.`);
    await refreshLayouts();
  };

  const handleExportJson = async () => {
    if (activeLayoutId) {
      const res = await apiRequest<Record<string, unknown>>(
        "GET",
        `twin/layouts/${activeLayoutId}/export`,
        member.tenantId,
      );
      if (res.data) {
        const blob = new Blob([JSON.stringify(res.data, null, 2)], {
          type: "application/json",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${doc.layoutVersion || "layout"}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        setFeedback("JSON versionado exportado diretamente do Core.");
        return;
      }
    }
    const blob = new Blob([JSON.stringify(doc, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${doc.layoutVersion || "draft"}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setFeedback("JSON local do rascunho exportado.");
  };

  const handleImportJson = () => {
    const res = parseImportedSceneJson(importText);
    if (!res.ok) {
      setFeedback(res.error);
      return;
    }
    commit("Importar JSON", res.doc);
    setShowImport(false);
    setImportText("");
    setSelectedIds(res.doc.entities[0] ? [res.doc.entities[0].id] : []);
    setFeedback(`Cena importada (${res.doc.entities.length} entidades).`);
  };

  const insertFamily = (fam: AssetFamilyEntry) => {
    if (mode !== "EDIT") return;
    const count = doc.entities.length + 1;
    const id = `${fam.id.toUpperCase().slice(0, 6)}-${String(count).padStart(2, "0")}`;
    const offsetX = ((count % 5) - 2) * 3.5;
    const offsetZ = (Math.floor(count / 5) % 4) * 3.5 - 4;
    const ent = makeEntity(id, fam.id, [offsetX, 0, offsetZ], fam.bboxM);
    commit(`Inserir ${id}`, { ...doc, entities: [...doc.entities, ent] });
    setSelectedIds([id]);
  };

  const primary = useMemo(
    () => doc.entities.find((e) => e.id === selectedIds[0]) ?? null,
    [doc.entities, selectedIds],
  );

  const filteredCatalog = useMemo(() => {
    const q = assetSearch.trim().toLowerCase();
    if (!q) return catalog.slice(0, 14);
    return catalog
      .filter(
        (c) =>
          c.id.toLowerCase().includes(q) ||
          c.displayName.toLowerCase().includes(q) ||
          c.familyGroup.toLowerCase().includes(q),
      )
      .slice(0, 14);
  }, [catalog, assetSearch]);

  const fallbackEntities: SceneEntityV2[] = useMemo(
    () =>
      doc.entities.map((e) => ({
        id: e.id,
        domainRef: e.domainRef,
        assetRef: e.assetRef,
        assetVersion: e.assetVersion,
        parentId: e.parentId,
        classification: e.classification,
        pose: e.pose,
        bboxM: e.bboxM,
        state: e.state,
        provenance: e.provenance,
        entityRevision: activeRevision,
        metadata: { code: e.id },
      })),
    [doc.entities, activeRevision],
  );

  void historyTick;

  return (
    <div
      className="twin-wb"
      data-testid="scene-studio"
      aria-busy={saving}
      inert={saving}
    >
      <div className="twin-wb-bar">
        <div>
          <h2>Scene Studio · Editor Industrial de Layouts 3D</h2>
          <p className="text-sm">
            Rascunhos isolados com validação independente, undo/redo reversível
            e publicação sob aprovação.
          </p>
        </div>
        <div className="twin-wb-badges">
          <span
            className="twin-pill"
            data-tone="accent"
            data-testid="studio-mode-badge"
          >
            Modo: {mode}
          </span>
          <span className="twin-pill" data-testid="studio-state-badge">
            {activeState} · Rev. {activeRevision}
          </span>
          <span className="twin-pill" data-testid="studio-undo-depth">
            Undo: {historyRef.current.undoDepth()} · Redo:{" "}
            {historyRef.current.redoDepth()}
          </span>
          {historyRef.current.isDirty() && (
            <span className="twin-pill" data-tone="warn">
              Não salvo
            </span>
          )}
        </div>
      </div>

      {/* Mode, Template, Persistence & Workflow Bar */}
      <div className="twin-wb-bar">
        <div className="flex flex-wrap gap-2 items-center">
          {(["EDIT", "PREVIEW", "SIMULATION"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
            >
              {m}
            </button>
          ))}
          <select
            aria-label="Abrir layout salvo no Core"
            value={activeLayoutId ?? ""}
            onChange={(e) => {
              if (e.target.value) void loadServerLayout(e.target.value);
            }}
          >
            <option value="">Layouts no Core ({layouts.length})…</option>
            {layouts.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name} ({l.state} · r{l.revision})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              const tpl = createTemplateDoc(
                "industrial-lab",
                "Planta Lab Nova",
                `lab-${Date.now().toString().slice(-4)}`,
              );
              historyRef.current.reset(tpl);
              setDoc(tpl);
              setActiveLayoutId(null);
              setActiveRevision(1);
              setActiveState("LOCAL_NEW");
              setServerErrors([]);
              setSelectedIds(tpl.entities[0] ? [tpl.entities[0].id] : []);
              setHistoryTick((t) => t + 1);
            }}
          >
            <FilePlus2 size={14} /> Novo Template (10 itens)
          </button>
        </div>

        <div className="flex flex-wrap gap-2 items-center">
          <button
            type="button"
            disabled={!historyRef.current.canUndo()}
            onClick={handleUndo}
            title="Desfazer (Ctrl+Z)"
          >
            <Undo2 size={14} /> Desfazer
          </button>
          <button
            type="button"
            disabled={!historyRef.current.canRedo()}
            onClick={handleRedo}
            title="Refazer (Ctrl+Y)"
          >
            <Redo2 size={14} /> Refazer
          </button>
          {canEdit && (
            <>
              <button
                type="button"
                className="primary"
                onClick={() => void saveDraft()}
              >
                <Save size={14} /> Salvar Rascunho
              </button>
              <button
                type="button"
                onClick={() =>
                  void runLifecycleAction("validate", "Validação server-side")
                }
              >
                <CheckCircle2 size={14} /> Validar Core
              </button>
              <button
                type="button"
                onClick={() =>
                  void runLifecycleAction("submit", "Submeter layout validado")
                }
              >
                <Send size={14} /> Submeter
              </button>
            </>
          )}
          {canApprove && (
            <>
              <button
                type="button"
                onClick={() =>
                  void runLifecycleAction("approve", "Aprovação independente")
                }
              >
                <ShieldCheck size={14} /> Aprovar
              </button>
              <button
                type="button"
                onClick={() =>
                  void runLifecycleAction(
                    "publish",
                    "Publicar versão de layout",
                  )
                }
              >
                Publicar
              </button>
              <button
                type="button"
                onClick={() =>
                  void runLifecycleAction(
                    "to-scenario",
                    "Gerar cenário de simulação isolado",
                  )
                }
              >
                <FlaskConical size={14} /> Criar Cenário
              </button>
            </>
          )}
          <button type="button" onClick={() => void handleExportJson()}>
            <Download size={14} /> Exportar JSON
          </button>
          <button type="button" onClick={() => setShowImport((v) => !v)}>
            <Upload size={14} /> Importar JSON
          </button>
          <button
            type="button"
            aria-pressed={use2D}
            onClick={() => setUse2D((v) => !v)}
          >
            <Eye size={14} /> {use2D ? "3D" : "2D"}
          </button>
        </div>
      </div>

      {conflictBanner && (
        <div
          className="twin-wb-bar"
          role="alert"
          data-testid="studio-conflict-banner"
        >
          <span>{conflictBanner}</span>
          <div className="flex gap-2">
            {activeLayoutId && (
              <button
                type="button"
                onClick={() => void loadServerLayout(activeLayoutId)}
              >
                Recarregar revisão atual
              </button>
            )}
            <button type="button" onClick={() => void saveDraft(true)}>
              Duplicar como novo rascunho
            </button>
          </div>
        </div>
      )}

      {showImport && (
        <div className="twin-panel">
          <strong>Importar JSON Versionado de Cena</strong>
          <textarea
            rows={4}
            aria-label="JSON da cena para importação"
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder='{"name":"Cena Importada","boundsM":{"widthM":40,"depthM":30,"heightM":12},"entities":[]}'
          />
          <div className="flex gap-2">
            <button
              type="button"
              className="primary"
              onClick={handleImportJson}
            >
              Aplicar Importação
            </button>
            <button type="button" onClick={() => setShowImport(false)}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      <p role="status" className="text-sm px-2" data-testid="studio-feedback">
        {feedback}
      </p>

      <div className="twin-wb-grid">
        {/* Left: Hierarchy Tree & Asset Palette */}
        <aside
          className="twin-panel"
          aria-label="Hierarquia e biblioteca do editor"
        >
          <label className="text-xs">
            Nome do layout
            <input
              value={doc.name}
              disabled={mode !== "EDIT"}
              onChange={(e) =>
                commit(
                  "Renomear layout",
                  { ...doc, name: e.target.value },
                  "rename",
                )
              }
            />
          </label>
          <strong>Hierarquia ({doc.entities.length} entidades)</strong>
          <ul className="twin-tree-list" style={{ maxHeight: 210 }}>
            {doc.entities.map((ent) => {
              const sel = selectedIds.includes(ent.id);
              return (
                <li key={ent.id}>
                  <button
                    type="button"
                    className="twin-tree-item"
                    aria-pressed={sel}
                    onClick={(ev) =>
                      setSelectedIds((prev) =>
                        ev.shiftKey
                          ? prev.includes(ent.id)
                            ? prev.filter((x) => x !== ent.id)
                            : [...prev, ent.id]
                          : [ent.id],
                      )
                    }
                  >
                    <span>
                      {ent.parentId ? "↳ " : ""}
                      {ent.id}
                    </span>
                    <small>{ent.assetRef}</small>
                  </button>
                </li>
              );
            })}
          </ul>

          <strong>Inserir Família (40 disponíveis)</strong>
          <input
            type="search"
            aria-label="Buscar asset para inserir"
            placeholder="Filtrar robô, rack, doca…"
            value={assetSearch}
            onChange={(e) => setAssetSearch(e.target.value)}
          />
          <div className="flex flex-col gap-1 max-h-44 overflow-y-auto">
            {filteredCatalog.map((fam) => (
              <button
                key={fam.id}
                type="button"
                disabled={mode !== "EDIT"}
                className="twin-tree-item"
                onClick={() => insertFamily(fam)}
              >
                <span>{fam.displayName}</span>
                <Plus size={13} />
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1 pt-2 border-t border-[var(--edge)]">
            <button
              type="button"
              disabled={mode !== "EDIT"}
              onClick={() => {
                const idx = doc.zones.length + 1;
                commit(`Adicionar Zona ${idx}`, {
                  ...doc,
                  zones: [
                    ...doc.zones,
                    {
                      id: `Z-${idx}`,
                      name: `Zona Interdita ${idx}`,
                      kind: "INTERDICTED",
                      minX: 2,
                      maxX: 6,
                      minZ: 2,
                      maxZ: 6,
                      heightM: 4,
                    },
                  ],
                });
              }}
            >
              + Zona Interdita
            </button>
            <button
              type="button"
              disabled={mode !== "EDIT"}
              onClick={() => {
                const nIdx = doc.navGraph.nodes.length + 1;
                const newId = `N-${nIdx}`;
                const prev = doc.navGraph.nodes[doc.navGraph.nodes.length - 1];
                const nextNodes = [
                  ...doc.navGraph.nodes,
                  {
                    id: newId,
                    x: -10 + nIdx * 4,
                    y: 0,
                    z: 2,
                    allowedAgents: ["AMR"],
                  },
                ];
                const nextEdges = prev
                  ? [
                      ...doc.navGraph.edges,
                      {
                        id: `E-${nIdx}`,
                        fromNodeId: prev.id,
                        toNodeId: newId,
                        widthM: 2.5,
                        maxSpeedMs: 1.5,
                        bidirectional: true,
                        capacity: 1,
                      },
                    ]
                  : doc.navGraph.edges;
                commit(`Adicionar Nó ${newId}`, {
                  ...doc,
                  navGraph: { nodes: nextNodes, edges: nextEdges },
                });
              }}
            >
              + Nó Grafo ({doc.navGraph.nodes.length})
            </button>
          </div>
        </aside>

        {/* Center: Interactive 3D Viewport with TransformControls + Zones + NavGraph */}
        <section
          className="twin-viewport-shell"
          aria-label="Viewport do Scene Studio"
        >
          <div className="twin-toolbar">
            <button
              type="button"
              aria-pressed={gizmoMode === "translate"}
              onClick={() => setGizmoMode("translate")}
            >
              Mover (T)
            </button>
            <button
              type="button"
              aria-pressed={gizmoMode === "rotate"}
              onClick={() => setGizmoMode("rotate")}
            >
              Rotacionar (R)
            </button>
            <button
              type="button"
              onClick={() =>
                setGizmoSpace((s) => (s === "world" ? "local" : "world"))
              }
            >
              Espaço: {gizmoSpace.toUpperCase()}
            </button>
            <label className="text-xs flex items-center gap-1">
              Snap (m)
              <input
                type="number"
                step={0.25}
                min={0}
                max={5}
                style={{ width: 78 }}
                value={snapLinearM}
                onChange={(e) => setSnapLinearM(Number(e.target.value))}
              />
            </label>
            <label className="text-xs flex items-center gap-1">
              Snap (°)
              <input
                type="number"
                step={5}
                min={0}
                max={90}
                style={{ width: 74 }}
                value={snapAngleDeg}
                onChange={(e) => setSnapAngleDeg(Number(e.target.value))}
              />
            </label>
            {selectedIds.length >= 2 && mode === "EDIT" && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    commit(
                      "Alinhar Z",
                      alignEntities(doc, selectedIds, "centerZ"),
                    )
                  }
                >
                  Alinhar Z
                </button>
                {selectedIds.length >= 3 && (
                  <button
                    type="button"
                    onClick={() =>
                      commit(
                        "Distribuir X",
                        distributeEntities(doc, selectedIds, "x"),
                      )
                    }
                  >
                    Distribuir X
                  </button>
                )}
              </>
            )}
          </div>

          {use2D ? (
            <TwinFallback2D
              bounds={doc.boundsM}
              entities={fallbackEntities}
              selectedIds={selectedIds}
              onSelect={(id) => setSelectedIds([id])}
              reason="Modo 2D do Scene Studio ativo (edição acessível completa pelos campos numéricos à direita)."
            />
          ) : (
            <div className="twin-viewport-canvas" data-testid="studio-canvas">
              <Canvas
                camera={{
                  fov: 42,
                  position: [26, 22, 28],
                  near: 0.2,
                  far: 400,
                }}
                dpr={1.2}
              >
                <color attach="background" args={["#0b1622"]} />
                <StudioEnvironment
                  center={[0, 0, 0]}
                  radius={32}
                  envIntensity={0.95}
                  keyIntensity={1.75}
                />
                <mesh position={[0, -0.1, 0]} receiveShadow>
                  <boxGeometry
                    args={[doc.boundsM.widthM, 0.2, doc.boundsM.depthM]}
                  />
                  <meshStandardMaterial
                    map={floorTex ?? undefined}
                    color="#253b4e"
                    roughness={0.72}
                    metalness={0.14}
                  />
                </mesh>
                <gridHelper
                  args={[
                    Math.max(doc.boundsM.widthM, doc.boundsM.depthM),
                    Math.round(
                      Math.max(doc.boundsM.widthM, doc.boundsM.depthM) / 2,
                    ),
                    "#4b6a82",
                    "#2b4257",
                  ]}
                  position={[0, 0.02, 0]}
                />

                {/* Zones overlay */}
                {doc.zones.map((z) => (
                  <mesh
                    key={z.id}
                    position={[
                      (z.minX + z.maxX) / 2,
                      z.heightM / 2,
                      (z.minZ + z.maxZ) / 2,
                    ]}
                  >
                    <boxGeometry
                      args={[
                        Math.max(0.2, z.maxX - z.minX),
                        z.heightM,
                        Math.max(0.2, z.maxZ - z.minZ),
                      ]}
                    />
                    <meshBasicMaterial
                      color={z.kind === "INTERDICTED" ? "#f4685d" : "#4da3ff"}
                      transparent
                      opacity={0.18}
                    />
                  </mesh>
                ))}

                {/* Navigation graph edges & nodes */}
                {doc.navGraph.edges.map((edge) => {
                  const a = doc.navGraph.nodes.find(
                    (n) => n.id === edge.fromNodeId,
                  );
                  const b = doc.navGraph.nodes.find(
                    (n) => n.id === edge.toNodeId,
                  );
                  if (!a || !b) return null;
                  return (
                    <Line
                      key={edge.id}
                      points={[
                        [a.x, a.y + 0.12, a.z],
                        [b.x, b.y + 0.12, b.z],
                      ]}
                      color="#5ef3d3"
                      lineWidth={2}
                    />
                  );
                })}
                {doc.navGraph.nodes.map((n) => (
                  <mesh key={n.id} position={[n.x, n.y + 0.16, n.z]}>
                    <sphereGeometry args={[0.22, 10, 10]} />
                    <meshStandardMaterial color="#5ef3d3" emissive="#1c7a66" />
                  </mesh>
                ))}

                {/* 3D GLB Entities */}
                {doc.entities.map((ent) => (
                  <GlbEntityMesh
                    key={ent.id}
                    id={ent.id}
                    assetRef={ent.assetRef}
                    lod={1}
                    positionM={ent.pose.positionM}
                    rotationQuat={ent.pose.rotationQuat}
                    bboxM={ent.bboxM}
                    state={ent.state}
                    selected={selectedIds.includes(ent.id)}
                    onSelect={(id, add) =>
                      setSelectedIds((prev) =>
                        add
                          ? prev.includes(id)
                            ? prev.filter((x) => x !== id)
                            : [...prev, id]
                          : [id],
                      )
                    }
                  />
                ))}

                {mode === "EDIT" && primary && (
                  <GizmoHandle
                    entity={primary}
                    mode={gizmoMode}
                    space={gizmoSpace}
                    onCommit={(pos, yawDeg) => {
                      const next = transformEntity(
                        doc,
                        primary.id,
                        { positionM: pos, yawDeg },
                        { snapLinearM, snapAngleDeg, axisLock },
                      );
                      if (next.ok)
                        commit(`Transformar ${primary.id}`, next.doc);
                    }}
                  />
                )}
                <OrbitControls makeDefault enableDamping={false} />
              </Canvas>
            </div>
          )}
        </section>

        {/* Right: Numeric Inspector, Reparenting & Validation Issues */}
        <aside className="twin-panel" aria-label="Inspetor de edição">
          <strong>Propriedades da Entidade</strong>
          {primary ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <b>{primary.id}</b>
                <div className="flex gap-1">
                  <button
                    type="button"
                    disabled={mode !== "EDIT"}
                    title="Duplicar"
                    onClick={() => {
                      const copyId = `${primary.id}-C${doc.entities.length + 1}`;
                      const copy: EditorEntity = {
                        ...structuredClone(primary),
                        id: copyId,
                        pose: {
                          ...primary.pose,
                          positionM: [
                            primary.pose.positionM[0] + 3.5,
                            primary.pose.positionM[1],
                            primary.pose.positionM[2],
                          ],
                        },
                      };
                      commit(`Duplicar ${primary.id}`, {
                        ...doc,
                        entities: [...doc.entities, copy],
                      });
                      setSelectedIds([copyId]);
                    }}
                  >
                    <Copy size={13} />
                  </button>
                  <button
                    type="button"
                    disabled={mode !== "EDIT"}
                    title="Remover"
                    onClick={() => {
                      commit(`Remover ${primary.id}`, {
                        ...doc,
                        entities: doc.entities.filter(
                          (e) => e.id !== primary.id,
                        ),
                      });
                      setSelectedIds([]);
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(["X", "Y", "Z"] as const).map((axis, idx) => (
                  <label key={axis} className="text-xs">
                    {axis} (m)
                    <input
                      type="number"
                      aria-label={`Posição ${axis}`}
                      step={snapLinearM || 0.5}
                      disabled={mode !== "EDIT"}
                      value={primary.pose.positionM[idx]}
                      onChange={(e) => {
                        const pos: [number, number, number] = [
                          ...primary.pose.positionM,
                        ];
                        pos[idx] = Number(e.target.value);
                        const next = transformEntity(
                          doc,
                          primary.id,
                          { positionM: pos },
                          {
                            snapLinearM,
                            axisLock: { x: false, y: false, z: false },
                          },
                        );
                        if (next.ok)
                          commit(
                            `Mover ${primary.id}`,
                            next.doc,
                            `move-${primary.id}-${axis}`,
                          );
                      }}
                    />
                  </label>
                ))}
              </div>

              <label className="text-xs">
                Rotação Yaw (°)
                <input
                  type="number"
                  aria-label="Rotação Yaw"
                  step={snapAngleDeg || 15}
                  disabled={mode !== "EDIT"}
                  value={entityYawDeg(primary)}
                  onChange={(e) => {
                    const next = transformEntity(
                      doc,
                      primary.id,
                      { yawDeg: Number(e.target.value) },
                      { snapAngleDeg },
                    );
                    if (next.ok)
                      commit(
                        `Rotacionar ${primary.id}`,
                        next.doc,
                        `rot-${primary.id}`,
                      );
                  }}
                />
              </label>

              <div className="flex gap-2 text-xs">
                <span>Lock eixo:</span>
                {(["x", "y", "z"] as const).map((k) => (
                  <label key={k} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={axisLock[k]}
                      onChange={(e) =>
                        setAxisLock((l) => ({ ...l, [k]: e.target.checked }))
                      }
                    />
                    {k.toUpperCase()}
                  </label>
                ))}
              </div>

              <label className="text-xs">
                Pai (Hierarquia sem ciclos)
                <select
                  aria-label="Entidade pai"
                  disabled={mode !== "EDIT"}
                  value={primary.parentId ?? ""}
                  onChange={(e) => {
                    const res = reparentEntity(
                      doc,
                      primary.id,
                      e.target.value || null,
                      true,
                    );
                    if (res.ok) commit(`Reparentar ${primary.id}`, res.doc);
                    else setFeedback(res.error ?? "Reparent rejeitado.");
                  }}
                >
                  <option value="">Raiz da cena</option>
                  {doc.entities
                    .filter((o) => o.id !== primary.id)
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.id}
                      </option>
                    ))}
                </select>
              </label>
            </>
          ) : (
            <p className="text-xs">
              Selecione uma entidade na árvore ou viewport.
            </p>
          )}

          <strong>
            Validação Espacial ({previewIssues.length + serverErrors.length}{" "}
            alertas)
          </strong>
          <ul
            className="twin-tree-list"
            style={{ maxHeight: 170 }}
            data-testid="studio-validation-list"
          >
            {[...serverErrors, ...previewIssues].map((iss, i) => (
              <li
                key={`${iss.code}-${i}`}
                className="text-xs p-1 border border-[var(--bad)] rounded"
              >
                <b>{iss.code}</b>: {iss.message}
              </li>
            ))}
            {previewIssues.length === 0 && serverErrors.length === 0 && (
              <li className="text-xs text-[var(--success)]">
                Nenhuma colisão ou violação detectada.
              </li>
            )}
          </ul>
        </aside>
      </div>
    </div>
  );
}
