import { useEffect, useMemo } from "react";
import { useThree } from "@react-three/fiber";
import {
  ACESFilmicToneMapping,
  CanvasTexture,
  PMREMGenerator,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const envCache = new WeakMap<WebGLRenderer, Texture>();

/**
 * 100% offline procedural HDR Studio IBL + ACES Filmic tone mapping + 3-point industrial rim lighting.
 * Enables realistic specular reflections on brushed aluminum, chrome piston rods, painted bevels, and tinted glass
 * without loading any external .hdr network assets (ASSET-06, UX3D-01, Wave 3D-16).
 */
export function StudioEnvironment({
  radius = 28,
  center = [0, 0, 0] as [number, number, number],
  envIntensity = 0.85,
  keyIntensity = 1.65,
  keyColor = "#fff6ea",
  ambientIntensity = 0.45,
  shadows = true,
  sunPosition,
}: {
  radius?: number;
  center?: [number, number, number];
  envIntensity?: number;
  keyIntensity?: number;
  keyColor?: string;
  ambientIntensity?: number;
  shadows?: boolean;
  sunPosition?: [number, number, number];
}) {
  const { gl, scene, invalidate } = useThree();

  useEffect(() => {
    gl.toneMapping = ACESFilmicToneMapping;
    gl.toneMappingExposure = 0.98;

    let envTex = envCache.get(gl);
    if (!envTex) {
      const pmrem = new PMREMGenerator(gl);
      pmrem.compileEquirectangularShader();
      const room = new RoomEnvironment();
      envTex = pmrem.fromScene(room, 0.04).texture;
      room.dispose();
      pmrem.dispose();
      envCache.set(gl, envTex);
    }

    const prevEnv = scene.environment;
    scene.environment = envTex;
    if ("environmentIntensity" in scene) {
      (
        scene as unknown as { environmentIntensity: number }
      ).environmentIntensity = envIntensity * 0.66;
    }
    invalidate();

    return () => {
      scene.environment = prevEnv;
    };
  }, [gl, scene, envIntensity, invalidate]);

  const keyPos: [number, number, number] = sunPosition ?? [
    center[0] + radius * 0.9,
    Math.max(10, radius * 1.15),
    center[2] + radius * 0.75,
  ];
  const fillPos: [number, number, number] = [
    center[0] - radius * 0.95,
    Math.max(7, radius * 0.65),
    center[2] - radius * 0.55,
  ];
  const rimPos: [number, number, number] = [
    center[0] - radius * 0.3,
    Math.max(6, radius * 0.8),
    center[2] - radius * 1.15,
  ];
  const shadowExtent = Math.min(80, Math.max(12, radius * 1.2));

  return (
    <>
      <hemisphereLight
        args={["#d8ecff", "#13202e", Math.max(0.22, ambientIntensity * 0.78)]}
      />
      <directionalLight
        position={keyPos}
        intensity={keyIntensity * 0.84}
        color={keyColor}
        castShadow={shadows}
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
        shadow-camera-left={-shadowExtent}
        shadow-camera-right={shadowExtent}
        shadow-camera-top={shadowExtent}
        shadow-camera-bottom={-shadowExtent}
        shadow-camera-near={1}
        shadow-camera-far={Math.max(120, radius * 5)}
      />
      {/* Cool sky fill opposite the warm key light */}
      <directionalLight position={fillPos} intensity={0.42} color="#9bc7f8" />
      {/* Subtle Atlas teal rim light to separate dark steel contours cleanly */}
      <directionalLight position={rimPos} intensity={0.32} color="#5ef3d3" />
    </>
  );
}

/**
 * Generates a deterministic, cached procedural industrial epoxy/concrete tile floor texture
 * on an offscreen 2D canvas (zero external assets, cleanly disposed).
 */
export function useIndustrialFloorTexture(
  variant: "concrete" | "asphalt" | "datacenter" = "concrete",
  repeat = 12,
): CanvasTexture | null {
  const tex = useMemo(() => {
    if (typeof document === "undefined") return null;
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const baseBg =
      variant === "asphalt"
        ? "#192028"
        : variant === "datacenter"
          ? "#172534"
          : "#1d2c3b";
    ctx.fillStyle = baseBg;
    ctx.fillRect(0, 0, size, size);

    // Deterministic micro-grain concrete/epoxy speckle
    let seed =
      variant === "asphalt" ? 1337 : variant === "datacenter" ? 4096 : 2026;
    const nextRand = () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    for (let i = 0; i < 1600; i++) {
      const x = Math.floor(nextRand() * size);
      const y = Math.floor(nextRand() * size);
      const bright = nextRand() > 0.5;
      ctx.fillStyle = bright ? "rgba(255,255,255,0.032)" : "rgba(0,0,0,0.06)";
      ctx.fillRect(x, y, 2, 2);
    }

    // Precision slab expansion joints / raised floor tile seams
    ctx.strokeStyle =
      variant === "datacenter"
        ? "rgba(94,243,211,0.14)"
        : "rgba(148,176,204,0.14)";
    ctx.lineWidth = variant === "datacenter" ? 2 : 1.5;
    const step = variant === "datacenter" ? 64 : 128;
    for (let p = 0; p < size; p += step) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }

    if (variant === "datacenter") {
      // Subtle perforated cold-aisle airflow tile dots
      ctx.fillStyle = "rgba(10,18,28,0.35)";
      for (let gx = 16; gx < size; gx += 64) {
        for (let gy = 16; gy < size; gy += 64) {
          for (let dx = 0; dx < 32; dx += 8) {
            for (let dy = 0; dy < 32; dy += 8) {
              ctx.fillRect(gx + dx, gy + dy, 3, 3);
            }
          }
        }
      }
    }

    const t = new CanvasTexture(canvas);
    t.colorSpace = SRGBColorSpace;
    t.wrapS = RepeatWrapping;
    t.wrapT = RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  }, [variant, repeat]);

  useEffect(() => {
    return () => {
      tex?.dispose();
    };
  }, [tex]);

  return tex;
}
