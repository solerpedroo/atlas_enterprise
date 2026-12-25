import {
  Component,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { Canvas, useThree, type ThreeEvent } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import { Color, InstancedMesh, Object3D } from "three";
import { Focus, Minus, Plus, RefreshCw, Scan } from "lucide-react";
import { api } from "./session";
import {
  buildPortScene,
  type PortEntity,
  type PortSceneModel,
  type PortTwinSnapshot,
  type Vec3,
} from "./portScene";

type Profile = "low" | "medium" | "high";
type View = { mode: "iso" | "top" | "focus" | "in" | "out"; target?: Vec3 };
type BoxPart = { at: Vec3; size: Vec3; color: string; entity?: PortEntity };

const stageColor: Record<string, string> = {
  IN_YARD: "#42c19e",
  AT_BERTH: "#ffbb54",
  ON_VESSEL: "#519eff",
  TRUCK: "#f58465",
  CHECKED_IN: "#4bf1ce",
};

function drawPort(
  model: PortSceneModel,
  selected: string,
  query: string,
): BoxPart[] {
  const parts: BoxPart[] = [];
  const w = model.width;
  const d = model.depth;
  const add = (at: Vec3, size: Vec3, color: string, entity?: PortEntity) =>
    parts.push({ at, size, color, entity });

  // Water plane (stylized harbor basin, z < 0)
  add([w / 2, -0.5, -14], [w + 24, 0.8, 28], "#1c4a6b");
  // Concrete quay + yard apron
  add([w / 2, -0.25, d / 2], [w + 10, 0.5, d], "#3b5266");
  // Quay wall edge stripe
  add([w / 2, 0.04, 0.4], [w + 10, 0.08, 0.8], "#d9b44a");

  const q = query.trim().toLowerCase();
  for (const e of model.entities) {
    const isSelected = e.entityId === selected;
    const isMatch = q.length > 0 && e.code.toLowerCase().includes(q);
    const fade =
      q.length > 0 && !isMatch && !isSelected && e.domainType === "CONTAINER";

    if (e.domainType === "BERTH") {
      add(e.pose, e.dimensions, isSelected ? "#4bf1ce" : "#51697f", e);
    } else if (e.domainType === "BLOCK") {
      add(e.pose, e.dimensions, isSelected ? "#3a7d7b" : "#4b6478", e);
    } else if (e.domainType === "GATE") {
      const [x, y, z] = e.pose;
      const [gw, gh, gd] = e.dimensions;
      add([x - gw * 0.45, y, z], [0.5, gh, gd], "#6f889e", e);
      add([x + gw * 0.45, y, z], [0.5, gh, gd], "#6f889e", e);
      add([x, gh, z], [gw, 0.6, gd], isSelected ? "#4bf1ce" : "#d99b38", e);
    } else if (e.domainType === "CRANE") {
      const [x, , z] = e.pose;
      // Legs
      add([x - 2, 6, z - 2], [0.7, 12, 0.7], "#e06d3b", e);
      add([x + 2, 6, z - 2], [0.7, 12, 0.7], "#e06d3b", e);
      add([x - 2, 6, z + 2], [0.7, 12, 0.7], "#e06d3b", e);
      add([x + 2, 6, z + 2], [0.7, 12, 0.7], "#e06d3b", e);
      // Boom spanning over berth/vessel
      add(
        [x, 12.2, z - 6],
        [2.4, 1.2, 22],
        isSelected ? "#4bf1ce" : "#f28c4b",
        e,
      );
    } else if (e.domainType === "VESSEL") {
      const [x, y, z] = e.pose;
      const [vl, vh, vd] = e.dimensions;
      add([x, y, z], [vl, vh, vd], isSelected ? "#4bf1ce" : "#2d4c6b", e);
      add([x, y + vh * 0.55, z], [vl * 0.94, 0.4, vd * 0.92], "#637e99", e);
      add(
        [x - vl * 0.36, y + vh * 1.1, z],
        [vl * 0.16, vh * 1.1, vd * 0.75],
        "#dce6f0",
        e,
      );
    } else if (e.domainType === "TRUCK") {
      const color = isSelected
        ? "#4bf1ce"
        : e.state === "CHECKED_IN"
          ? "#4bf1ce"
          : "#f58465";
      add(e.pose, e.dimensions, color, e);
    } else if (e.domainType === "CONTAINER") {
      const color = isSelected
        ? "#4bf1ce"
        : isMatch
          ? "#fce05d"
          : fade
            ? "#445769"
            : (stageColor[e.state] ?? "#42c19e");
      add(e.pose, e.dimensions, color, e);
    }
  }
  return parts;
}

function InstancedPort({
  parts,
  choose,
  hover,
}: {
  parts: BoxPart[];
  choose: (e: PortEntity) => void;
  hover: (label: string) => void;
}) {
  const ref = useRef<InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const obj = new Object3D();
    const c = new Color();
    parts.forEach(({ at, size, color }, i) => {
      obj.position.set(...at);
      obj.scale.set(...size);
      obj.updateMatrix();
      mesh.setMatrixAt(i, obj.matrix);
      mesh.setColorAt(i, c.set(color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    invalidate();
  }, [parts, invalidate]);

  const hit = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    return parts[e.instanceId ?? -1]?.entity;
  };

  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, parts.length]}
      castShadow
      receiveShadow
      onClick={(e) => {
        const entity = hit(e);
        if (entity && e.delta < 5) choose(entity);
      }}
      onPointerMove={(e) => {
        const entity = hit(e);
        hover(entity ? entity.detail : "");
      }}
      onPointerOut={() => hover("")}
    >
      <boxGeometry />
      <meshStandardMaterial roughness={0.78} />
    </instancedMesh>
  );
}

