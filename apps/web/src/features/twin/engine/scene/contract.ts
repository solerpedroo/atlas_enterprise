import { z } from "../../../../validation";

const component = z.number().min(-10000).max(10000);
const vector = z.tuple([component, component, component]);
const unit = z.number().min(-1).max(1);
const revision = z.int().nonnegative();
export const entity = z.object({
  id: z.guid(),
  domainRef: z.object({type:z.string().min(1),id:z.guid()}),
  classification: z.literal("OPERATIONAL"),
  assetRef: z.string().min(1),
  assetVersion: z.string().min(1),
  pose: z.object({
    positionM: vector,
    rotationQuat: z.tuple([unit,unit,unit,unit]).refine(q => Math.abs(Math.hypot(...q)-1)<1e-6),
  }),
  bboxM: vector.refine(v=>v.every(n=>n>0)),
  state: z.string().min(1),
  provenance: z.enum(["OBSERVED","SIMULATED","ESTIMATED","STATIC"]),
  entityRevision:revision
});

export type Scope = {tenant:string;site:string};
export function factoryContract({tenant,site}: Scope) {
  const sceneId="factory/"+site;
  const scope=z.object({
    schemaVersion:z.literal(2),
    tenantId:z.literal(z.guid().parse(tenant)),
    siteId:z.literal(z.guid().parse(site)),
    context:z.literal("OPERATIONAL"),
    cursor:z.string().regex(/^(0|[1-9]\d{0,15})$/),
    logicalTimeMs:z.int().min(0).max(8640000000000000),
    layoutVersion:z.literal("factory-grid-v1"),
    assetManifestVersion:z.literal("factory-procedural-v1"),
    cause:z.string(),
    runId:z.never().optional(),
  });
  return {
    snapshot:scope.extend({
      sceneId:z.literal(sceneId), coordinateFrameId:z.literal("site/"+site),
      sceneRevision:revision,
    }),
    invalidation:scope.extend({
      aggregateId:z.literal(sceneId),eventId:z.string(),correlationId:z.guid(),sequence:revision,
    }).refine(e => e.cursor===String(e.sequence) && e.eventId===tenant+"/"+sceneId+"/"+e.cursor)
  };
}

export function reconciliation(type:string | undefined, id:string | undefined, sequence:number, cursor?:number) {
  if ((type!=="snapshot" && type!=="change") || id!==String(sequence))
    throw new Error("Evento incompatível.");
  if(type==="snapshot") return "refresh";
  if(cursor!==undefined && sequence<=cursor) return "ignore";
  return cursor!==undefined && sequence===cursor+1 ? "advance" : "refresh";
}
