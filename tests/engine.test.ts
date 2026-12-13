import assert from "node:assert/strict";
import test from "node:test";
import { createEngine } from "../src/index.js";
import type { ExecutionResult, ProjectSnapshot, Transform } from "@sina/contracts";

const origin: Transform = {
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0 },
  scale: { x: 1, y: 1, z: 1 }
};

function valueOf<T>(execution: ExecutionResult<T>): T {
  if (!execution.result.ok) {
    assert.fail(`${execution.result.error.code}: ${execution.result.error.message}`);
  }
  return execution.result.value;
}

test("creates, saves, reloads, inspects, and validates a complete project", async () => {
  const engine = createEngine();
  const createInput = {
    name: "Adventure",
    settings: { gravity: 9.8, tags: ["prototype"] },
    renderer: "forward",
    targetPlatform: "desktop"
  };
  const [firstCreate, duplicateCreate] = await Promise.all([
    engine.createProject(createInput, "create:adventure"),
    engine.createProject(createInput, "create:adventure")
  ]);
  const project = valueOf(firstCreate);
  assert.equal(valueOf(duplicateCreate).id, project.id);
  assert.equal(duplicateCreate.executionId, firstCreate.executionId);
  project.name = "Caller mutation";
  assert.equal(
    valueOf(await engine.getProject(project.id, "create:verify-isolation")).name,
    "Adventure"
  );

  const sceneOne = valueOf(
    await engine.createScene(
      {
        projectId: project.id,
        name: "Forest",
        settings: { lighting: "dynamic" },
        environment: { fog: true }
      },
      "scene:forest"
    )
  );
  const sceneTwo = valueOf(
    await engine.createScene(
      { projectId: project.id, name: "Cave" },
      "scene:cave"
    )
  );
  const playerInput = {
    sceneId: sceneOne.id,
    name: "Player",
    transform: origin,
    components: [{ type: "health", properties: { points: 100 } }],
    properties: { team: "blue" }
  };
  const player = valueOf(await engine.addEntity(playerInput, "entity:player"));
  const duplicatePlayer = valueOf(
    await engine.addEntity(playerInput, "entity:player")
  );
  assert.equal(duplicatePlayer.id, player.id);
  const tree = valueOf(
    await engine.addEntity(
      {
        sceneId: sceneOne.id,
        name: "Tree",
        transform: origin,
        components: [{ type: "mesh", properties: { asset: "tree.glb" } }]
      },
      "entity:tree"
    )
  );
  valueOf(
    await engine.addEntity(
      { sceneId: sceneTwo.id, name: "Crystal", transform: origin },
      "entity:crystal"
    )
  );

  const movedTransform: Transform = {
    ...origin,
    position: { x: 12, y: 3, z: -4 }
  };
  const movedPlayer = valueOf(
    await engine.updateEntity(
      {
        projectId: project.id,
        sceneId: sceneOne.id,
        entityId: player.id,
        transform: movedTransform,
        components: [{ type: "health", properties: { points: 150 } }]
      },
      "entity:player:move"
    )
  );
  assert.deepEqual(movedPlayer.transform, movedTransform);

  const saved = valueOf(await engine.saveProject(project.id, "project:save"));
  const serialized = JSON.stringify(saved);
  const reloadedSnapshot = JSON.parse(serialized) as ProjectSnapshot;
  const restoredEngine = createEngine();
  const restoredProject = valueOf(
    await restoredEngine.loadProject(reloadedSnapshot, "project:load")
  );
  assert.equal(restoredProject.id, project.id);
  assert.deepEqual(restoredProject.sceneIds, [sceneOne.id, sceneTwo.id]);

  const forest = valueOf(
    await restoredEngine.inspectScene(
      project.id,
      sceneOne.id,
      "inspect:forest"
    )
  );
  assert.deepEqual(restoredProject.settings, {
    gravity: 9.8,
    tags: ["prototype"]
  });
  assert.deepEqual(
    forest.entities.map(({ id }) => id).sort(),
    [player.id, tree.id].sort()
  );
  assert.deepEqual(
    forest.entities.find(({ id }) => id === player.id)?.transform,
    movedTransform
  );
  assert.deepEqual(
    forest.entities.find(({ id }) => id === player.id)?.components,
    [{ type: "health", properties: { points: 150 } }]
  );
  assert.deepEqual(
    forest.entities.find(({ id }) => id === player.id)?.properties,
    { team: "blue" }
  );
  assert.deepEqual(forest.scene.settings, { lighting: "dynamic" });
  assert.deepEqual(forest.scene.environment, { fog: true });

  const runtimeExecution = await restoredEngine.runProject(
    project.id,
    "run:adventure"
  );
  const runtime = valueOf(runtimeExecution);
  assert.equal(runtime.backend, "in-memory");
  assert.equal(runtime.rendered, false);
  assert.equal(runtime.validated, true);
  assert.equal(runtime.sceneCount, 2);
  assert.equal(runtime.entityCount, 3);
  assert.equal(runtimeExecution.state, "succeeded");
  assert.ok(runtimeExecution.executionId.startsWith("execution_"));
  assert.deepEqual(runtimeExecution.trace, [
    "accepted",
    "validated",
    "dispatch:runProject",
    "adapter:started",
    "completed"
  ]);
});

