import type { ProjectId, SceneId } from "./ids.js";
import type { EntityComponent } from "./entity.js";
export type { EntityComponent } from "./entity.js";
import type { Vector3, Quaternion } from "./entity.js";

export interface SceneEnvironment {
  readonly skyColor?: string;
  readonly ambientEnergy?: number;
  readonly gravity?: Vector3;
}
export interface CreateSceneInput {
  readonly projectId: ProjectId; readonly sceneId?: SceneId; readonly name: string;
  readonly environment?: SceneEnvironment;
}
export interface LoadSceneInput { readonly projectId: ProjectId; readonly sceneId: SceneId; }
export interface SceneRef { readonly projectId: ProjectId; readonly sceneId: SceneId; }
export interface SceneHandle extends SceneRef { readonly name: string; readonly loadedAt: string; }
export interface SceneSummary extends SceneRef {
  readonly name: string; readonly entityCount: number; readonly updatedAt: string;
  readonly environment?: SceneEnvironment;
}
export interface SceneTransformSnapshot { readonly position: Vector3; readonly rotation: Quaternion; }
