import type { GeoJSON } from "geojson";
import { useEffect, useRef, useState } from "react";
import {
  Map as RoadMap,
  Marker,
  LngLatBounds,
  setWorkerUrl,
  type GeoJSONSource,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-csp-worker.js?url";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Point, RouteScene, Trip } from "./routeScene";
setWorkerUrl(workerUrl);
export default function RouteMap({
  scene,
  trip,
  sample,
}: {
  scene: RouteScene;
  trip: Trip;
  sample?: { longitude?: number; latitude?: number };
}) {
  const container = useRef<HTMLDivElement>(null);
  const instance = useRef<RoadMap | null>(null);
  const [unavailable, fail] = useState(false),
    [selected, pick] = useState("");
  useEffect(() => {
    if (!container.current || unavailable) return;
    const host = container.current;
    let mounted = true;
    const lines = trip.segments.filter((p) => p.coordinates.length > 1);
    const points = trip.segments.flatMap((p) => p.coordinates);
    const bounds = new LngLatBounds();
    points.forEach((p) => bounds.extend(p));
    const feature = (coordinates: Point[], closed: boolean) => ({
      type: "Feature" as const,
      geometry: { type: "LineString" as const, coordinates },
      properties: { closed },
    });
    let map: RoadMap;
    try {
      map = new RoadMap({
        container: host,
        style: {
          version: 8,
          sources: {},
          layers: [
            {
              id: "background",
              type: "background",
              paint: { "background-color": "#0b1927" },
            },
          ],
        },
        bounds,
        fitBoundsOptions: { padding: 65, maxZoom: 17 },
        attributionControl: false,
        scrollZoom: false,
        renderWorldCopies: false,
      });
    } catch {
      queueMicrotask(() => fail(true));
      return;
    }
    instance.current = map;
    map.on("moveend", () => {
      host.dataset.zoom = String(map.getZoom());
      host.dataset.pitch = String(map.getPitch());
    });
    host.dataset.zoom = String(map.getZoom());
    map.on("webglcontextlost", () => fail(true));
    map.on("error", () => fail(true));
    map.once("load", () => {
      const roads = scene.graph.roads.map((r) =>
        feature(
          [scene.locate(r.source), scene.locate(r.target)],
          scene.closed.has(r.source + ">" + r.target),
        ),
      );
      map.addSource("network", {
        type: "geojson",
        data: { type: "FeatureCollection", features: roads },
      });
      map.addLayer({
        id: "network",
        source: "network",
        type: "line",
        paint: {
          "line-color": ["case", ["get", "closed"], "#fd9774", "#475f74"],
          "line-width": 2,
        },
      });
      const planned = lines.map((l) => feature(l.coordinates, false));
      map.addSource("planned", {
        type: "geojson",
        data: { type: "FeatureCollection", features: planned },
      });
      map.addLayer({
        id: "planned",
        source: "planned",
        type: "line",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": "#58e9cc", "line-width": 4 },
      });
      for (const code of new Set(
        trip.segments.flatMap((p) => [p.source, p.target]),
      )) {
        const element = document.createElement("button");
        element.type = "button";
        element.className = "route-marker";
        element.textContent = code;
        element.setAttribute("aria-label", code);
        element.onclick = () => pick(code);
        new Marker({ element }).setLngLat(scene.locate(code)).addTo(map);
      }
      map.once("idle", () => {
        void map
          .getSource<GeoJSONSource>("planned")
          ?.getData()
          .then((source: GeoJSON) => {
            if (mounted && source.type === "FeatureCollection")
              host.dataset.paths = JSON.stringify(
                source.features.map((f) =>
                  f.geometry?.type === "LineString"
                    ? f.geometry.coordinates
                    : [],
                ),
              );
          })
          .catch(() => {
            if (mounted) fail(true);
          });
      });
    });
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(host);
    return () => {
      mounted = false;
      instance.current = null;
      observer.disconnect();
      delete host.dataset.paths;
      map.remove();
    };
  }, [scene, trip, unavailable]);
  const lon = sample?.longitude,
    lat = sample?.latitude;
  useEffect(() => {
    if (!instance.current || lon == null || lat == null) return;
    const element = document.createElement("span");
    element.setAttribute("role", "img");
    element.setAttribute("aria-label", "Posição simulada");
    element.className = "simulated-sample";
    const marker = new Marker({ element })
      .setLngLat([lon, lat])
      .addTo(instance.current);
    return () => {
      marker.remove();
    };
  }, [scene, trip, lon, lat, unavailable]);
  const point = selected ? scene.locate(selected) : undefined;
  return (
    <>
      <div className="route-legend">
        Vias sintéticas · Trajeto planejado em turquesa ·{" "}
        {sample ? "Posição simulada em amarelo" : "Sem telemetria"}
        {point && (
          <strong>
            {selected} · {point.join(", ")} (lon, lat)
          </strong>
        )}
      </div>
      {unavailable ? (
        <p role="status">
          Mapa indisponível. Consulte os trechos, horários e distâncias na
          tabela.
        </p>
      ) : (
        <div className="route-stage">
          <div className="route-controls">
            <button
              type="button"
              aria-label="Aproximar"
              onClick={() => instance.current?.zoomIn()}
            >
              +
            </button>
            <button
              type="button"
              aria-label="Afastar"
              onClick={() => instance.current?.zoomOut()}
            >
              −
            </button>
            <button
              type="button"
              onClick={() => instance.current?.easeTo({ pitch: 50 })}
            >
              Inclinar
            </button>
            <button
              type="button"
              onClick={() => {
                const bounds = new LngLatBounds();
                trip.segments.forEach((s) =>
                  s.coordinates.forEach((p) => bounds.extend(p)),
                );
                instance.current?.fitBounds(bounds, {
                  padding: 65,
                  maxZoom: 17,
                  bearing: 0,
                  pitch: 0,
                });
              }}
            >
              Recentrar
            </button>
          </div>
          <div
            ref={container}
            className="route-map"
            data-testid="route-map"
            aria-label="Trajeto planejado na rede sintética"
          />
        </div>
      )}
    </>
  );
}
