import type { SceneEntityV2, TwinBoundsM } from "../engine/scene/contract";

const STATE_COLOR: Record<string, string> = {
  RUNNING: "#3dd6a5",
  ACTIVE: "#3dd6a5",
  OCCUPIED: "#4da3ff",
  IN_YARD: "#3dd6a5",
  AT_BERTH: "#ffb84d",
  ON_VESSEL: "#519eff",
  IDLE: "#8da4b8",
  VACANT: "#7995ad",
  PAUSED: "#ffb84d",
  FAULT: "#f4685d",
  STOPPED: "#f4685d",
  MAINTENANCE: "#f29d4b",
  BLOCKED: "#f4685d",
};

export function entityColor(state: string): string {
  return STATE_COLOR[state.toUpperCase()] ?? "#66a3c7";
}

interface Props {
  bounds: TwinBoundsM;
  entities: SceneEntityV2[];
  selectedIds: string[];
  onSelect: (id: string) => void;
  reason?: string;
}

/**
 * Accessible 2D SVG plan + synchronized table fallback (PROD-06, UX3D-06, REL3D-05).
 * Reads the exact same normalized entity store as the 3D WebGL viewport.
 */
export function TwinFallback2D({
  bounds,
  entities,
  selectedIds,
  onSelect,
  reason,
}: Props) {
  const minX = Math.min(
    -bounds.widthM / 2,
    ...entities.map((e) => e.pose.positionM[0] - e.bboxM[0] / 2 - 1),
  );
  const maxX = Math.max(
    bounds.widthM / 2,
    ...entities.map((e) => e.pose.positionM[0] + e.bboxM[0] / 2 + 1),
  );
  const minZ = Math.min(
    -bounds.depthM / 2,
    ...entities.map((e) => e.pose.positionM[2] - e.bboxM[2] / 2 - 1),
  );
  const maxZ = Math.max(
    bounds.depthM / 2,
    ...entities.map((e) => e.pose.positionM[2] + e.bboxM[2] / 2 + 1),
  );
  const spanX = Math.max(4, maxX - minX);
  const spanZ = Math.max(4, maxZ - minZ);
  const vb = `${minX - 1} ${minZ - 1} ${spanX + 2} ${spanZ + 2}`;

  return (
    <div className="twin-fallback" data-testid="twin-fallback-2d">
      {reason && (
        <p role="status" className="twin-fallback-banner">
          {reason}
        </p>
      )}
      <div className="twin-fallback-svg-wrap">
        <svg
          viewBox={vb}
          role="img"
          aria-label="Planta 2D sincronizada com o snapshot da cena"
          className="twin-fallback-svg"
        >
          <rect
            x={minX}
            y={minZ}
            width={spanX}
            height={spanZ}
            fill="var(--surface, #101b27)"
            stroke="var(--line, #2b4257)"
            strokeWidth={0.18}
          />
          {entities.map((ent) => {
            const [x, , z] = ent.pose.positionM;
            const [w, , d] = ent.bboxM;
            const isSel = selectedIds.includes(ent.id);
            const label = String(ent.metadata?.code ?? ent.id.slice(0, 8));
            return (
              <g
                key={ent.id}
                role="button"
                tabIndex={0}
                aria-label={`${label} (${ent.state})`}
                onClick={() => onSelect(ent.id)}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    onSelect(ent.id);
                  }
                }}
                style={{ cursor: "pointer" }}
              >
                <rect
                  x={x - w / 2}
                  y={z - d / 2}
                  width={Math.max(0.4, w)}
                  height={Math.max(0.4, d)}
                  rx={0.15}
                  fill={entityColor(ent.state)}
                  fillOpacity={isSel ? 0.92 : 0.62}
                  stroke={isSel ? "#5ef3d3" : "#0b1622"}
                  strokeWidth={isSel ? 0.28 : 0.12}
                />
                {entities.length <= 40 && (
                  <text
                    x={x}
                    y={z + 0.2}
                    textAnchor="middle"
                    fontSize={Math.max(0.45, Math.min(1.2, w * 0.28))}
                    fill="#f3f8fc"
                    pointerEvents="none"
                  >
                    {label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
