import { useState } from "react";

export type Profile = "low" | "medium" | "high";
export const resolution = { low: 1, medium: 1.3, high: 1.7 };

function detect(): Profile | null {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return null;
    try {
      const debug = gl.getExtension("WEBGL_debug_renderer_info");
      // Use the driver hint locally only. A hidden device name is valid.
      const renderer = debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL);
      return renderer &&
        /swiftshader|llvmpipe|software rasterizer|softpipe/i.test(renderer)
        ? "low"
        : "medium";
    } finally {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch {
    return null;
  }
}

export function useGraphics() {
  const [initial] = useState(detect);
  const [profile, setProfile] = useState<Profile>(initial ?? "low");
  const [unavailable, fail] = useState(initial === null);
  return { profile, setProfile, unavailable, fail };
}
