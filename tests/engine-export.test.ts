import test from "node:test";
import assert from "node:assert/strict";
import { planGameFromPrompt, buildGame } from "@sina/authoring";
import { UnityExportAdapter, UnrealExportAdapter } from "@sina/adapter-engine-export";

for (const [name, Ctor, root] of [["unity", UnityExportAdapter, "Assets/Sina"], ["unreal", UnrealExportAdapter, "Content/Sina"]] as const) {
  test(`${name} adapter exports a bundle and refuses to fake a run`, async () => {
    const a = new Ctor();
    const built = await buildGame(a, planGameFromPrompt("Collect two coins on a platform"));
    assert.ok(built.ok, JSON.stringify(built));
    const id = (built as any).value.projectId ?? (built as any).value.project?.id;
    const ex = await a.exportProject(id);
    assert.ok(ex.ok);
    if (ex.ok) {
      assert.ok(ex.value.files[`${root}/project.json`]);
      assert.ok(ex.value.files[`${root}/scene_0.json`]);
    }
    const run = await a.runProject(id);
    assert.equal(run.ok, false);
  });
}
