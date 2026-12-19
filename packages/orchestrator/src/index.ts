import type {
  AddEntityOperation,
  CreateProjectOperation,
  CreateSceneOperation,
  DeleteEntityOperation,
  DeleteProjectOperation,
  DeleteSceneOperation,
  DeletedResource,
  EngineAdapter,
  EngineError,
  EngineOperation,
  EngineOperationResult,
  Entity,
  ExecutionResult,
  GetEntityOperation,
  GetProjectOperation,
  InspectSceneOperation,
  LoadProjectOperation,
  Project,
  ProjectSnapshot,
  Result,
  RunProjectOperation,
  RuntimeResult,
  SaveProjectOperation,
  Scene,
  SceneInspection,
  UpdateEntityOperation,
  UpdateProjectOperation,
  UpdateSceneOperation
} from "@sina/contracts";
import type { JsonValue } from "@sina/contracts";
import { canonicalJSON, clone, createId, failure, stableSerialize } from "@sina/kernel";
import type { OutboxRecoveryReport } from "./outbox.js";
import { SqliteOutboxStore } from "./outbox.js";

/**
 * Durable execution: idempotency records live in SQLite (one task row per
 * idempotency key), so a completed operation is replayed - never re-executed -
 * after a process restart. Completion and an `operation.completed` outbox
 * message commit in one transaction under a fenced lease.
 */
export interface DurableExecutionOptions {
  store: SqliteOutboxStore;
  workerId: string;
  /** Lease length for an in-flight operation; a crashed worker's lease expires after this. */
  leaseMs: number;
  /** Injectable clock (tests and crash-injection harness). */
  now?: () => number;
}

export interface OrchestratorOptions {
  durable?: DurableExecutionOptions;
}

export const OPERATION_COMPLETED_TOPIC = "operation.completed";
const IDEMPOTENCY_TASK_PREFIX = "idem:";

type CachedExecution = {
  fingerprint: string;
  result: Promise<ExecutionResult<EngineOperationResult>>;
};

export class Orchestrator {
  private readonly executions = new Map<string, CachedExecution>();

  private readonly durable: DurableExecutionOptions | undefined;

  constructor(
    private readonly adapter: EngineAdapter,
    options: OrchestratorOptions = {}
  ) {
    const durable = options.durable;
    if (durable !== undefined) {
      if (
        typeof durable.workerId !== "string" ||
        durable.workerId.trim().length === 0 ||
        !Number.isSafeInteger(durable.leaseMs) ||
        durable.leaseMs <= 0
      ) {
        throw new TypeError("Durable execution needs a workerId and a positive integer leaseMs.");
      }
    }
    this.durable = durable;
  }

  /** True when idempotency records survive a process restart. */
  get persistentIdempotency(): boolean {
    return this.durable !== undefined;
  }

  /**
   * Crash recovery for durable mode: returns operations whose worker died
   * (expired lease) to pending so the next execute() with the same key
   * re-runs them, and releases expired outbox delivery leases. Idempotent.
   */
  recover(): Result<OutboxRecoveryReport> {
    if (this.durable === undefined) {
      return { ok: true, value: { releasedDeliveries: 0, releasedTasks: 0 } };
    }
    return this.durable.store.recover(this.clock());
  }