test("supports project, scene, and entity update and delete operations", async () => {
  const engine = createEngine();
  const project = valueOf(
    await engine.createProject(
      {
        name: "CRUD",
        settings: {},
        renderer: "forward",
        targetPlatform: "desktop"
      },
      "crud:project"
    )
  );
  const changedProject = valueOf(
    await engine.updateProject(
      { projectId: project.id, name: "CRUD Updated", settings: { quality: 2 } },
      "crud:project:update"
    )
  );
  assert.equal(changedProject.name, "CRUD Updated");
  assert.deepEqual(
    valueOf(await engine.getProject(project.id, "crud:project:get")).settings,
    { quality: 2 }
  );

  const scene = valueOf(
    await engine.createScene(
      { projectId: project.id, name: "Draft" },
      "crud:scene"
    )
  );
  const updatedScene = valueOf(
    await engine.updateScene(
      {
        projectId: project.id,
        sceneId: scene.id,
        name: "Final",
        environment: { exposure: 1.2 }
      },
      "crud:scene:update"
    )
  );
  assert.equal(updatedScene.name, "Final");

  const entity = valueOf(
    await engine.addEntity(
      {
        sceneId: scene.id,
        name: "Temporary",
        transform: origin,
        components: [{ type: "mesh", properties: {} }]
      },
      "crud:entity"
    )
  );
  const deletedEntity = valueOf(
    await engine.deleteEntity(
      project.id,
      scene.id,
      entity.id,
      "crud:entity:delete"
    )
  );
  assert.equal(deletedEntity.id, entity.id);
  const missingEntity = await engine.getEntity(
    project.id,
    scene.id,
    entity.id,
    "crud:entity:missing"
  );
  assert.equal(missingEntity.state, "failed");

  const cascadedEntity = valueOf(
    await engine.addEntity(
      { sceneId: scene.id, name: "Cascade", transform: origin },
      "crud:entity:cascade"
    )
  );
  const deletedScene = valueOf(
    await engine.deleteScene(
      project.id,
      scene.id,
      "crud:scene:delete"
    )
  );
  assert.equal(deletedScene.id, scene.id);
  assert.equal(
    (await engine.getEntity(
      project.id,
      scene.id,
      cascadedEntity.id,
      "crud:entity:cascaded"
    )).state,
    "failed"
  );

  const remainingScene = valueOf(
    await engine.createScene(
      { projectId: project.id, name: "Remaining" },
      "crud:scene:remaining"
    )
  );
  valueOf(
    await engine.addEntity(
      { sceneId: remainingScene.id, name: "Cascade project", transform: origin },
      "crud:entity:project-cascade"
    )
  );
  const deletedProject = valueOf(
    await engine.deleteProject(project.id, "crud:project:delete")
  );
  assert.equal(deletedProject.id, project.id);
  assert.equal(deletedProject.deletedCount, 2);
  assert.equal((await engine.getProject(project.id, "crud:project:missing")).state, "failed");
});

