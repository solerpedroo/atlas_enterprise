#!/usr/bin/env node
/**
 * Generates docs/3d/ASSET_REGISTRY.md directly from the verified assets/3d/manifest/catalog.json
 * so every family ID, license, dimension, LOD triangle count, size, joint, socket, and SHA-256 is real.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "../..");
const manifest = JSON.parse(
  readFileSync(resolve(ROOT, "assets/3d/manifest/catalog.json"), "utf8"),
);

const lines = [
  "# Registro de Assets 3D — `ASSET_REGISTRY` (`ASSET-01`–`ASSET-08`)",
  "",
  `Gerado automaticamente a partir de \`assets/3d/manifest/catalog.json\` (\`${manifest.manifestVersion}\`, gerador \`${manifest.generator}\`).`,
  "",
  `- **Famílias verificadas:** ${manifest.familyCount} (mínimo obrigatório: 38)`,
  `- **Total de binários GLB (LOD0/LOD1/LOD2):** ${manifest.familyCount * 3}`,
  `- **Tamanho total do catálogo:** ${(manifest.totalBytes / 1024).toFixed(1)} KiB (orçamento: ≤ 250 MiB)`,
  `- **Licença:** ${manifest.license}`,
  `- **Unidade / Eixo / Pivô:** metros (\`m\`), \`Y-up\`, mão direita, pivô \`[0, 0, 0]\``,
  "",
  "## Catálogo completo",
  "",
  "| Família | Grupo | Nome | Dimensões (m) | Tris LOD0 / LOD1 / LOD2 | LOD0 KiB | Juntas | Sockets | Clips | SHA-256 (LOD0) |",
  "|---|---|---|---|---|---:|---|---|---|---|",
];

for (const f of manifest.families) {
  const [l0, l1, l2] = f.lods;
  lines.push(
    `| \`${f.id}\` | ${f.familyGroup} | ${f.displayName} | ${f.bboxM.join(" × ")} | ${l0.triangles} / ${l1.triangles} / ${l2.triangles} | ${(l0.sizeBytes / 1024).toFixed(1)} | ${f.joints.length ? f.joints.map((j) => j.name).join(", ") : "—"} | ${f.sockets.length ? f.sockets.map((s) => s.name).join(", ") : "—"} | ${f.clips.length ? f.clips.join(", ") : "—"} | \`${l0.sha256.slice(0, 12)}\` |`,
  );
}

lines.push("");
writeFileSync(resolve(ROOT, "docs/3d/ASSET_REGISTRY.md"), lines.join("\n"), "utf8");
console.log(`Updated docs/3d/ASSET_REGISTRY.md with ${manifest.familyCount} families.`);
