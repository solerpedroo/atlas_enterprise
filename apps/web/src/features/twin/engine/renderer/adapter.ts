import type { BufferGeometry, Material, Object3D, Texture } from "three";

export type GraphicsProfile = "low" | "medium" | "high" | "fallback";

export interface ProfileConfig {
  dpr: number;
  shadows: boolean;
  shadowMapSize: number;
  antialias: boolean;
  maxDynamicBodies: number;
  lodDistanceScale: number;
  weatherEffects: boolean;
}

export const PROFILE_CONFIGS: Record<
  Exclude<GraphicsProfile, "fallback">,
  ProfileConfig
> = {
  low: {
    dpr: 1,
    shadows: false,
    shadowMapSize: 512,
    antialias: false,
    maxDynamicBodies: 40,
    lodDistanceScale: 0.65,
    weatherEffects: false,
  },
  medium: {
    dpr: 1.3,
    shadows: true,
    shadowMapSize: 1024,
    antialias: true,
    maxDynamicBodies: 120,
    lodDistanceScale: 1.0,
    weatherEffects: true,
  },
  high: {
    dpr: 1.7,
    shadows: true,
    shadowMapSize: 2048,
    antialias: true,
    maxDynamicBodies: 200,
    lodDistanceScale: 1.4,
    weatherEffects: true,
  },
};

export interface RendererCapabilities {
  webgl2: boolean;
  softwareRenderer: boolean;
  rendererLabel: string;
  vendorLabel: string;
  recommendedProfile: GraphicsProfile;
}

export function detectRendererCapabilities(): RendererCapabilities {
  if (typeof document === "undefined") {
    return {
      webgl2: false,
      softwareRenderer: false,
      rendererLabel: "Headless/No-DOM",
      vendorLabel: "N/A",
      recommendedProfile: "fallback",
    };
  }
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    if (!gl) {
      return {
        webgl2: false,
        softwareRenderer: false,
        rendererLabel: "WebGL2 indisponível",
        vendorLabel: "N/A",
        recommendedProfile: "fallback",
      };
    }
    try {
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      const renderer = String(
        dbg
          ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)
          : gl.getParameter(gl.RENDERER),
      );
      const vendor = String(
        dbg
          ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL)
          : gl.getParameter(gl.VENDOR),
      );
      const software =
        /swiftshader|llvmpipe|software rasterizer|softpipe/i.test(renderer);
      return {
        webgl2: true,
        softwareRenderer: software,
        rendererLabel: renderer,
        vendorLabel: vendor,
        recommendedProfile: software ? "low" : "medium",
      };
    } finally {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch {
    return {
      webgl2: false,
      softwareRenderer: false,
      rendererLabel: "Erro de contexto WebGL2",
      vendorLabel: "N/A",
      recommendedProfile: "fallback",
    };
  }
}

/**
 * Recursively disposes Three.js geometries, materials, and attached textures to prevent GPU/heap leaks
 * across repeated scene switches (ASSET-07, PERF3D-09).
 */
export function disposeObject3D(root: Object3D): void {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();

  root.traverse((obj) => {
    const mesh = obj as Object3D & {
      geometry?: BufferGeometry;
      material?: Material | Material[];
    };
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (mesh.material) {
      const mats = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      for (const m of mats) {
        materials.add(m);
        for (const value of Object.values(
          m as unknown as Record<string, unknown>,
        )) {
          if (value && typeof value === "object" && "isTexture" in value) {
            textures.add(value as Texture);
          }
        }
      }
    }
  });

  for (const t of textures) t.dispose();
  for (const m of materials) m.dispose();
  for (const g of geometries) g.dispose();
}
