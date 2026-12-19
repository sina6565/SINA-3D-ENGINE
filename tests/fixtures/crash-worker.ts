/**
 * Child-process worker for crash-injection tests (not a test file itself).
 *
 * argv: <dbPath> <effectsPath> <keyCount> <crashKeyIndex|-1> <crashPhase: during|after|none> <clockOffsetMs>
 *
 * Executes createProject for keys k0..k{n-1} with durable idempotency. Every
 * adapter side effect is appended (and fsynced) to effectsPath BEFORE it runs,
 * so the parent can count real executions across process lifetimes. The
 * process SIGKILLs itself at the requested crash point.
 */
import { appendFileSync, closeSync, fsyncSync, openSync } from "node:fs";
import { InMemoryEngineAdapter } from "@sina/adapter-memory";
import type { CreateProjectInput, Project, Result } from "@sina/contracts";
import { Orchestrator, SqliteOutboxStore } from "@sina/orchestrator";

const [dbPath, effectsPath, countArg, crashArg, phase, offsetArg] = process.argv.slice(2);
if (!dbPath || !effectsPath || !countArg || !crashArg || !phase || !offsetArg) {
  throw new Error("crash-worker: missing arguments");
}
const count = Number(countArg);
const crashIndex = Number(crashArg);
const offset = Number(offsetArg);

function recordEffect(line: string): void {
  appendFileSync(effectsPath!, `${line}\n`);
  const fd = openSync(effectsPath!, "r");
  fsyncSync(fd);
  closeSync(fd);
}

class EffectLoggingAdapter extends InMemoryEngineAdapter {
  override async createProject(input: CreateProjectInput): Promise<Result<Project>> {
    recordEffect(input.name);
    if (phase === "during" && input.name === `k${crashIndex}`) {
      process.kill(process.pid, "SIGKILL");
    }
    return super.createProject(input);
  }
}

const store = new SqliteOutboxStore(dbPath);
const orchestrator = new Orchestrator(new EffectLoggingAdapter(), {
  durable: { store, workerId: `worker-${process.pid}`, leaseMs: 60_000, now: () => Date.now() + offset }
});
const recovery = orchestrator.recover();
const outcomes: Array<{ key: string; state: string; replayed: boolean }> = [];
for (let index = 0; index < count; index += 1) {
  const key = `k${index}`;
  const execution = await orchestrator.execute(
    {
      type: "createProject",
      input: { name: key, settings: {}, renderer: "forward", targetPlatform: "desktop" }
    },
    key
  );
  outcomes.push({ key, state: execution.state, replayed: execution.trace.includes("durable:replayed") });
  if (phase === "after" && index === crashIndex) {
    process.kill(process.pid, "SIGKILL");
  }
}
store.close();
process.stdout.write(JSON.stringify({ recovery, outcomes }));
