import { colors, states, extent, type Station } from "../../../factoryScene";

export function FloorPlan({
  items,
  selected,
  choose,
}: {
  items: Station[];
  selected: string;
  choose: (id: string) => void;
}) {
  const floor = extent(items);
  return (
    <div
      className="factory-plan"
      role="group"
      aria-label="Planta 2D da fábrica"
    >
      <svg
        viewBox={[floor.left, floor.back, floor.width, floor.depth].join(" ")}
        style={{ minWidth: floor.width * 25 }}
        aria-label="Máquinas no plano X e Z em metros"
      >
        <defs>
          <pattern
            id="floor-grid"
            width="1"
            height="1"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 1 0 H 0 V 1"
              fill="none"
              stroke="#30465b"
              strokeWidth=".035"
            />
          </pattern>
        </defs>
        <rect
          x={floor.left}
          y={floor.back}
          width={floor.width}
          height={floor.depth}
          fill="url(#floor-grid)"
        />
        <path
          d={`M0 ${floor.back} V${floor.front}`}
          stroke="#7ca4bf"
          strokeWidth=".04"
          strokeDasharray=".28 .24"
        />
        <path
          d={`M${floor.left + 1} ${floor.back + 1} v.2 h1 v-.2`}
          stroke="#b8cee1"
          strokeWidth=".045"
          fill="none"
        />
        <text x={floor.left + 2.3} y={floor.back + 1.28}>
          1 m
        </text>
        {items.map((m) => {
          const [x, , z] = m.pose,
            [w, , d] = m.dimensions;
          const active = m.entityId === selected;
          return (
            <g
              key={m.entityId}
              transform={`translate(${x} ${z})`}
              tabIndex={0}
              role="button"
              aria-pressed={active}
              aria-label={`Selecionar ${m.metadataRef} · ${states[m.state]}`}
              onClick={() => choose(m.entityId)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  choose(m.entityId);
                }
              }}
            >
              <rect
                x={-w / 2}
                y={-d / 2}
                width={w}
                height={d}
                rx=".17"
                fill={active ? "#175459" : "#1c334a"}
                stroke={active ? "#70f3da" : "#597690"}
                strokeWidth={active ? 0.1 : 0.04}
              />
              <path
                d="M-1.3 -.9 H1.3"
                stroke={colors[m.state]}
                strokeWidth=".13"
              />
              <text textAnchor="middle" y=".02" fontWeight="700">
                {m.metadataRef.length > 10
                  ? m.metadataRef.slice(0, 9) + "…"
                  : m.metadataRef}
              </text>
              <text textAnchor="middle" y=".75" fill={colors[m.state]}>
                {states[m.state]}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
