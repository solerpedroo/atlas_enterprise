import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import {
  AnimationMixer,
  Box3,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from "three";
import { Box, Layers, Play, Pause, Plus, RotateCw } from "lucide-react";
import {
  StudioEnvironment,
  useIndustrialFloorTexture,
} from "../engine/renderer/StudioEnvironment";
import { sharedGlbCache } from "./cache";
import {
  loadAssetCatalog,
  type AssetCatalogManifest,
  type AssetFamilyEntry,
} from "./registry";

const GROUP_LABELS: Record<string, string> = {
  ALL: "Todos os grupos",
  INDUSTRIAL: "Industrial (8+)",
  WAREHOUSE: "Armazém (8+)",
  ROAD: "Rodoviário (5)",
  PORT: "Portuário (5)",
  RAIL: "Ferroviário (4)",
  DATACENTER: "Data Center (5)",
  ENVIRONMENT: "Ambiente (3)",
};

function PreviewStage({
  url,
  wireframe,
  playClip,
  autoSpin,
}: {
  url: string;
  wireframe: boolean;
  playClip: boolean;
  autoSpin: boolean;
}) {
  const [loaded, setLoaded] = useState<{
    scene: Group;
    mixer: AnimationMixer | null;
    radius: number;
    center: [number, number, number];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const groupRef = useRef<Group>(null);
  const ctrlRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const { camera } = useThree();

  useEffect(() => {
    let active = true;
    let releaseFn: (() => void) | null = null;
    setError(null);
    sharedGlbCache
      .acquire(url)
      .then(({ scene, animations, release }) => {
        if (!active) {
          release();
          return;
        }
        releaseFn = release;
        scene.traverse((obj) => {
          if ((obj as Mesh).isMesh) {
            const mesh = obj as Mesh;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            const mats = Array.isArray(mesh.material)
              ? mesh.material
              : [mesh.material];
            for (const mat of mats) {
              if (mat && "wireframe" in mat) {
                (mat as MeshStandardMaterial).wireframe = wireframe;
                (mat as MeshStandardMaterial).envMapIntensity = 1.05;
              }
            }
          }
        });
        const box = new Box3().setFromObject(scene);
        const size = new Vector3();
        const center = new Vector3();
        box.getSize(size);
        box.getCenter(center);
        const radius = Math.max(0.8, size.length() * 0.55);

        let mixer: AnimationMixer | null = null;
        if (animations.length > 0) {
          mixer = new AnimationMixer(scene);
          const action = mixer.clipAction(animations[0]!);
          action.play();
        }
        setLoaded({
          scene,
          mixer,
          radius,
          center: [center.x, center.y, center.z],
        });
        camera.position.set(
          center.x + radius * 1.5,
          center.y + radius * 1.15,
          center.z + radius * 1.65,
        );
        camera.lookAt(center);
        if (ctrlRef.current) {
          ctrlRef.current.target.copy(center);
          ctrlRef.current.update();
        }
      })
      .catch((err) => {
        if (active)
          setError(
            err instanceof Error ? err.message : "Erro ao carregar modelo",
          );
      });

    return () => {
      active = false;
      releaseFn?.();
    };
  }, [url, wireframe, camera]);

  useFrame((_, delta) => {
    if (loaded?.mixer && playClip) {
      loaded.mixer.update(Math.min(0.05, delta));
    }
    if (groupRef.current && autoSpin) {
      groupRef.current.rotation.y += Math.min(0.05, delta) * 0.45;
    }
  });

  const floorTex = useIndustrialFloorTexture("concrete", 8);

  if (error) return null;

  const stageR = Math.max(2.6, (loaded?.radius ?? 3) * 1.45);

  return (
    <>
      <color attach="background" args={["#0b1622"]} />
      <StudioEnvironment
        center={[0, 0, 0]}
        radius={loaded ? Math.max(5, loaded.radius * 2.4) : 10}
        envIntensity={1.0}
        keyIntensity={1.8}
        shadows
      />
      {/* Precision studio turntable floor & calibration ring */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.01, 0]}
        receiveShadow
      >
        <circleGeometry args={[stageR * 1.6, 48]} />
        <meshStandardMaterial
          map={floorTex ?? undefined}
          color="#24384a"
          roughness={0.62}
          metalness={0.22}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 0]}>
        <ringGeometry args={[stageR * 0.96, stageR, 64]} />
        <meshBasicMaterial color="#5ef3d3" transparent opacity={0.42} />
      </mesh>
      <gridHelper
        args={[Math.ceil(stageR * 3), 24, "#3b5b73", "#1c3144"]}
        position={[0, 0.006, 0]}
      />
      {loaded && (
        <group ref={groupRef}>
          <primitive object={loaded.scene} />
        </group>
      )}
      <OrbitControls ref={ctrlRef} makeDefault enableDamping={false} />
    </>
  );
}

