import type { ProjectId, SandboxId } from "./ids.js";
import type { CallOptions } from "./call-options.js";

export type EngineName = "godot" | "unity" | "unreal";
export type TargetPlatform = "windows" | "linux" | "macos" | "web" | "android" | "ios";
export type Renderer = "forward_plus" | "mobile" | "compatibility" | "engine_default";
export type ProjectTemplate = "empty_3d" | "third_person" | "first_person" | "top_down" | "platformer";

export interface ProjectSettings {
  readonly name: string;
  readonly engine: EngineName;
  readonly targetPlatform?: TargetPlatform;
  readonly renderer?: Renderer;
  readonly template?: ProjectTemplate;
  readonly metadata?: Readonly<Record<string, string | number | boolean>>;
}

export interface CreateProjectInput extends ProjectSettings { readonly projectId?: ProjectId; }
export interface OpenProjectInput { readonly projectId: ProjectId; }
export interface SaveProjectInput { readonly projectId: ProjectId; readonly snapshot?: boolean; }
export interface CloseProjectInput { readonly projectId: ProjectId; readonly force?: boolean; }

export interface ProjectRef { readonly projectId: ProjectId; readonly engine: EngineName; }
export interface ProjectHandle extends ProjectRef {
  readonly sandboxId: SandboxId;
  readonly rootToken: string;
  readonly openedAt: string;
}
export interface ProjectSummary extends ProjectRef {
  readonly name: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly isOpen: boolean;
}
export type ProjectCallOptions = CallOptions;
