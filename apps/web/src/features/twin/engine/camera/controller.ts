import type { Vec3 } from "../math/coordinates";

export type CameraPreset =
  "home" | "iso" | "top" | "front" | "side" | "focus" | "fit" | "in" | "out";

export interface SceneVolume {
  center: Vec3;
  widthM: number;
  depthM: number;
  heightM: number;
}

export interface CameraPose {
  position: Vec3;
  target: Vec3;
  zoom: number;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function computeCameraPose(
  volume: SceneVolume,
  viewport: { width: number; height: number },
  preset: CameraPreset,
  focusTarget?: Vec3 | null,
): CameraPose {
  const [cx, cy, cz] =
    preset === "focus" && focusTarget ? focusTarget : volume.center;
  const span = Math.max(volume.widthM, volume.depthM, volume.heightM, 6);
  const w = Math.max(1, viewport.width);
  const h = Math.max(1, viewport.height);

  if (preset === "top") {
    return {
      target: [cx, 0, cz],
      position: [cx, span * 1.9, cz + 0.05],
      zoom:
        0.85 *
        Math.min(
          w / Math.max(4, volume.widthM),
          h / Math.max(4, volume.depthM),
        ),
    };
  }
  if (preset === "front") {
    return {
      target: [cx, volume.heightM * 0.35, cz],
      position: [cx, volume.heightM * 0.4, cz + span * 1.8],
      zoom:
        0.85 *
        Math.min(
          w / Math.max(4, volume.widthM),
          h / Math.max(4, volume.heightM * 2),
        ),
    };
  }
  if (preset === "side") {
    return {
      target: [cx, volume.heightM * 0.35, cz],
      position: [cx + span * 1.8, volume.heightM * 0.4, cz],
      zoom:
        0.85 *
        Math.min(
          w / Math.max(4, volume.depthM),
          h / Math.max(4, volume.heightM * 2),
        ),
    };
  }
  if (preset === "focus" && focusTarget) {
    return {
      target: [cx, Math.max(0.8, cy), cz],
      position: [cx + 8, Math.max(0.8, cy) + 9, cz + 11],
      zoom: Math.min(w, h) / 9,
    };
  }
  // home / iso / fit
  return {
    target: [cx, volume.heightM * 0.2, cz],
    position: [cx + span * 0.95, span * 1.05, cz + span * 1.15],
    zoom:
      0.82 *
      Math.min(
        w / Math.max(6, volume.widthM * 0.9 + volume.depthM * 0.5),
        h /
          Math.max(
            6,
            (volume.widthM * 0.45 + volume.depthM * 0.75) * 0.8 +
              volume.heightM,
          ),
      ),
  };
}

export interface TwinHotkeyHandlers {
  onPreset: (preset: CameraPreset) => void;
  onClearSelection: () => void;
  onToggle2D?: () => void;
}

/**
 * Binds documented Twin Workbench keyboard shortcuts (UX3D-02, UX3D-04).
 * Automatically ignores keystrokes when focus is inside form controls.
 */
export function bindTwinHotkeys(
  container: HTMLElement | null,
  handlers: TwinHotkeyHandlers,
): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    const active = document.activeElement as HTMLElement | null;
    if (
      active &&
      (active.tagName === "INPUT" ||
        active.tagName === "TEXTAREA" ||
        active.tagName === "SELECT" ||
        active.isContentEditable)
    ) {
      return;
    }
    if (
      container &&
      active &&
      !container.contains(active) &&
      active !== document.body
    ) {
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    switch (event.key.toLowerCase()) {
      case "escape":
        handlers.onClearSelection();
        break;
      case "h":
      case "1":
        handlers.onPreset("iso");
        break;
      case "2":
        handlers.onPreset("top");
        break;
      case "3":
        handlers.onPreset("front");
        break;
      case "4":
        handlers.onPreset("side");
        break;
      case "f":
        handlers.onPreset("focus");
        break;
      case "+":
      case "=":
        handlers.onPreset("in");
        break;
      case "-":
        handlers.onPreset("out");
        break;
      case "p":
        handlers.onToggle2D?.();
        break;
    }
  };
  window.addEventListener("keydown", onKeyDown);
  return () => window.removeEventListener("keydown", onKeyDown);
}
