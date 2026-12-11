/** Reconstructed contract baseline. Review against the original submitted source before release. */
declare const brand: unique symbol;
export type Brand<T, Name extends string> = T & { readonly [brand]: Name };

export type ProjectId = Brand<string, "ProjectId">;
export type SceneId = Brand<string, "SceneId">;
export type EntityId = Brand<string, "EntityId">;
export type AssetId = Brand<string, "AssetId">;
export type RunId = Brand<string, "RunId">;
export type BuildId = Brand<string, "BuildId">;
export type SandboxId = Brand<string, "SandboxId">;
export type TraceId = Brand<string, "TraceId">;

export const ID_PATTERN = /^[a-z0-9](?:[a-z0-9-]{6,62}[a-z0-9])$/;

export const asProjectId = (value: string): ProjectId => value as ProjectId;
export const asSceneId = (value: string): SceneId => value as SceneId;
export const asEntityId = (value: string): EntityId => value as EntityId;
export const asAssetId = (value: string): AssetId => value as AssetId;
export const asRunId = (value: string): RunId => value as RunId;
export const asBuildId = (value: string): BuildId => value as BuildId;
export const asSandboxId = (value: string): SandboxId => value as SandboxId;
export const asTraceId = (value: string): TraceId => value as TraceId;

export function isValidId(value: string): boolean {
  return ID_PATTERN.test(value);
}