  execute(
    operation: CreateProjectOperation,
    idempotencyKey: string
  ): Promise<ExecutionResult<Project>>;
  execute(
    operation: CreateSceneOperation,
    idempotencyKey: string
  ): Promise<ExecutionResult<Scene>>;
  execute(
    operation:
      | AddEntityOperation
      | UpdateEntityOperation
      | GetEntityOperation,
    idempotencyKey: string
  ): Promise<ExecutionResult<Entity>>;
  execute(
    operation: DeleteEntityOperation,
    idempotencyKey: string
  ): Promise<ExecutionResult<DeletedResource>>;
  execute(
    operation: GetProjectOperation | UpdateProjectOperation,
    idempotencyKey: string
  ): Promise<ExecutionResult<Project>>;
  execute(
    operation: UpdateSceneOperation,
    idempotencyKey: string
  ): Promise<ExecutionResult<Scene>>;
  execute(
    operation: DeleteProjectOperation | DeleteSceneOperation,
    idempotencyKey: string
  ): Promise<ExecutionResult<DeletedResource>>;
  execute(
    operation: SaveProjectOperation,
    idempotencyKey: string
  ): Promise<ExecutionResult<ProjectSnapshot>>;
  execute(
    operation: LoadProjectOperation,
    idempotencyKey: string
  ): Promise<ExecutionResult<Project>>;
  execute(
    operation: InspectSceneOperation,
    idempotencyKey: string
  ): Promise<ExecutionResult<SceneInspection>>;
  execute(
    operation: RunProjectOperation,
    idempotencyKey: string
  ): Promise<ExecutionResult<RuntimeResult>>;
  execute(
    operation: EngineOperation,
    idempotencyKey: string
  ): Promise<ExecutionResult<EngineOperationResult>>;
  execute(
    operation: EngineOperation,
    idempotencyKey: string
  ): Promise<ExecutionResult<EngineOperationResult>> {
    if (typeof idempotencyKey !== "string" || idempotencyKey.trim().length === 0) {
      return Promise.resolve(
        this.failedExecution("Idempotency key must be a non-empty string.")
      );
    }

    const validationError = validateOperation(operation);
    if (validationError !== undefined) {
      return Promise.resolve(this.failedExecution(validationError.message, validationError));
    }

    const fingerprint = stableSerialize(operation);
    const existing = this.executions.get(idempotencyKey);
    if (existing !== undefined) {
      if (existing.fingerprint !== fingerprint) {
        return Promise.resolve(
          this.failedExecution(
            "Idempotency key was already used for a different operation.",
            {
              code: "CONFLICT",
              message: "Idempotency key was already used for a different operation."
            }
          )
        );
      }
      return existing.result.then(clone);
    }

    const result =
      this.durable === undefined
        ? this.perform(operation)
        : this.performDurable(this.durable, operation, idempotencyKey);
    this.executions.set(idempotencyKey, { fingerprint, result });
    if (this.durable !== undefined) {
      // In durable mode SQLite is the source of truth; the in-process entry only
      // coalesces concurrent calls and is dropped once settled.
      void result.finally(() => {
        if (this.executions.get(idempotencyKey)?.result === result) {
          this.executions.delete(idempotencyKey);
        }
      });
    }
    return result.then(clone);
  }

  private clock(): number {
    return this.durable?.now?.() ?? Date.now();
  }

  private async performDurable(
    durable: DurableExecutionOptions,
    operation: EngineOperation,
    idempotencyKey: string
  ): Promise<ExecutionResult<EngineOperationResult>> {
    const { store, workerId, leaseMs } = durable;
    const taskId = IDEMPOTENCY_TASK_PREFIX + idempotencyKey;
    const operationJson = canonicalJSON(operation);

    const created = store.tasks.createTask(taskId, operation as unknown as JsonValue, this.clock());
    const existing = created.ok ? created : store.tasks.getTask(taskId);
    if (!existing.ok) {
      return this.failedExecution(existing.error.message, existing.error);
    }
    if (canonicalJSON(existing.value.payload) !== operationJson) {
      return this.conflict("Idempotency key was already used for a different operation.");
    }
    if (existing.value.status === "succeeded") {
      return replayed(existing.value.result);
    }

    const lease = store.tasks.claimTask(taskId, workerId, leaseMs, this.clock());
    if (!lease.ok) {
      const latest = store.tasks.getTask(taskId);
      if (latest.ok && latest.value.status === "succeeded") return replayed(latest.value.result);
      return this.conflict(
        lease.error.code === "CONFLICT"
          ? "Operation with this idempotency key is in progress in another worker."
          : lease.error.message
      );
    }

    const execution = await this.perform(operation);
    execution.trace.push(`durable:attempt:${lease.value.fencingToken}`);

    if (
      !execution.result.ok &&
      execution.result.error.code === "INTERNAL_ERROR"
    ) {
      // Transient adapter crash: do not freeze it as the key's answer.
      store.tasks.releaseClaim(lease.value, this.clock());
      return execution;
    }

    const committed = store.completeTaskWithOutbox(
      lease.value,
      JSON.parse(JSON.stringify(execution)) as JsonValue,
      [
        {
          messageId: `${taskId}:completed`,
          topic: OPERATION_COMPLETED_TOPIC,
          payload: {
            idempotencyKey,
            operationType: operation.type,
            executionId: execution.executionId,
            state: execution.state
          }
        }
      ],
      this.clock()
    );
    if (committed.ok) {
      execution.trace.push("durable:committed");
      return execution;
    }
    const latest = store.tasks.getTask(taskId);
    if (latest.ok && latest.value.status === "succeeded") return replayed(latest.value.result);
    if (committed.error.code !== "CONFLICT") {
      store.tasks.releaseClaim(lease.value, this.clock());
      return this.failedExecution(committed.error.message, committed.error);
    }
    return this.conflict("Lost the operation lease before the result could be committed.");
  }

  private conflict(message: string): ExecutionResult<never> {
    return this.failedExecution(message, { code: "CONFLICT", message });
  }