test("rejects invalid project, scene, entity references and key reuse", async () => {
  const engine = createEngine();
  const missingScene = await engine.createScene(
    { projectId: "missing-project", name: "Nowhere" },
    "invalid:scene"
  );
  assert.equal(missingScene.state, "failed");
  assert.equal(
    missingScene.result.ok ? "" : missingScene.result.error.code,
    "NOT_FOUND"
  );

  const project = valueOf(
    await engine.createProject(
      {
        name: "References",
        settings: {},
        renderer: "forward",
        targetPlatform: "desktop"
      },
      "references:project"
    )
  );
  const scene = valueOf(
    await engine.createScene(
      { projectId: project.id, name: "Only Scene" },
      "references:scene"
    )
  );
  const missingEntity = await engine.addEntity(
    { sceneId: "missing-scene", name: "Ghost", transform: origin },
    "invalid:entity"
  );
  assert.equal(missingEntity.state, "failed");
  assert.equal(
    missingEntity.result.ok ? "" : missingEntity.result.error.code,
    "NOT_FOUND"
  );
  const invalidTransform = await engine.addEntity(
    {
      sceneId: scene.id,
      name: "Invalid",
      transform: {
        position: { x: Number.NaN, y: 0, z: 0 },
        rotation: origin.rotation,
        scale: origin.scale
      }
    },
    "invalid:transform"
  );
  assert.equal(invalidTransform.state, "failed");
  assert.equal(
    invalidTransform.result.ok ? "" : invalidTransform.result.error.code,
    "VALIDATION_ERROR"
  );

  const entity = valueOf(
    await engine.addEntity(
      { sceneId: scene.id, name: "Object", transform: origin },
      "references:entity"
    )
  );
  const badUpdate = await engine.updateEntity(
    {
      projectId: "wrong-project",
      sceneId: scene.id,
      entityId: entity.id,
      name: "Wrongly Updated"
    },
    "invalid:update"
  );
  assert.equal(badUpdate.state, "failed");
  assert.equal(
    badUpdate.result.ok ? "" : badUpdate.result.error.code,
    "NOT_FOUND"
  );
  assert.equal(
    valueOf(await engine.getEntity(project.id, scene.id, entity.id, "read:entity"))
      .name,
    "Object"
  );

  const keyConflict = await engine.createProject(
    {
      name: "Different",
      settings: {},
      renderer: "forward",
      targetPlatform: "desktop"
    },
    "references:project"
  );
  assert.equal(keyConflict.state, "failed");
  assert.equal(
    keyConflict.result.ok ? "" : keyConflict.result.error.code,
    "CONFLICT"
  );
});

test("rejects malformed project data without partially loading it", async () => {
  const source = createEngine();
  const project = valueOf(
    await source.createProject(
      {
        name: "Snapshot",
        settings: {},
        renderer: "forward",
        targetPlatform: "desktop"
      },
      "snapshot:project"
    )
  );
  const scene = valueOf(
    await source.createScene(
      { projectId: project.id, name: "Scene" },
      "snapshot:scene"
    )
  );
  valueOf(
    await source.addEntity(
      { sceneId: scene.id, name: "Entity", transform: origin },
      "snapshot:entity"
    )
  );
  const snapshot = valueOf(await source.saveProject(project.id, "snapshot:save"));
  const invalid = structuredClone(snapshot);
  invalid.scenes[0]!.scene.projectId = "wrong-project";

  const destination = createEngine();
  const rejected = await destination.loadProject(invalid, "snapshot:invalid");
  assert.equal(rejected.state, "failed");
  assert.equal(
    rejected.result.ok ? "" : rejected.result.error.code,
    "INTEGRITY_ERROR"
  );
  const loaded = valueOf(
    await destination.loadProject(snapshot, "snapshot:valid")
  );
  assert.equal(loaded.id, project.id);
  assert.equal(
    valueOf(
      await destination.inspectScene(project.id, scene.id, "snapshot:inspect")
    ).entities.length,
    1
  );
});
