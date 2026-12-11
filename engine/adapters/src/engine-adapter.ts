import type { Result } from "./types/result.js";
import type { CallOptions } from "./types/call-options.js";
import type { ProjectId, SceneId, EntityId, AssetId, RunId, BuildId } from "./types/ids.js";
import type {
  CreateProjectInput, OpenProjectInput, SaveProjectInput, CloseProjectInput,
  ProjectHandle, ProjectSummary,
} from "./types/project.js";
import type { CreateSceneInput, LoadSceneInput, SceneHandle, SceneSummary } from "./types/scene.js";
import type { AddEntityInput, UpdateEntityInput, RemoveEntityInput, EntityHandle, EntitySummary } from "./types/entity.js";
import type { LoadAssetInput, AssetHandle, AssetSummary } from "./types/asset.js";
import type {
  RunGameInput, RuntimeHandle, StopGameInput, ScreenshotInput, ScreenshotResult,
  ErrorQuery, RunLogQuery, LogEntry,
} from "./types/runtime.js";
import type { BuildInput, BuildHandle, BuildStatusQuery, BuildStatus } from "./types/build.js";
import type { EngineCapabilities } from "./types/capabilities.js";
import type { EngineError } from "./types/errors.js";
import type { EngineName } from "./types/project.js";

export interface AdapterConfig {
  readonly projectsRoot: string;
  readonly engineBinaryPath?: string;
  readonly memoryLimitMb?: number;
  readonly defaultTimeoutMs?: number;
  readonly autoSnapshotOnWrite?: boolean;
  readonly traceId?: string;
}
export interface AdapterInfo {
  readonly name: string;
  readonly engine: EngineName;
  readonly version: string;
  readonly initializedAt: string;
}

export interface EngineAdapter {
  initialize(config: AdapterConfig, options?: CallOptions): Promise<Result<AdapterInfo>>;
  getCapabilities(options?: CallOptions): Promise<Result<EngineCapabilities>>;
  shutdown(options?: CallOptions): Promise<Result<void>>;

  createProject(input: CreateProjectInput, options?: CallOptions): Promise<Result<ProjectHandle>>;
  openProject(input: OpenProjectInput, options?: CallOptions): Promise<Result<ProjectHandle>>;
  saveProject(input: SaveProjectInput, options?: CallOptions): Promise<Result<ProjectSummary>>;
  closeProject(input: CloseProjectInput, options?: CallOptions): Promise<Result<void>>;
  getProject(projectId: ProjectId, options?: CallOptions): Promise<Result<ProjectSummary>>;

  createScene(input: CreateSceneInput, options?: CallOptions): Promise<Result<SceneHandle>>;
  loadScene(input: LoadSceneInput, options?: CallOptions): Promise<Result<SceneHandle>>;
  getScene(projectId: ProjectId, sceneId: SceneId, options?: CallOptions): Promise<Result<SceneSummary>>;

  addEntity(input: AddEntityInput, options?: CallOptions): Promise<Result<EntityHandle>>;
  updateEntity(input: UpdateEntityInput, options?: CallOptions): Promise<Result<EntitySummary>>;
  removeEntity(input: RemoveEntityInput, options?: CallOptions): Promise<Result<void>>;
  getEntity(projectId: ProjectId, sceneId: SceneId, entityId: EntityId, options?: CallOptions): Promise<Result<EntitySummary>>;

  loadAsset(input: LoadAssetInput, options?: CallOptions): Promise<Result<AssetHandle>>;
  unloadAsset(projectId: ProjectId, assetId: AssetId, options?: CallOptions): Promise<Result<void>>;
  getAsset(projectId: ProjectId, assetId: AssetId, options?: CallOptions): Promise<Result<AssetSummary>>;

  runGame(input: RunGameInput, options?: CallOptions): Promise<Result<RuntimeHandle>>;
  stopGame(input: StopGameInput, options?: CallOptions): Promise<Result<RuntimeHandle>>;
  captureScreenshot(input: ScreenshotInput, options?: CallOptions): Promise<Result<ScreenshotResult>>;
  getErrors(query: ErrorQuery, options?: CallOptions): Promise<Result<readonly EngineError[]>>;
  getLogs(query: RunLogQuery, options?: CallOptions): Promise<Result<readonly LogEntry[]>>;

  build(input: BuildInput, options?: CallOptions): Promise<Result<BuildHandle>>;
  getBuildStatus(query: BuildStatusQuery, options?: CallOptions): Promise<Result<BuildStatus>>;
}