  private async perform(
    operation: EngineOperation
  ): Promise<ExecutionResult<EngineOperationResult>> {
    const executionId = createId("execution");
    const trace = ["accepted", "validated", `dispatch:${operation.type}`];
    try {
      const result = await this.dispatch(operation, trace);
      trace.push(result.ok ? "completed" : `failed:${result.error.code}`);
      return {
        executionId,
        state: result.ok ? "succeeded" : "failed",
        trace,
        result
      };
    } catch {
      trace.push("failed:INTERNAL_ERROR");
      return {
        executionId,
        state: "failed",
        trace,
        result: failure("INTERNAL_ERROR", "Engine adapter operation failed.")
      };
    }
  }

  private async dispatch(
    operation: EngineOperation,
    trace: string[]
  ): Promise<Result<EngineOperationResult>> {
    trace.push("adapter:started");
    switch (operation.type) {
      case "createProject":
        return this.adapter.createProject(operation.input);
      case "createScene":
        return this.adapter.createScene(operation.input);
      case "getProject":
        return this.adapter.getProject(operation.input.projectId);
      case "updateProject":
        return this.adapter.updateProject(operation.input);
      case "deleteProject":
        return this.adapter.deleteProject(operation.input.projectId);
      case "updateScene":
        return this.adapter.updateScene(operation.input);
      case "deleteScene":
        return this.adapter.deleteScene(
          operation.input.projectId,
          operation.input.sceneId
        );
      case "addEntity":
        return this.adapter.addEntity(operation.input);
      case "updateEntity":
        return this.adapter.updateEntity(operation.input);
      case "deleteEntity":
        return this.adapter.deleteEntity(
          operation.input.projectId,
          operation.input.sceneId,
          operation.input.entityId
        );
      case "getEntity":
        return this.adapter.getEntity(
          operation.input.projectId,
          operation.input.sceneId,
          operation.input.entityId
        );
      case "saveProject":
        return this.adapter.saveProject(operation.input.projectId);
      case "loadProject":
        return this.adapter.loadProject(operation.input.snapshot);
      case "inspectScene":
        return this.adapter.inspectScene(
          operation.input.projectId,
          operation.input.sceneId
        );
      case "runProject":
        return this.adapter.runProject(operation.input.projectId);
    }
  }

  private failedExecution(
    message: string,
    error?: EngineError
  ): ExecutionResult<never> {
    return {
      executionId: createId("execution"),
      state: "failed",
      trace: ["accepted", "rejected"],
      result:
        error === undefined
          ? failure("VALIDATION_ERROR", message)
          : { ok: false, error }
    };
  }
}

function replayed(stored: JsonValue | undefined): ExecutionResult<EngineOperationResult> {
  const execution = clone(stored) as unknown as ExecutionResult<EngineOperationResult>;
  execution.trace = [...execution.trace, "durable:replayed"];
  return execution;
}

