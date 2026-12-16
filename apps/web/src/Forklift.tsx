import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { type Group } from "three";
import { createStore, useStore } from "zustand";
import { poseAt } from "./pickTrack";
import type { PickRoute } from "./Picking";

export function player(route: PickRoute) {
  return createStore(() => ({ route, mm: 0, playing: false }));
}
type Player = ReturnType<typeof player>;
const motion = () => matchMedia("(prefers-reduced-motion: reduce)");
const meters = (n: number) =>
  (n / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " m";
export function TravelBar({ store }: { store: Player }) {
  const { route, mm, playing } = useStore(store);
  const [reduced, reduce] = useState(() => motion().matches);
  const total = route.distanceMm;
  useEffect(() => {
    const preference = motion();
    function changed() {
      reduce(preference.matches);
      store.setState({ playing: false });
    }
    preference.addEventListener("change", changed);
    return () => preference.removeEventListener("change", changed);
  }, [store]);
  useEffect(() => {
    if (!playing || reduced) return;
    let last = performance.now(),
      frame: number;
    function tick(now: number) {
      const current = store.getState();
      if (!current.playing) return;
      const elapsed = Math.max(0, Math.min(now - last, 100));
      last = now;
      const next = Math.min(
        total,
        current.mm + elapsed * Math.max(1, total / 30000),
      );
      store.setState({ mm: next, playing: next < total });
      if (next < total) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, reduced, store, total]);
  const seek = (value: number) => store.setState({ mm: value, playing: false });
  const next = route.stops.find((s) => s.offset > mm);
  return (
    <div className="wh-strip wh-travel">
      <b>Prévia do percurso {route.number}</b>
      {!reduced && total > 0 && (
        <button
          onClick={() =>
            store.setState({ mm: mm === total ? 0 : mm, playing: !playing })
          }
        >
          {playing
            ? "Pausar prévia"
            : mm === total
              ? "Repetir prévia"
              : "Reproduzir prévia"}
        </button>
      )}
      <button onClick={() => seek(0)} disabled={mm === 0}>
        Voltar à origem
      </button>
      <button
        disabled={mm === total}
        onClick={() => seek(next?.offset ?? total)}
      >
        {next ? "Próxima parada" : "Retornar à origem"}
      </button>
      <input
        aria-label="Posição no percurso"
        type="range"
        min={0}
        max={total}
        step={1}
        disabled={!total}
        value={Math.round(mm)}
        aria-valuetext={meters(mm)}
        onChange={(e) => seek(Number(e.target.value))}
      />
      <span>
        {meters(mm)} de {meters(total)}
      </span>
      <small>Trajeto calculado · velocidade ilustrativa · sem telemetria</small>
    </div>
  );
}
const yellow = "#f8b439",
  steel = "#193043";
function Block({
  at,
  size,
  color,
}: {
  at: [number, number, number];
  size: [number, number, number];
  color: string;
}) {
  return (
    <mesh position={at} castShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={0.65} />
    </mesh>
  );
}
export function Forklift({ store }: { store: Player }) {
  const model = useRef<Group>(null);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    const group = model.current!;
    function place({ route, mm }: ReturnType<Player["getState"]>) {
      const { x, z, yaw } = poseAt(route, mm);
      group.position.set(x, 0.04, z);
      group.rotation.y = yaw;
      invalidate();
    }
    place(store.getState());
    return store.subscribe(place);
  }, [store, invalidate]);
  return (
    <group
      ref={model}
      scale={0.54}
      name={"picking/" + store.getState().route.job}
    >
      <Block at={[0, 0.32, -0.18]} size={[0.78, 0.32, 1.14]} color={yellow} />
      <Block at={[0, 0.59, -0.56]} size={[0.8, 0.28, 0.4]} color="#e08321" />
      <Block at={[0, 0.55, -0.16]} size={[0.45, 0.12, 0.4]} color={steel} />
      <Block at={[0, 0.72, -0.33]} size={[0.45, 0.37, 0.09]} color={steel} />
      <Block at={[0, 1.26, -0.14]} size={[0.84, 0.08, 0.9]} color={yellow} />
      <Block at={[0, 0.32, 0.46]} size={[0.72, 0.17, 0.12]} color={steel} />
      {[-1, 1].map((dir) => (
        <group key={dir}>
          {[-0.5, 0.22].map((z) => (
            <group key={z}>
              <Block
                at={[dir * 0.34, 0.87, z]}
                size={[0.05, 0.77, 0.05]}
                color={steel}
              />
              <mesh
                position={[dir * 0.38, 0.19, z]}
                rotation={[0, 0, Math.PI / 2]}
                castShadow
              >
                <cylinderGeometry args={[0.19, 0.19, 0.14, 16]} />
                <meshStandardMaterial color="#101921" />
              </mesh>
              <mesh
                position={[dir * 0.46, 0.19, z]}
                rotation={[0, 0, Math.PI / 2]}
              >
                <cylinderGeometry args={[0.087, 0.087, 0.025, 12]} />
                <meshStandardMaterial color="#dbe2e5" />
              </mesh>
            </group>
          ))}
          <Block
            at={[dir * 0.27, 0.83, 0.42]}
            size={[0.065, 1.58, 0.085]}
            color={steel}
          />
          <Block
            at={[dir * 0.23, 0.16, 0.78]}
            size={[0.09, 0.055, 0.72]}
            color="#bbcbd6"
          />
          <Block
            at={[dir * 0.23, 0.27, 0.48]}
            size={[0.09, 0.24, 0.07]}
            color="#bbcbd6"
          />
          <Block
            at={[dir * 0.27, 0.64, -0.77]}
            size={[0.132, 0.08, 0.025]}
            color="#f25042"
          />
        </group>
      ))}
    </group>
  );
}