interface AssetLibraryProps {
  canInsert?: boolean;
  onInsert?: (family: AssetFamilyEntry) => void;
}

/**
 * Interactive Industrial 3D Asset Library (ASSET-01..08, UX3D-05).
 * Loads only the currently selected GLB on demand so never mounts all 40 meshes simultaneously.
 */
export function AssetLibrary({
  canInsert = false,
  onInsert,
}: AssetLibraryProps) {
  const [catalog, setCatalog] = useState<AssetCatalogManifest | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [group, setGroup] = useState("ALL");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("robot-6axis");
  const [lod, setLod] = useState<0 | 1 | 2>(0);
  const [wireframe, setWireframe] = useState(false);
  const [playClip, setPlayClip] = useState(true);
  const [autoSpin, setAutoSpin] = useState(false);

  useEffect(() => {
    loadAssetCatalog()
      .then((c) => {
        setCatalog(c);
        if (!c.families.some((f) => f.id === selectedId) && c.families[0]) {
          setSelectedId(c.families[0].id);
        }
      })
      .catch((err) =>
        setLoadError(
          err instanceof Error ? err.message : "Erro ao carregar catálogo",
        ),
      );
  }, [selectedId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (catalog?.families ?? []).filter((f) => {
      if (group !== "ALL" && f.familyGroup !== group) return false;
      if (!q) return true;
      return (
        f.id.toLowerCase().includes(q) ||
        f.displayName.toLowerCase().includes(q) ||
        f.domainTypes.some((d) => d.toLowerCase().includes(q))
      );
    });
  }, [catalog, group, query]);

  const active = useMemo(
    () =>
      filtered.find((f) => f.id === selectedId) ??
      catalog?.families.find((f) => f.id === selectedId) ??
      filtered[0] ??
      null,
    [filtered, catalog, selectedId],
  );

  const activeLod =
    active?.lods.find((l) => l.level === lod) ?? active?.lods[0];

  return (
    <div className="twin-wb" data-testid="asset-library">
      <div className="twin-wb-bar">
        <div>
          <h2>Biblioteca de Assets Industriais 3D</h2>
          <p className="text-sm">
            {catalog
              ? `${catalog.familyCount} famílias validadas (${(catalog.totalBytes / 1024).toFixed(1)} KiB total · Manifesto ${catalog.manifestVersion})`
              : "Carregando manifesto de assets…"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <input
            type="search"
            aria-label="Buscar família de asset 3D"
            placeholder="Buscar robô, rack, guindaste…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            aria-label="Filtrar grupo de assets"
            value={group}
            onChange={(e) => setGroup(e.target.value)}
          >
            {Object.entries(GROUP_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loadError && <p role="alert">{loadError}</p>}

      <div className="twin-wb-grid">
        <aside className="twin-panel" aria-label="Catálogo de famílias 3D">
          <strong>Famílias ({filtered.length})</strong>
          <ul className="twin-tree-list">
            {filtered.map((fam) => (
              <li key={fam.id}>
                <button
                  type="button"
                  className="twin-tree-item"
                  aria-pressed={active?.id === fam.id}
                  onClick={() => setSelectedId(fam.id)}
                >
                  <span>{fam.displayName}</span>
                  <small>
                    {fam.articulated ? "Rig" : fam.familyGroup.slice(0, 4)}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <section
          className="twin-viewport-shell"
          aria-label="Prévia 3D do asset"
        >
          <div className="twin-toolbar">
            <span className="twin-pill" data-tone="accent">
              <Box size={13} /> {active?.id ?? "—"}
            </span>
            <label className="flex items-center gap-1 text-xs">
              <Layers size={13} /> LOD
              <select
                aria-label="Nível de detalhe LOD"
                value={lod}
                onChange={(e) => setLod(Number(e.target.value) as 0 | 1 | 2)}
              >
                <option value={0}>LOD0 (Detalhe)</option>
                <option value={1}>LOD1 (Médio)</option>
                <option value={2}>LOD2 (Proxy)</option>
              </select>
            </label>
            <button
              type="button"
              aria-pressed={wireframe}
              onClick={() => setWireframe((v) => !v)}
            >
              Aramado
            </button>
            <button
              type="button"
              aria-pressed={autoSpin}
              onClick={() => setAutoSpin((v) => !v)}
            >
              <RotateCw size={14} /> Girar
            </button>
            {active && active.clips.length > 0 && (
              <button
                type="button"
                aria-pressed={playClip}
                onClick={() => setPlayClip((v) => !v)}
              >
                {playClip ? <Pause size={14} /> : <Play size={14} />}
                Animação ({active.clips[0]})
              </button>
            )}
            {canInsert && active && onInsert && (
              <button
                type="button"
                className="primary ml-auto"
                onClick={() => onInsert(active)}
              >
                <Plus size={14} /> Inserir na cena
              </button>
            )}
          </div>

          <div
            className="twin-viewport-canvas"
            data-testid="asset-preview-canvas"
            data-asset-id={active?.id ?? ""}
            data-lod={lod}
          >
            {activeLod && (
              <Canvas
                key={`${activeLod.publicUrl}-${wireframe ? "w" : "s"}`}
                shadows
                camera={{ fov: 40, near: 0.05, far: 400, position: [5, 4, 6] }}
                dpr={1.5}
              >
                <PreviewStage
                  url={activeLod.publicUrl}
                  wireframe={wireframe}
                  playClip={playClip}
                  autoSpin={autoSpin}
                />
              </Canvas>
            )}
          </div>
        </section>

        <aside className="twin-panel" aria-label="Metadados do asset">
          <strong>Especificação do Asset</strong>
          {active && activeLod ? (
            <dl className="twin-kv">
              <dt>ID</dt>
              <dd data-testid="asset-spec-id">{active.id}</dd>
              <dt>Versão</dt>
              <dd>{active.version}</dd>
              <dt>Grupo</dt>
              <dd>{active.familyGroup}</dd>
              <dt>Licença</dt>
              <dd>{active.license}</dd>
              <dt>Dimensões (m)</dt>
              <dd>{active.bboxM.join(" × ")}</dd>
              <dt>Triângulos LOD{lod}</dt>
              <dd>
                {activeLod.triangles} / {activeLod.budgetTriangles}
              </dd>
              <dt>Tamanho GLB</dt>
              <dd>{(activeLod.sizeBytes / 1024).toFixed(1)} KiB</dd>
              <dt>SHA-256</dt>
              <dd>{activeLod.sha256.slice(0, 16)}…</dd>
              <dt>Domínios</dt>
              <dd>{active.domainTypes.join(", ")}</dd>
              <dt>Juntas ({active.joints.length})</dt>
              <dd>
                {active.joints.length > 0
                  ? active.joints
                      .map((j) => `${j.name} (${j.type} ${j.axis})`)
                      .join(", ")
                  : "Estático"}
              </dd>
              <dt>Sockets ({active.sockets.length})</dt>
              <dd>
                {active.sockets.length > 0
                  ? active.sockets.map((s) => s.name).join(", ")
                  : "Nenhum"}
              </dd>
              <dt>Clips</dt>
              <dd>
                {active.clips.length > 0 ? active.clips.join(", ") : "Nenhum"}
              </dd>
            </dl>
          ) : (
            <p className="text-sm">Selecione uma família no catálogo.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
