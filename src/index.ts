import type {
  AddEntityInput,
  CreateProjectInput,
  CreateSceneInput,
  DeletedResource,
  EngineOperation,
  EngineOperationResult,
  Entity,
  ExecutionResult,
  Project,
  ProjectSnapshot,
  RuntimeResult,
  Scene,
  SceneInspection,
  UpdateEntityInput,
  UpdateProjectInput,
  UpdateSceneInput
} from "@sina/contracts";
import { InMemoryEngineAdapter } from "@sina/adapter-memory";
import { Orchestrator } from "@sina/orchestrator";

export * from "@sina/contracts";
export * from "@sina/engine";
export * from "@sina/adapter-godot";
export * from "@sina/adapter-engine-export";
export * from "@sina/authoring";

export class Engine {
  readonly orchestrator: Orchestrator;

  constructor() {
    this.orchestrator = new Orchestrator(new InMemoryEngineAdapter());
  }

  createProject(
    input: CreateProjectInput,
    idempotencyKey: string
  ): Promise<ExecutionResult<Project>> {
    return this.orchestrator.execute(
      { type: "createProject", input },
      idempotencyKey
    );
  }

  createScene(
    input: CreateSceneInput,
    idempotencyKey: string
  ): Promise<ExecutionResult<Scene>> {
    return this.orchestrator.execute(
      { type: "createScene", input },
      idempotencyKey
    );
  }

  getProject(
    projectId: string,
    idempotencyKey: string
  ): Promise<ExecutionResult<Project>> {
    return this.orchestrator.execute(
      { type: "getProject", input: { projectId } },
      idempotencyKey
    );
  }

  updateProject(
    input: UpdateProjectInput,
    idempotencyKey: string
  ): Promise<ExecutionResult<Project>> {
    return this.orchestrator.execute(
      { type: "updateProject", input },
      idempotencyKey
    );
  }

  deleteProject(
    projectId: string,
    idempotencyKey: string
  ): Promise<ExecutionResult<DeletedResource>> {
    return this.orchestrator.execute(
      { type: "deleteProject", input: { projectId } },
      idempotencyKey
    );
  }

  updateScene(
    input: UpdateSceneInput,
    idempotencyKey: string
  ): Promise<ExecutionResult<Scene>> {
    return this.orchestrator.execute(
      { type: "updateScene", input },
      idempotencyKey
    );
  }

  deleteScene(
    projectId: string,
    sceneId: string,
    idempotencyKey: string
  ): Promise<ExecutionResult<DeletedResource>> {
    return this.orchestrator.execute(
      { type: "deleteScene", input: { projectId, sceneId } },
      idempotencyKey
    );
  }

  addEntity(
    input: AddEntityInput,
    idempotencyKey: string
  ): Promise<ExecutionResult<Entity>> {
    return this.orchestrator.execute(
      { type: "addEntity", input },
      idempotencyKey
    );
  }

  updateEntity(
    input: UpdateEntityInput,
    idempotencyKey: string
  ): Promise<ExecutionResult<Entity>> {
    return this.orchestrator.execute(
      { type: "updateEntity", input },
      idempotencyKey
    );
  }

  deleteEntity(
    projectId: string,
    sceneId: string,
    entityId: string,
    idempotencyKey: string
  ): Promise<ExecutionResult<DeletedResource>> {
    return this.orchestrator.execute(
      { type: "deleteEntity", input: { projectId, sceneId, entityId } },
      idempotencyKey
    );
  }

  getEntity(
    projectId: string,
    sceneId: string,
    entityId: string,
    idempotencyKey: string
  ): Promise<ExecutionResult<Entity>> {
    return this.orchestrator.execute(
      {
        type: "getEntity",
        input: { projectId, sceneId, entityId }
      },
      idempotencyKey
    );
  }

  saveProject(
    projectId: string,
    idempotencyKey: string
  ): Promise<ExecutionResult<ProjectSnapshot>> {
    return this.orchestrator.execute(
      { type: "saveProject", input: { projectId } },
      idempotencyKey
    );
  }

  loadProject(
    snapshot: ProjectSnapshot,
    idempotencyKey: string
  ): Promise<ExecutionResult<Project>> {
    return this.orchestrator.execute(
      { type: "loadProject", input: { snapshot } },
      idempotencyKey
    );
  }

  inspectScene(
    projectId: string,
    sceneId: string,
    idempotencyKey: string
  ): Promise<ExecutionResult<SceneInspection>> {
    return this.orchestrator.execute(
      { type: "inspectScene", input: { projectId, sceneId } },
      idempotencyKey
    );
  }

  runProject(
    projectId: string,
    idempotencyKey: string
  ): Promise<ExecutionResult<RuntimeResult>> {
    return this.orchestrator.execute(
      { type: "runProject", input: { projectId } },
      idempotencyKey
    );
  }

  execute<T extends EngineOperation>(
    operation: T,
    idempotencyKey: string
  ): Promise<ExecutionResult<EngineOperationResult>> {
    return this.orchestrator.execute(operation, idempotencyKey);
  }
}

export function createEngine(): Engine {
  return new Engine();
}