function PortCamera({
  view,
  model,
  lost,
}: {
  view: View;
  model: PortSceneModel;
  lost: () => void;
}) {
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const { camera, size, gl, invalidate } = useThree();

  useEffect(() => {
    const el = gl.domElement;
    el.addEventListener("webglcontextlost", lost);
    return () => el.removeEventListener("webglcontextlost", lost);
  }, [gl, lost]);

  useLayoutEffect(() => {
    const orbit = controls.current;
    if (!orbit) return;
    if (view.mode === "in" || view.mode === "out") {
      camera.zoom = Math.max(
        0.5,
        Math.min(400, camera.zoom * (view.mode === "in" ? 1.3 : 1 / 1.3)),
      );
    } else {
      const top = view.mode === "top";
      const [x, y, z] = view.target ?? [model.width / 2, 2, model.depth / 3];
      orbit.target.set(x, y, z);
      camera.position.set(x + (top ? 0 : 90), y + 180, z + (top ? 0.01 : 140));
      camera.zoom =
        0.85 *
        Math.min(
          size.width / (view.target ? 28 : model.width + 20),
          size.height / (view.target ? 22 : model.depth + 20),
        );
    }
    camera.updateProjectionMatrix();
    orbit.update();
    invalidate();
  }, [
    view,
    model.width,
    model.depth,
    camera,
    size.width,
    size.height,
    invalidate,
  ]);

  return (
    <OrbitControls
      ref={controls}
      enableDamping={false}
      enableZoom={false}
      maxPolarAngle={1.48}
      makeDefault
    />
  );
}

const fallbackMsg = (
  <p role="status">
    WebGL indisponível. O modo tabela 2D abaixo preserva a inspeção completa do
    terminal portuário.
  </p>
);

class Boundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? fallbackMsg : this.props.children;
  }
}

