import type { EngineTargetDescriptor, ProjectSnapshot, Result, RuntimeResult } from "@sina/contracts";
import { ENGINE_TARGETS } from "@sina/contracts";
import { InMemoryEngineAdapter } from "@sina/adapter-memory";

export type ExportEngine = "unity" | "unreal";

export interface ExportBundle {
  engine: ExportEngine;
  target: EngineTargetDescriptor;
  /** relative path -> file text */
  files: Record<string, string>;
}

function target(engine: ExportEngine): EngineTargetDescriptor {
  const t = ENGINE_TARGETS.find((x) => x.engine === engine);
  if (!t) throw new Error(`no engine target for ${engine}`);
  return t;
}

/** Engine-neutral scene manifest an editor-side importer script can read. Original format. */
export function exportBundle(engine: ExportEngine, snapshot: ProjectSnapshot): ExportBundle {
  const t = target(engine);
  const files: Record<string, string> = {};
  const root = engine === "unity" ? "Assets/Sina" : "Content/Sina";
  files[`${root}/project.json`] = JSON.stringify(
    { format: "sina-export-1", engine, minVersion: t.minVersion, project: snapshot.project.name, scenes: snapshot.scenes.map((s) => s.scene.name) },
    null,
    2
  );
  snapshot.scenes.forEach((entry, i) => {
    files[`${root}/scene_${i}.json`] = JSON.stringify(
      {
        name: entry.scene.name,
        entities: entry.entities.map((e) => ({ id: e.id, name: e.name, transform: e.transform })),
      },
      null,
      2
    );
  });
  files[`${root}/README.txt`] =
    `Export-only bundle for ${engine} ${t.minVersion}+ (${t.driver}). No ${engine} run is performed by SINA; import with an editor script in your own installed editor.\n`;
  return { engine, target: t, files };
}

class ExportOnlyAdapter extends InMemoryEngineAdapter {
  constructor(private readonly engine: ExportEngine) {
    super();
  }

  async exportProject(projectId: string): Promise<Result<ExportBundle>> {
    const snap = await this.saveProject(projectId);
    if (!snap.ok) return snap;
    return { ok: true, value: exportBundle(this.engine, snap.value) };
  }

  override async runProject(projectId: string): Promise<Result<RuntimeResult>> {
    const snap = await this.saveProject(projectId);
    if (!snap.ok) return snap;
    return {
      ok: false,
      error: {
        code: "VALIDATION_ERROR",
        message: `${this.engine} adapter is export-only: no real run is available (needs a user-installed editor).`,
      },
    };
  }
}

export class UnityExportAdapter extends ExportOnlyAdapter {
  constructor() {
    super("unity");
  }
}

export class UnrealExportAdapter extends ExportOnlyAdapter {
  constructor() {
    super("unreal");
  }
}

export * from "./sdk-codegen.js";
