import type { EngineName, ProjectTemplate, TargetPlatform } from "./project.js";
import type { AssetType } from "./asset.js";
export interface EngineCapabilities {
  readonly engine: EngineName;
  readonly engineVersion: string;
  readonly adapterVersion: string;
  readonly supports: {
    readonly projectPersistence: boolean;
    readonly sceneMutation: boolean;
    readonly runtime: boolean;
    readonly screenshots: boolean;
    readonly builds: boolean;
    readonly cancellation: boolean;
    readonly headless: boolean;
  };
  readonly templates: readonly ProjectTemplate[];
  readonly assetTypes: readonly AssetType[];
  readonly limits: {
    readonly maxProjects?: number; readonly maxEntitiesPerScene?: number;
    readonly maxAssetBytes?: number; readonly maxScreenshotPixels?: number;
  };
  readonly exportFormats: readonly { readonly platform: TargetPlatform; readonly formats: readonly string[] }[];
}
