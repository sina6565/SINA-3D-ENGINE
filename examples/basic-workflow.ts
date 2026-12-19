import { createEngine } from "../src/index.js";
import type { ExecutionResult } from "@sina/contracts";

function valueOf<T>(execution: ExecutionResult<T>): T {
  if (!execution.result.ok) {
    throw new Error(
      `${execution.result.error.code}: ${execution.result.error.message}`
    );
  }
  return execution.result.value;
}

const engine = createEngine();
const project = valueOf(
  await engine.createProject(
    {
      name: "First SINA Game",
      settings: { physics: "default", version: 1 },
      renderer: "forward",
      targetPlatform: "desktop"
    },
    "project:first"
  )
);
const scene = valueOf(
  await engine.createScene(
    {
      projectId: project.id,
      name: "Main",
      environment: { background: "sky" }
    },
    "scene:main"
  )
);
const entity = valueOf(
  await engine.addEntity(
    {
      sceneId: scene.id,
      name: "Player",
      transform: {
        position: { x: 0, y: 1, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 }
      },
      components: [{ type: "camera-follow-target", properties: { active: true } }]
    },
    "entity:player"
  )
);
valueOf(
  await engine.updateEntity(
    {
      projectId: project.id,
      sceneId: scene.id,
      entityId: entity.id,
      transform: {
        position: { x: 3, y: 1, z: 0 },
        rotation: { x: 0, y: 90, z: 0 },
        scale: { x: 1, y: 1, z: 1 }
      }
    },
    "entity:player:move"
  )
);

const snapshot = valueOf(await engine.saveProject(project.id, "project:save"));
const restoredEngine = createEngine();
valueOf(await restoredEngine.loadProject(snapshot, "project:load"));
const inspection = valueOf(
  await restoredEngine.inspectScene(project.id, scene.id, "scene:inspect")
);
const execution = await restoredEngine.runProject(project.id, "project:run");
const runtime = valueOf(execution);

console.log(
  JSON.stringify(
    {
      projectId: project.id,
      scene: inspection.scene.name,
      entities: inspection.entities.map(({ name, transform }) => ({
        name,
        position: transform.position
      })),
      runtime,
      executionId: execution.executionId,
      trace: execution.trace
    },
    null,
    2
  )
);
