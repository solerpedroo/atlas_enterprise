import type { WarehouseMap } from "./warehouseMap";
import { regionalMap } from "./regionalMap";
import { useEffect, useRef, useState } from "react";
import {
  Map as AtlasMap,
  Popup,
  Marker,
  ScaleControl,
  LngLatBounds,
  setWorkerUrl,
  type GeoJSONSource,
} from "maplibre-gl";
import worker from "maplibre-gl/dist/maplibre-gl-csp-worker.js?url";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  position,
  type Site,
  type WarehouseShape,
  type NetworkScene,
} from "./networkScene";
import type { Point } from "./routeScene";

setWorkerUrl(worker);
export type JourneyLayer = {
  paths: Point[][];
  truck?: { code: string; coordinate: Point };
};
type Props = {
  scene: NetworkScene;
  building?: WarehouseShape;
  interior?: WarehouseMap;
  selected?: Site;
  select: (id: string) => void;
  journey?: JourneyLayer;
  inspect: () => void;
};

export default function NetworkMap({
  scene,
  building,
  interior,
  selected,
  select,
  journey,
  inspect,
}: Props) {
  const node = useRef<HTMLDivElement>(null);
  const instance = useRef<AtlasMap | null>(null);
  const fit = useRef<() => void>(() => {});
  const follow = useRef<() => void>(() => {});
  const [failed, fail] = useState(false);
  const [cutaway, setCutaway] = useState(true);
  const open = useRef(true);
  const changeCutaway = useRef<((show: boolean) => void) | null>(null);
  useEffect(() => {
    if (failed || !node.current) return;
    const host = node.current;
    let live = true;
    const labels = new Map<number, Marker>();
    let map: AtlasMap;
    try {
      const bounds = new LngLatBounds();
      const hubs = scene.nodes.map((s) => {
        const coordinates = position(s);
        bounds.extend(coordinates);
        return {
          type: "Feature" as const,
          geometry: { type: "Point" as const, coordinates },
          properties: { id: s.id, active: s.active, kind: s.kind },
        };
      });
      const line = (coordinates: Point[], mode: string, eligible = true) => ({
        type: "Feature" as const,
        geometry: { type: "LineString" as const, coordinates },
        properties: { mode, eligible },
      });
      const links = scene.links.map(({ lane, source, destination }) =>
        line(
          [position(source), position(destination)],
          lane.mode,
          lane.eligible,
        ),
      );
      const itinerary = new LngLatBounds();
      const paths = (journey?.paths ?? [])
        .filter((p) => p.length > 1)
        .map((path) => {
          for (const xy of path) {
            bounds.extend(xy);
            itinerary.extend(xy);
          }
          return line(path, "PLAN");
        });
      const view = {
        padding: { top: 110, right: 78, bottom: 76, left: 78 },
        maxZoom: 17,
      };
      map = new AtlasMap({
        container: host,
        style: regionalMap(),
        bounds: paths.length ? itinerary : bounds,
        fitBoundsOptions: view,
        attributionControl: false,
        renderWorldCopies: false,
        scrollZoom: false,
      });
      fit.current = () =>
        map.fitBounds(bounds, { ...view, pitch: 0, bearing: 0, duration: 350 });
      follow.current = () =>
        map.fitBounds(itinerary, {
          ...view,
          pitch: 0,
          bearing: 0,
          duration: 350,
        });
      map.addControl(new ScaleControl({ unit: "metric" }), "bottom-left");
      instance.current = map;
      map.on("moveend", () => {
        host.dataset.pitch = String(map.getPitch());
        host.dataset.zoom = String(map.getZoom());
      });
      map.on("webglcontextlost", () => fail(true));
      map.on("error", () => fail(true));
      map.once("load", () => {
        map.addSource("sites", {
          type: "geojson",
          data: { type: "FeatureCollection", features: hubs },
          cluster: true,
          clusterRadius: 40,
          clusterMaxZoom: 14,
        });
        map.addSource("links", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [...links, ...paths] },
        });
        for (const [mode, color] of [
          ["ROAD", "#7ba1b8"],
          ["SEA", "#b59afd"],
          ["PLAN", "#52e9c4"],
        ] as const) {
          map.addLayer({
            id: mode,
            layout: { "line-cap": "round", "line-join": "round" },
            source: "links",
            type: "line",
            filter: ["==", ["get", "mode"], mode],
            paint: {
              "line-color": ["case", ["get", "eligible"], color, "#e8947d"],
              "line-width": mode === "PLAN" ? 4 : 2,
              ...(mode === "SEA" ? { "line-dasharray": [3, 3] } : {}),
            },
          });
        }
        map.addLayer({
          id: "groups",
          source: "sites",
          type: "circle",
          filter: ["has", "point_count"],
          paint: {
            "circle-color": "#1a4d58",
            "circle-stroke-color": "#74e6cf",
            "circle-stroke-width": 2,
            "circle-radius": [
              "step",
              ["get", "point_count"],
              12,
              10,
              17,
              50,
              22,
            ],
          },
        });
        map.addLayer({
          id: "individual",
          source: "sites",
          type: "circle",
          filter: ["!", ["has", "point_count"]],
          paint: {
            "circle-radius": 7,
            "circle-stroke-width": 2,
            "circle-stroke-color": "#0b1927",
            "circle-color": ["case", ["get", "active"], "#52e9c4", "#e8947d"],
          },
        });
        for (const id of ["individual", "groups"]) {
          map.on("mouseenter", id, () => {
            map.getCanvas().style.cursor = "pointer";
          });
          map.on("mouseleave", id, () => {
            map.getCanvas().style.cursor = "";
          });
        }
        map.on("click", "individual", (e) => {
          const id = e.features?.[0]?.properties.id;
          if (typeof id === "string") select(id);
        });
        map.on("click", "groups", (e) => {
          const group = e.features?.[0];
          if (group?.geometry.type !== "Point") return;
          const center = group.geometry.coordinates as Point;
          void map
            .getSource<GeoJSONSource>("sites")
            ?.getClusterExpansionZoom(Number(group.properties.cluster_id))
            .then((zoom) => {
              if (live) map.easeTo({ center, zoom });
            })
            .catch(() => {
              if (live) fail(true);
            });
        });
        map.on("idle", () => {
          if (!live) return;
          const visible = new Set<number>();
          const clusters = map.queryRenderedFeatures({ layers: ["groups"] });
          for (const group of clusters) {
            if (group.geometry.type !== "Point" || visible.size >= 250)
              continue;
            const id = Number(group.properties.cluster_id);
            visible.add(id);
            if (labels.has(id)) continue;
            const count = document.createElement("span");
            count.className = "network-count";
            count.setAttribute("aria-hidden", "true");
            count.textContent = String(
              group.properties.point_count_abbreviated,
            );
            labels.set(
              id,
              new Marker({ element: count })
                .setLngLat(group.geometry.coordinates as Point)
                .addTo(map),
            );
          }
          for (const [id, marker] of labels)
            if (!visible.has(id)) {
              marker.remove();
              labels.delete(id);
            }
        });
        if (building) {
          const box = new LngLatBounds();
          for (const corner of building.geometry.coordinates[0]!)
            box.extend(corner);
          map.addSource("warehouse", {
            type: "geojson",
            data: building,
            tolerance: 0,
            maxzoom: 20,
          });
          map.addLayer({
            id: "warehouse",
            source: "warehouse",
            type: "fill-extrusion",
            paint: {
              "fill-extrusion-height": interior ? 0.008 : ["get", "height"],
              "fill-extrusion-color": interior ? "#587087" : "#56dcc7",
              "fill-extrusion-opacity": 1,
            },
          });
          if (interior) {
            map.addSource("addresses", {
              type: "geojson",
              data: interior.data,
              maxzoom: 20,
              tolerance: 0,
            });
            map.addLayer({
              id: "addresses",
              source: "addresses",
              type: "fill-extrusion",
              minzoom: 15,
              paint: {
                "fill-extrusion-color": ["get", "color"],
                "fill-extrusion-base": ["get", "base"],
                "fill-extrusion-height": ["get", "top"],
              },
            });
            const popup = new Popup({
              closeButton: false,
              className: "location-popup",
            });
            const showInterior = (visible: boolean) => {
              popup.remove();
              map.setLayoutProperty(
                "addresses",
                "visibility",
                visible ? "visible" : "none",
              );
              map.setPaintProperty(
                "warehouse",
                "fill-extrusion-height",
                visible ? 0.008 : building.properties.height,
              );
              map.setPaintProperty(
                "warehouse",
                "fill-extrusion-color",
                visible ? "#587087" : "#56dcc7",
              );
            };
            changeCutaway.current = showInterior;
            if (!open.current) showInterior(false);
            map.on("click", "addresses", (e) => {
              const text = e.features?.[0]?.properties.description;
              if (typeof text === "string" && text)
                popup.setLngLat(e.lngLat).setText(text).addTo(map);
            });
            map.on("mouseenter", "addresses", () => {
              map.getCanvas().style.cursor = "pointer";
            });
            map.on("mouseleave", "addresses", () => {
              map.getCanvas().style.cursor = "";
            });
          }
          const camera = map.cameraForBounds(box, {
            bearing: -27,
            maxZoom: 21,
            padding: Math.max(
              8,
              Math.min(100, host.clientWidth * 0.19, host.clientHeight * 0.2),
            ),
          });
          if (camera) {
            const size = building.properties;
            const zoom = Math.min(
              21,
              (camera.zoom ?? 20) +
                (size.height < Math.min(size.width, size.depth) * 0.55 &&
                host.clientWidth > 500
                  ? 0.38
                  : 0),
            );
            const center = () => map.jumpTo({ ...camera, zoom, pitch: 52 });
            fit.current = center;
            center();
          }
        }
        map.once("idle", () => {
          if (!live) return;
          if (building) {
            const [feature] = map.queryRenderedFeatures({
              layers: ["warehouse"],
            });
            if (feature)
              host.dataset.warehouse = JSON.stringify(feature.properties);
          }
          host.dataset.sites = String(hubs.length);
          host.dataset.links = String(links.length);
          host.dataset.legs = String(paths.length);
          host.dataset.groups = String(
            map.queryRenderedFeatures({ layers: ["groups"] }).length,
          );
        });
      });
    } catch {
      queueMicrotask(() => {
        if (live) fail(true);
      });
      return () => {
        live = false;
      };
    }
    const observe = new ResizeObserver(() => map.resize());
    observe.observe(host);
    return () => {
      live = false;
      observe.disconnect();
      labels.forEach((marker) => marker.remove());
      changeCutaway.current = null;
      map.remove();
      instance.current = null;
      for (const key of [
        "sites",
        "links",
        "legs",
        "groups",
        "warehouse",
        "pitch",
        "zoom",
      ])
        delete host.dataset[key];
    };
  }, [scene, failed, select, journey, building, interior]);
  useEffect(() => {
    const map = instance.current;
    if (!map || !selected || failed || building) return;
    const badge = document.createElement("span");
    badge.className = "network-pin";
    badge.setAttribute("aria-hidden", "true");
    badge.textContent = selected.code;
    const marker = new Marker({
      element: badge,
      anchor: "bottom",
      offset: [0, -24],
    })
      .setLngLat(position(selected))
      .addTo(map);
    return () => {
      marker.remove();
    };
  }, [scene, selected, failed, journey, building]);
  useEffect(() => {
    const map = instance.current,
      truck = journey?.truck;
    if (!map || !truck || failed) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "network-truck";
    button.textContent = truck.code + " · Simulação";
    button.setAttribute("aria-label", button.textContent);
    button.onclick = inspect;
    const marker = new Marker({
      element: button,
      anchor: "top",
      offset: [0, 8],
    })
      .setLngLat(truck.coordinate)
      .addTo(map);
    return () => {
      marker.remove();
    };
  }, [scene, failed, journey, inspect, building]);
  if (failed)
    return (
      <div role="status" className="network-offline">
        Mapa indisponível. Consulte as unidades e ligações na lista.
        <button onClick={() => fail(false)}>Reabrir mapa</button>
      </div>
    );
  return (
    <div className="network-layer">
      <small className="map-credit">Base regional · Natural Earth 1:50M</small>
      <div
        className="network-stage"
        data-testid="network-map"
        aria-label="Mapa esquemático das unidades"
        ref={node}
      />
      <div className="network-controls">
        <button
          aria-label="Aproximar rede"
          onClick={() => instance.current?.zoomIn()}
        >
          +
        </button>
        <button
          aria-label="Afastar rede"
          onClick={() => instance.current?.zoomOut()}
        >
          −
        </button>
        <button onClick={() => instance.current?.easeTo({ pitch: 50 })}>
          Inclinar
        </button>
        <button onClick={() => fit.current()}>Recentrar</button>
        {journey?.paths.some((p) => p.length > 1) && (
          <button onClick={() => follow.current()}>Focar trajeto</button>
        )}
        {interior && (
          <button
            aria-pressed={cutaway}
            onClick={() => {
              const next = !cutaway;
              open.current = next;
              changeCutaway.current?.(next);
              setCutaway(next);
            }}
          >
            Interior
          </button>
        )}
        {selected && (
          <button
            onClick={() =>
              instance.current?.easeTo({ center: position(selected), zoom: 15 })
            }
          >
            Focar unidade
          </button>
        )}
      </div>
    </div>
  );
}
