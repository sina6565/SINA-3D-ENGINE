import type { AssetId, ProjectId } from "./ids.js";
export type AssetType = "model" | "texture" | "material" | "audio" | "animation" | "script";
export type AssetOrigin = "uploaded" | "library" | "generated" | "project";
export interface AssetLicense {
  readonly identifier: string;
  readonly name: string;
  readonly attribution?: string;
  readonly sourceUrl?: string;
  readonly commercialUseAllowed?: boolean;
}
export interface LoadAssetInput {
  readonly projectId: ProjectId; readonly assetId?: AssetId; readonly type: AssetType;
  readonly path?: string; readonly libraryRef?: string; readonly origin?: AssetOrigin;
  readonly license?: AssetLicense;
}
export interface AssetHandle { readonly projectId: ProjectId; readonly assetId: AssetId; readonly type: AssetType; }
export interface AssetSummary extends AssetHandle {
  readonly name: string; readonly origin: AssetOrigin; readonly sha256: string;
  readonly license?: AssetLicense; readonly importedAt: string;
}
