# Licenças de Assets 3D e Dependências Gráficas — Atlas Digital Twin Engine

Todos os modelos 3D gerados pelo pipeline procedural (`scripts/3d/build_assets.mjs`, 40 famílias / 120 binários GLB) são de autoria original do projeto Atlas Enterprise e licenciados sob **MIT**.

| Recurso | Origem | Licença | Observação |
|---|---|---|---|
| 40 famílias industriais GLB (`assets/3d/manifest/catalog.json`) | Procedural próprio (`scripts/3d/build_assets.mjs`) | MIT | Zero logotipos protegidos, zero URIs externas |
| Three.js (`0.187.0`) | `apps/web/package-lock.json` | MIT | Renderização WebGL2 |
| `@react-three/fiber` (`9.8.2`) / `@react-three/drei` (`10.7.9`) | `apps/web/package-lock.json` | MIT | Integração React + Three.js |
| MapLibre GL JS (`5.24.2`) | `apps/web/package-lock.json` | BSD-3-Clause | Mapa offline regional |
| `@dimforge/rapier3d-compat` (Onda 3D-03) | `apps/web/package-lock.json` | Apache-2.0 | Física 3D WASM experimental |
| Natural Earth 1:50M offline fixtures | `data/` | Public Domain | Mapa base sintético offline |
