export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export type JsonObject = { [key: string]: JsonValue };

export interface ResultMeta {
  replayed?: boolean;
  idempotencyKey?: string;
  [key: string]: JsonValue | undefined;
}

export interface Vector3 {
  x: number;
  y: number;
  z: number;
}

export interface Transform {
  position: Vector3;
  rotation: Vector3;
  scale: Vector3;
}

export interface ComponentData {
  type: string;
  properties: JsonObject;
}

export interface Project {
  id: string;
  name: string;
  settings: JsonObject;
  renderer: string;
  targetPlatform: string;
  sceneIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Scene {
  id: string;
  projectId: string;
  name: string;
  settings: JsonObject;
  environment: JsonObject;
  entityIds: string[];
}

export interface Entity {
  id: string;
  sceneId: string;
  name: string;
  transform: Transform;
  components: ComponentData[];
  properties: JsonObject;
}

export interface CreateProjectInput {
  name: string;
  settings: JsonObject;
  renderer: string;
  targetPlatform: string;
}

export interface CreateSceneInput {
  projectId: string;
  name: string;
  settings?: JsonObject;
  environment?: JsonObject;
}

export interface AddEntityInput {
  sceneId: string;
  name: string;
  transform: Transform;
  components?: ComponentData[];
  properties?: JsonObject;
}

export interface UpdateEntityInput {
  projectId: string;
  sceneId: string;
  entityId: string;
  transform?: Transform;
  components?: ComponentData[];
  properties?: JsonObject;
  name?: string;
}

export interface UpdateProjectInput {
  projectId: string;
  name?: string;
  settings?: JsonObject;
  renderer?: string;
  targetPlatform?: string;
}

export interface UpdateSceneInput {
  projectId: string;
  sceneId: string;
  name?: string;
  settings?: JsonObject;
  environment?: JsonObject;
}

export interface DeletedResource {
  id: string;
  deletedCount?: number;
}

export interface ProjectSnapshot {
  version: 1;
  project: Project;
  scenes: Array<{
    scene: Scene;
    entities: Entity[];
  }>;
}

export interface SceneInspection {
  projectId: string;
  scene: Scene;
  entities: Entity[];
}

export interface RuntimeResult {
  projectId: string;
  backend: "in-memory" | "godot";
  rendered: boolean;
  validated: true;
  sceneCount: number;
  entityCount: number;
  message: string;
  /** Present for real-engine backends. */
  screenshotPath?: string;
  logs?: string[];
  errors?: string[];
}

export type EngineErrorCode =
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "CONFLICT"
  | "INTEGRITY_ERROR"
  | "INTERNAL_ERROR";

export interface EngineError {
  code: EngineErrorCode;
  message: string;
  details?: JsonObject;
}

export type Result<T> =
  | { ok: true; value: T; meta?: ResultMeta }
  | { ok: false; error: EngineError; meta?: ResultMeta };

export interface EngineCapabilities {
  supports: {
    persistentIdempotency: boolean;
  };
}

export interface CreateProjectOperation {
  type: "createProject";
  input: CreateProjectInput;
}

export interface CreateSceneOperation {
  type: "createScene";
  input: CreateSceneInput;
}

export interface AddEntityOperation {
  type: "addEntity";
  input: AddEntityInput;
}

export interface UpdateEntityOperation {
  type: "updateEntity";
  input: UpdateEntityInput;
}

export interface GetProjectOperation {
  type: "getProject";
  input: { projectId: string };
}

export interface UpdateProjectOperation {
  type: "updateProject";
  input: UpdateProjectInput;
}

export interface DeleteProjectOperation {
  type: "deleteProject";
  input: { projectId: string };
}

export interface UpdateSceneOperation {
  type: "updateScene";
  input: UpdateSceneInput;
}

export interface DeleteSceneOperation {
  type: "deleteScene";
  input: { projectId: string; sceneId: string };
}

export interface DeleteEntityOperation {
  type: "deleteEntity";
  input: { projectId: string; sceneId: string; entityId: string };
}

export interface GetEntityOperation {
  type: "getEntity";
  input: { projectId: string; sceneId: string; entityId: string };
}

export interface SaveProjectOperation {
  type: "saveProject";
  input: { projectId: string };
}

export interface LoadProjectOperation {
  type: "loadProject";
  input: { snapshot: ProjectSnapshot };
}

export interface InspectSceneOperation {
  type: "inspectScene";
  input: { projectId: string; sceneId: string };
}

export interface RunProjectOperation {
  type: "runProject";
  input: { projectId: string };
}

export type EngineOperation =
  | CreateProjectOperation
  | CreateSceneOperation
  | GetProjectOperation
  | UpdateProjectOperation
  | DeleteProjectOperation
  | UpdateSceneOperation
  | DeleteSceneOperation
  | AddEntityOperation
  | UpdateEntityOperation
  | DeleteEntityOperation
  | GetEntityOperation
  | SaveProjectOperation
  | LoadProjectOperation
  | InspectSceneOperation
  | RunProjectOperation;

export type EngineOperationResult =
  | Project
  | Scene
  | Entity
  | DeletedResource
  | ProjectSnapshot
  | SceneInspection
  | RuntimeResult;

export type OperationState = "succeeded" | "failed";

export interface ExecutionResult<T> {
  executionId: string;
  state: OperationState;
  trace: string[];
  result: Result<T>;
}

export interface EngineAdapter {
  getCapabilities(): EngineCapabilities;
  createProject(input: CreateProjectInput): Promise<Result<Project>>;
  getProject(projectId: string): Promise<Result<Project>>;
  updateProject(input: UpdateProjectInput): Promise<Result<Project>>;
  deleteProject(projectId: string): Promise<Result<DeletedResource>>;
  createScene(input: CreateSceneInput): Promise<Result<Scene>>;
  updateScene(input: UpdateSceneInput): Promise<Result<Scene>>;
  deleteScene(
    projectId: string,
    sceneId: string
  ): Promise<Result<DeletedResource>>;
  addEntity(input: AddEntityInput): Promise<Result<Entity>>;
  updateEntity(input: UpdateEntityInput): Promise<Result<Entity>>;
  deleteEntity(
    projectId: string,
    sceneId: string,
    entityId: string
  ): Promise<Result<DeletedResource>>;
  getEntity(
    projectId: string,
    sceneId: string,
    entityId: string
  ): Promise<Result<Entity>>;
  saveProject(projectId: string): Promise<Result<ProjectSnapshot>>;
  loadProject(snapshot: ProjectSnapshot): Promise<Result<Project>>;
  inspectScene(
    projectId: string,
    sceneId: string
  ): Promise<Result<SceneInspection>>;
  runProject(projectId: string): Promise<Result<RuntimeResult>>;
}

/** Declarative description of an external engine backend (Godot, Unity, Unreal). Contract only; no engine code. */
export interface EngineTargetDescriptor {
  engine: "godot" | "unity" | "unreal";
  /** Minimum supported engine version, e.g. "4.7", "6000.0", "5.4". */
  minVersion: string;
  /** How the adapter drives the engine. */
  driver: "cli-headless" | "batchmode" | "commandlet";
  /** Whether screenshots need a (virtual) display. */
  screenshotNeedsDisplay: boolean;
  /** Free to use for the supported workflow. */
  licenseNote: string;
}

export const ENGINE_TARGETS: readonly EngineTargetDescriptor[] = [
  { engine: "godot", minVersion: "4.7", driver: "cli-headless", screenshotNeedsDisplay: true, licenseNote: "MIT" },
  { engine: "unity", minVersion: "6000.0", driver: "batchmode", screenshotNeedsDisplay: true, licenseNote: "Unity Personal; user-installed editor" },
  { engine: "unreal", minVersion: "5.4", driver: "commandlet", screenshotNeedsDisplay: true, licenseNote: "Epic EULA; user-installed editor" },
];
