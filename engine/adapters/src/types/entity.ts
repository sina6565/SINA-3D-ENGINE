import type { EntityId, SceneId, ProjectId } from "./ids.js";

export type EntityKind = "mesh" | "character" | "camera" | "light" | "trigger" | "ui" | "npc";
export interface Vector3 { readonly x: number; readonly y: number; readonly z: number; }
export interface Quaternion { readonly x: number; readonly y: number; readonly z: number; readonly w: number; }
export interface Transform { readonly position: Vector3; readonly rotation: Quaternion; readonly scale: Vector3; }

export type EntityComponent =
  | { readonly type: "collider"; readonly shape: "box" | "sphere" | "capsule" | "mesh"; readonly isTrigger?: boolean }
  | { readonly type: "rigidbody"; readonly mass?: number; readonly gravity?: boolean }
  | { readonly type: "character_body"; readonly moveSpeed?: number; readonly jumpVelocity?: number }
  | { readonly type: "camera_rigid"; readonly fov?: number; readonly followTarget?: EntityId }
  | { readonly type: "health"; readonly max: number }
  | { readonly type: "ai_patrol"; readonly waypoints: readonly Vector3[] }
  | { readonly type: "script"; readonly scriptPath: string };

export interface AddEntityInput {
  readonly projectId: ProjectId; readonly sceneId: SceneId; readonly entityId?: EntityId;
  readonly name: string; readonly kind: EntityKind; readonly transform?: Transform;
  readonly parentId?: EntityId; readonly components?: readonly EntityComponent[];
}
export interface UpdateEntityInput {
  readonly projectId: ProjectId; readonly sceneId: SceneId; readonly entityId: EntityId;
  readonly name?: string; readonly transform?: Transform; readonly components?: readonly EntityComponent[];
}
export interface RemoveEntityInput {
  readonly projectId: ProjectId; readonly sceneId: SceneId; readonly entityId: EntityId;
  readonly recursive?: boolean;
}
export interface EntityHandle { readonly projectId: ProjectId; readonly sceneId: SceneId; readonly entityId: EntityId; }
export interface EntitySummary extends EntityHandle {
  readonly name: string; readonly kind: EntityKind; readonly transform: Transform;
  readonly parentId?: EntityId; readonly components: readonly EntityComponent[];
}