export default function PortTwin({
  tenant,
  site,
}: {
  tenant: string;
  site: string;
}) {
  const [profile, setProfile] = useState<Profile>("medium");
  const [view, setView] = useState<View>({ mode: "iso" });
  const [selected, setSelected] = useState("");
  const [query, setQuery] = useState("");
  const [tip, setTip] = useState("");
  const [unavailable, fail] = useState(() => {
    try {
      const gl = document.createElement("canvas").getContext("webgl2");
      if (!gl) return true;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return false;
    } catch {
      return true;
    }
  });

  const snap = useQuery({
    queryKey: ["port", tenant, site, "twin"],
    queryFn: () => api<PortTwinSnapshot>("port/twin?siteId=" + site, tenant),
    refetchInterval: 15000,
  });

  const model = useMemo(
    () => (snap.data ? buildPortScene(snap.data) : null),
    [snap.data],
  );
  const parts = useMemo(
    () => (model ? drawPort(model, selected, query) : []),
    [model, selected, query],
  );

  const chosen = model?.entities.find((e) => e.entityId === selected);

  return (
    <section aria-label="Gêmeo digital portuário 3D (TWIN-05)">
      <header>
        <div>
          <h2>Gêmeo digital portuário · Cena 3D operacional</h2>
          <p>
            {snap.data
              ? `${snap.data.context} · Revisão #${snap.data.revision} · Posições derivadas exclusivamente do estado persistido.`
              : "Carregando snapshot do terminal…"}
          </p>
        </div>
        <button onClick={() => snap.refetch()} disabled={snap.isFetching}>
          <RefreshCw />
          Sincronizar 3D
        </button>
      </header>

      {snap.error && <p role="alert">{snap.error.message}</p>}

      {model && (
        <>
          <div className="flex flex-wrap gap-2 p-3 items-center">
            <button onClick={() => setView({ mode: "iso" })}>
              <Scan />
              Aérea
            </button>
            <button onClick={() => setView({ mode: "top" })}>Topo</button>
            <button
              title="Focar seleção"
              disabled={!chosen}
              onClick={() =>
                chosen && setView({ mode: "focus", target: chosen.pose })
              }
            >
              <Focus />
            </button>
            <button title="Aproximar" onClick={() => setView({ mode: "in" })}>
              <Plus />
            </button>
            <button title="Afastar" onClick={() => setView({ mode: "out" })}>
              <Minus />
            </button>
            <label>
              Foco rápido
              <select
                value=""
                onChange={(e) => {
                  const found = model.focusTargets.find(
                    (f) => f.id === e.target.value,
                  );
                  if (found) setView({ mode: "focus", target: found.target });
                }}
              >
                <option value="">Berço ou bloco…</option>
                {model.focusTargets.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Buscar contêiner
              <input
                type="search"
                value={query}
                placeholder="Ex.: CX-KIT-08"
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <label>
              Perfil 3D
              <select
                value={profile}
                onChange={(e) => setProfile(e.target.value as Profile)}
              >
                <option value="low">Baixo</option>
                <option value="medium">Médio</option>
                <option value="high">Alto</option>
              </select>
            </label>
          </div>

          {unavailable ? (
            fallbackMsg
          ) : (
            <div
              className="wh-canvas"
              data-testid="port-canvas"
              data-revision={model.revision}
              data-entities={model.entities.length}
              style={{ height: 360 }}
            >
              <Boundary>
                <Canvas
                  key={profile}
                  orthographic
                  camera={{ position: [90, 180, 140], near: 0.1, far: 900 }}
                  fallback={fallbackMsg}
                  frameloop="demand"
                  dpr={{ low: 1, medium: 1.3, high: 1.7 }[profile]}
                  shadows={profile === "high"}
                  gl={{ antialias: profile !== "low", alpha: true }}
                >
                  <PortCamera
                    view={view}
                    model={model}
                    lost={() => fail(true)}
                  />
                  <hemisphereLight
                    intensity={1.85}
                    color="#edf6ff"
                    groundColor="#546c80"
                  />
                  <directionalLight position={[40, 80, 50]} intensity={2.0} />
                  <InstancedPort
                    parts={parts}
                    choose={(e) => setSelected(e.entityId)}
                    hover={setTip}
                  />
                  {chosen && (
                    <Html
                      position={[
                        chosen.pose[0],
                        chosen.pose[1] + chosen.dimensions[1] / 2 + 1,
                        chosen.pose[2],
                      ]}
                      center
                      style={{ pointerEvents: "none" }}
                    >
                      <span className="wh-marker">{chosen.code}</span>
                    </Html>
                  )}
                </Canvas>
              </Boundary>
              {tip && <span role="tooltip">{tip}</span>}
            </div>
          )}

          {chosen && (
            <div
              className="port-form"
              role="region"
              aria-label="Inspetor 3D do porto"
            >
              <h3>
                Selecionado: {chosen.code} ({chosen.domainType})
              </h3>
              <p>{chosen.detail}</p>
            </div>
          )}

          <div
            className="port-scroll"
            tabIndex={0}
            role="region"
            aria-label="Fallback 2D de contêineres na cena"
          >
            <table aria-label="Contêineres sincronizados na cena portuária">
              <thead>
                <tr>
                  {["Contêiner", "Estágio", "Slot / Local", "Ação"].map((c) => (
                    <th scope="col" key={c}>
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {snap
                  .data!.containers.filter(
                    (c) =>
                      !query.trim() ||
                      c.code.toLowerCase().includes(query.trim().toLowerCase()),
                  )
                  .map((c) => (
                    <tr key={c.containerId}>
                      <td>
                        {c.code} · {c.feet} pés
                      </td>
                      <td>{c.stage}</td>
                      <td>
                        {c.block
                          ? `${c.block} B${c.bay}-F${c.row}-N${c.tier}`
                          : c.stage}
                      </td>
                      <td>
                        <button
                          onClick={() => {
                            setSelected(c.containerId);
                            const found = model.entities.find(
                              (e) => e.entityId === c.containerId,
                            );
                            if (found)
                              setView({ mode: "focus", target: found.pose });
                          }}
                        >
                          Inspecionar
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