function validateOperation(value: unknown): EngineError | undefined {
  if (!isRecord(value) || !isRecord(value.input)) {
    return validationError("Operation and input must be objects.");
  }
  if (!isJsonValue(value, new Set())) {
    return validationError("Operation must contain JSON-compatible values.");
  }
  const input = value.input;
  switch (value.type) {
    case "createProject":
      return isNonEmptyString(input.name) &&
        isNonEmptyString(input.renderer) &&
        isNonEmptyString(input.targetPlatform) &&
        isJsonObject(input.settings)
        ? undefined
        : validationError(
            "Project requires a name, renderer, target platform, and JSON settings."
          );
    case "createScene":
      return isNonEmptyString(input.projectId) &&
        isNonEmptyString(input.name) &&
        optionalJsonObject(input.settings) &&
        optionalJsonObject(input.environment)
        ? undefined
        : validationError("Scene input is invalid.");
    case "addEntity":
      return isNonEmptyString(input.sceneId) &&
        isNonEmptyString(input.name) &&
        isTransform(input.transform) &&
        optionalComponents(input.components) &&
        optionalJsonObject(input.properties)
        ? undefined
        : validationError("Entity input is invalid.");
    case "updateEntity": {
      const hasUpdate =
        input.name !== undefined ||
        input.transform !== undefined ||
        input.components !== undefined ||
        input.properties !== undefined;
      return isNonEmptyString(input.projectId) &&
        isNonEmptyString(input.sceneId) &&
        isNonEmptyString(input.entityId) &&
        hasUpdate &&
        (input.name === undefined || isNonEmptyString(input.name)) &&
        (input.transform === undefined || isTransform(input.transform)) &&
        optionalComponents(input.components) &&
        optionalJsonObject(input.properties)
        ? undefined
        : validationError("Entity update requires valid references and fields.");
    }
    case "getEntity":
      return hasReferences(input, ["projectId", "sceneId", "entityId"])
        ? undefined
        : validationError("Entity references are invalid.");
    case "getProject":
    case "deleteProject":
    case "saveProject":
    case "runProject":
      return isNonEmptyString(input.projectId)
        ? undefined
        : validationError("Project reference is invalid.");
    case "updateProject": {
      const hasUpdate =
        input.name !== undefined ||
        input.settings !== undefined ||
        input.renderer !== undefined ||
        input.targetPlatform !== undefined;
      return isNonEmptyString(input.projectId) &&
        hasUpdate &&
        (input.name === undefined || isNonEmptyString(input.name)) &&
        optionalJsonObject(input.settings) &&
        (input.renderer === undefined || isNonEmptyString(input.renderer)) &&
        (input.targetPlatform === undefined ||
          isNonEmptyString(input.targetPlatform))
        ? undefined
        : validationError("Project update requires valid references and fields.");
    }
    case "updateScene": {
      const hasUpdate =
        input.name !== undefined ||
        input.settings !== undefined ||
        input.environment !== undefined;
      return isNonEmptyString(input.projectId) &&
        isNonEmptyString(input.sceneId) &&
        hasUpdate &&
        (input.name === undefined || isNonEmptyString(input.name)) &&
        optionalJsonObject(input.settings) &&
        optionalJsonObject(input.environment)
        ? undefined
        : validationError("Scene update requires valid references and fields.");
    }
    case "deleteScene":
      return hasReferences(input, ["projectId", "sceneId"])
        ? undefined
        : validationError("Scene references are invalid.");
    case "deleteEntity":
      return hasReferences(input, ["projectId", "sceneId", "entityId"])
        ? undefined
        : validationError("Entity references are invalid.");
    case "loadProject":
      return isSnapshotShape(input.snapshot)
        ? undefined
        : validationError("Project snapshot shape is invalid.");
    case "inspectScene":
      return hasReferences(input, ["projectId", "sceneId"])
        ? undefined
        : validationError("Scene references are invalid.");
    default:
      return validationError("Unknown engine operation.");
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function hasReferences(
  input: Record<string, unknown>,
  keys: string[]
): boolean {
  return keys.every((key) => isNonEmptyString(input[key]));
}

function optionalJsonObject(value: unknown): boolean {
  return value === undefined || isJsonObject(value);
}

function isJsonObject(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return Object.values(value).every((item) => isJsonValue(item, new Set()));
}

function isJsonValue(value: unknown, ancestors: Set<object>): boolean {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return true;
  }
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object") return false;
  if (ancestors.has(value)) return false;
  ancestors.add(value);
  const valid = Array.isArray(value)
    ? value.every((item) => isJsonValue(item, ancestors))
    : Object.values(value).every((item) => isJsonValue(item, ancestors));
  ancestors.delete(value);
  return valid;
}

function isTransform(value: unknown): boolean {
  if (!isRecord(value)) return false;
  return ["position", "rotation", "scale"].every((key) => {
    const vector = value[key];
    return (
      isRecord(vector) &&
      Number.isFinite(vector.x) &&
      Number.isFinite(vector.y) &&
      Number.isFinite(vector.z)
    );
  });
}

function optionalComponents(value: unknown): boolean {
  return (
    value === undefined ||
    (Array.isArray(value) &&
      value.every(
        (item) =>
          isRecord(item) &&
          isNonEmptyString(item.type) &&
          isJsonObject(item.properties)
      ))
  );
}

function isSnapshotShape(value: unknown): value is ProjectSnapshot {
  return (
    isRecord(value) &&
    value.version === 1 &&
    isRecord(value.project) &&
    isNonEmptyString(value.project.id) &&
    Array.isArray(value.project.sceneIds) &&
    value.project.sceneIds.every(isNonEmptyString) &&
    Array.isArray(value.scenes) &&
    value.scenes.every(
      (entry) =>
        isRecord(entry) &&
        isRecord(entry.scene) &&
        Array.isArray(entry.entities)
    )
  );
}

function validationError(message: string): EngineError {
  return { code: "VALIDATION_ERROR", message };
}
export { SqliteTaskStateStore } from "./task-state-store.js";
export type { StoredTask, TaskLease, TaskStatus } from "./task-state-store.js";
export { SqliteOutboxStore } from "./outbox.js";
export type {
  CompletionWithOutbox,
  OutboxDelivery,
  OutboxMessage,
  OutboxMessageInput,
  OutboxRecoveryReport,
  OutboxStatus
} from "./outbox.js";
