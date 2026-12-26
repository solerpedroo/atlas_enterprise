import type { StyleSpecification } from "maplibre-gl";
/** Offline geographic reference only. All operational layers come from Core. */
export function regionalMap(): StyleSpecification {
  return {
    version: 8,
    sources: {
      region: {
        type: "geojson",
        data: location.origin + "/regional.geojson",
        maxzoom: 9,
      },
    },
    layers: [
      {
        id: "background",
        type: "background",
        paint: { "background-color": "#0a1929" },
      },
      {
        id: "land",
        type: "fill",
        source: "region",
        paint: {
          "fill-color": "#183247",
          "fill-opacity": ["interpolate", ["linear"], ["zoom"], 7, 1, 11, 0.45],
        },
      },
      {
        id: "coast",
        type: "line",
        source: "region",
        paint: {
          "line-color": "#487088",
          "line-width": 1.25,
          "line-opacity": ["interpolate", ["linear"], ["zoom"], 8, 0.9, 11, 0],
        },
      },
    ],
  };
}
