import { describe, expect, it } from "vitest";
import { CommandHistory } from "./history";
import {
  alignEntities,
  createTemplateDoc,
  distributeEntities,
  getWorldPose,
  makeEntity,
  parseImportedSceneJson,
  reparentEntity,
  transformEntity,
} from "./editorModel";

describe("Scene Studio Command History & Spatial Operations (EDT-01..05)", () => {
  it("preserva o ponto salvo durante uma nova edição contínua", () => {
    const history = new CommandHistory({ x: 0 });
    history.push("mover", { x: 1 }, "x");
    history.markSaved();
    history.push("mover", { x: 2 }, "x");
    history.push("mover", { x: 3 }, "x");
    expect(history.isDirty()).toBe(true);
    expect(history.undo()).toEqual({ x: 1 });
    expect(history.isDirty()).toBe(false);
    expect(history.redo()).toEqual({ x: 3 });
  });

  it("supports >= 60 reversible undo/redo commands and drag gesture coalescing", () => {
    const initial = createTemplateDoc("empty", "Undo Test");
    const hist = new CommandHistory(initial, 100);

    let doc = initial;
    for (let i = 1; i <= 60; i++) {
      doc = {
        ...doc,
        entities: [
          ...doc.entities,
          makeEntity(
            `E-${i}`,
            "shipping-box",
            [i * 0.2, 0, 0],
            [0.6, 0.5, 0.5],
          ),
        ],
      };
      hist.push(`Inserir E-${i}`, doc);
    }
    expect(hist.undoDepth()).toBe(60);
    expect(hist.current().entities.length).toBe(60);
    expect(hist.isDirty()).toBe(true);

    // 60 undos restore exact initial state
    for (let i = 0; i < 60; i++) hist.undo();
    expect(hist.undoDepth()).toBe(0);
    expect(hist.current().entities.length).toBe(0);
    expect(hist.isDirty()).toBe(false);

    // 60 redos restore exact final state
    for (let i = 0; i < 60; i++) hist.redo();
    expect(hist.current().entities.length).toBe(60);

    // Coalescing continuous drag into a single undo step
    const beforeDrag = hist.undoDepth();
    hist.push("Arrastar", { ...hist.current(), name: "Drag-1" }, "drag-E-1");
    hist.push("Arrastar", { ...hist.current(), name: "Drag-2" }, "drag-E-1");
    hist.push("Arrastar", { ...hist.current(), name: "Drag-3" }, "drag-E-1");
    expect(hist.undoDepth()).toBe(beforeDrag + 1);
    expect(hist.current().name).toBe("Drag-3");
  });

  it("prevents hierarchy cycles, preserves world pose on reparent, and guards operational dimensions", () => {
    let doc = createTemplateDoc("empty");
    doc.entities = [
      makeEntity(
        "A",
        "pallet-rack",
        [10, 0, 0],
        [2.7, 4.6, 1.1],
        "OPERATIONAL",
      ),
      makeEntity(
        "B",
        "euro-pallet",
        [12, 1, 0],
        [1.2, 0.15, 1.0],
        "DECORATIVE",
      ),
    ];

    // Valid reparent B under A preserves world position [12, 1, 0]
    const rep = reparentEntity(doc, "B", "A", true);
    expect(rep.ok).toBe(true);
    doc = rep.doc;
    const worldB = getWorldPose(doc.entities, "B");
    expect(worldB.positionM[0]).toBeCloseTo(12, 5);
    expect(worldB.positionM[1]).toBeCloseTo(1, 5);

    // Cycle A -> B must be rejected
    const cycle = reparentEntity(doc, "A", "B", true);
    expect(cycle.ok).toBe(false);
    expect(cycle.error).toMatch(/Ciclo/);

    // Operational entity cannot be arbitrarily rescaled without explicit variant unlock
    const scaleDenied = transformEntity(doc, "A", { bboxM: [9, 9, 9] });
    expect(scaleDenied.ok).toBe(false);
  });

  it("aligns, distributes, and validates imported JSON safely", () => {
    let doc = createTemplateDoc("empty");
    doc.entities = [
      makeEntity("E1", "shipping-box", [0, 0, 4], [1, 1, 1]),
      makeEntity("E2", "shipping-box", [2, 0, -2], [1, 1, 1]),
      makeEntity("E3", "shipping-box", [10, 0, 8], [1, 1, 1]),
    ];
    doc = alignEntities(doc, ["E1", "E2", "E3"], "minZ");
    expect(doc.entities.every((e) => e.pose.positionM[2] === -2)).toBe(true);

    doc = distributeEntities(doc, ["E1", "E2", "E3"], "x");
    expect(
      doc.entities.find((e) => e.id === "E2")!.pose.positionM[0],
    ).toBeCloseTo(5, 3);

    const safeImport = parseImportedSceneJson(JSON.stringify(doc));
    expect(safeImport.ok).toBe(true);

    const malicious = parseImportedSceneJson(
      '{"boundsM":{"widthM":10},"entities":[],"uri":"https://evil.test/x"}',
    );
    expect(malicious.ok).toBe(false);
  });
});
