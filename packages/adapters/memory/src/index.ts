import type {
  AddEntityInput,
  ComponentData,
  CreateProjectInput,
  CreateSceneInput,
  DeletedResource,
  EngineCapabilities,
  EngineAdapter,
  Entity,
  JsonObject,
  Project,
  ProjectSnapshot,
  Result,
  RuntimeResult,
  Scene,
  SceneInspection,
  Transform,
  UpdateEntityInput,
  UpdateProjectInput,
  UpdateSceneInput
} from "@sina/contracts";
import { clone, createId, failure, success } from "@sina/kernel";

export class InMemoryEngineAdapter implements EngineAdapter {
  private readonly projects = new Map<string, Project>();
  private readonly scenes = new Map<string, Scene>();
  private readonly entities = new Map<string, Entity>();

  getCapabilities(): EngineCapabilities {
    // In-memory idempotency is lost on restart. This is a known gap, tracked in SCOPE.md.
    return { supports: { persistentIdempotency: false } };
  }

  async createProject(input: CreateProjectInput): Promise<Result<Project>> {
    const now = new Date().toISOString();
    const project: Project = {
      id: createId("project"),
      name: input.name,
      settings: clone(input.settings),
      renderer: input.renderer,
      targetPlatform: input.targetPlatform,
      sceneIds: [],
      createdAt: now,
      updatedAt: now
    };
    if (
      this.projects.has(project.id) ||
      this.scenes.has(project.id) ||
      this.entities.has(project.id)
    ) {
      return failure("CONFLICT", "Generated project ID already exists.");
    }
    this.projects.set(project.id, project);
    return success(clone(project));
  }

  async getProject(projectId: string): Promise<Result<Project>> {
    const project = this.projects.get(projectId);
    return project === undefined
      ? failure("NOT_FOUND", "Project does not exist.", { projectId })
      : success(clone(project));
  }

  async updateProject(input: UpdateProjectInput): Promise<Result<Project>> {
    const project = this.projects.get(input.projectId);
    if (project === undefined) {
      return failure("NOT_FOUND", "Project does not exist.", {
        projectId: input.projectId
      });
    }
    if (input.name !== undefined) project.name = input.name;
    if (input.settings !== undefined) project.settings = clone(input.settings);
    if (input.renderer !== undefined) project.renderer = input.renderer;
    if (input.targetPlatform !== undefined) {
      project.targetPlatform = input.targetPlatform;
    }
    project.updatedAt = new Date().toISOString();
    return success(clone(project));
  }

  async deleteProject(
    projectId: string
  ): Promise<Result<DeletedResource>> {
    const project = this.projects.get(projectId);
    if (project === undefined) {
      return failure("NOT_FOUND", "Project does not exist.", { projectId });
    }
    let deletedCount = 0;
    for (const sceneId of project.sceneIds) {
      const scene = this.scenes.get(sceneId);
      if (scene === undefined) continue;
      for (const entityId of scene.entityIds) {
        if (this.entities.delete(entityId)) deletedCount += 1;
      }
      this.scenes.delete(sceneId);
      deletedCount += 1;
    }
    this.projects.delete(project.id);
    return success({ id: project.id, deletedCount });
  }

  async createScene(input: CreateSceneInput): Promise<Result<Scene>> {
    const project = this.projects.get(input.projectId);
    if (project === undefined) {
      return failure("NOT_FOUND", "Project does not exist.", {
        projectId: input.projectId
      });
    }

    const scene: Scene = {
      id: createId("scene"),
      projectId: project.id,
      name: input.name,
      settings: clone(input.settings ?? {}),
      environment: clone(input.environment ?? {}),
      entityIds: []
    };
    if (
      this.projects.has(scene.id) ||
      this.scenes.has(scene.id) ||
      this.entities.has(scene.id)
    ) {
      return failure("CONFLICT", "Generated scene ID already exists.");
    }
    this.scenes.set(scene.id, scene);
    project.sceneIds.push(scene.id);
    project.updatedAt = new Date().toISOString();
    return success(clone(scene));
  }

  async updateScene(input: UpdateSceneInput): Promise<Result<Scene>> {
    const project = this.projects.get(input.projectId);
    const scene = this.scenes.get(input.sceneId);
    if (project === undefined) {
      return failure("NOT_FOUND", "Project does not exist.", {
        projectId: input.projectId
      });
    }
    if (
      scene === undefined ||
      scene.projectId !== project.id ||
      !project.sceneIds.includes(scene.id)
    ) {
      return failure("NOT_FOUND", "Scene does not belong to the project.", {
        projectId: input.projectId,
        sceneId: input.sceneId
      });
    }
    if (input.name !== undefined) scene.name = input.name;
    if (input.settings !== undefined) scene.settings = clone(input.settings);
    if (input.environment !== undefined) {
      scene.environment = clone(input.environment);
    }
    project.updatedAt = new Date().toISOString();
    return success(clone(scene));
  }

  async deleteScene(
    projectId: string,
    sceneId: string
  ): Promise<Result<DeletedResource>> {
    const project = this.projects.get(projectId);
    const scene = this.scenes.get(sceneId);
    if (project === undefined) {
      return failure("NOT_FOUND", "Project does not exist.", { projectId });
    }
    if (
      scene === undefined ||
      scene.projectId !== project.id ||
      !project.sceneIds.includes(scene.id)
    ) {
      return failure("NOT_FOUND", "Scene does not belong to the project.", {
        projectId,
        sceneId
      });
    }
    let deletedCount = 0;
    for (const entityId of scene.entityIds) {
      if (this.entities.delete(entityId)) deletedCount += 1;
    }
    this.scenes.delete(scene.id);
    project.sceneIds = project.sceneIds.filter((id) => id !== scene.id);
    project.updatedAt = new Date().toISOString();
    return success({ id: scene.id, deletedCount });
  }

  async addEntity(input: AddEntityInput): Promise<Result<Entity>> {
    const scene = this.scenes.get(input.sceneId);
    if (scene === undefined) {
      return failure("NOT_FOUND", "Scene does not exist.", {
        sceneId: input.sceneId
      });
    }
    const project = this.projects.get(scene.projectId);
    if (project === undefined || !project.sceneIds.includes(scene.id)) {
      return failure("INTEGRITY_ERROR", "Scene references a missing project.", {
        sceneId: scene.id,
        projectId: scene.projectId
      });
    }
    const entity: Entity = {
      id: createId("entity"),
      sceneId: scene.id,
      name: input.name,
      transform: clone(input.transform),
      components: clone(input.components ?? []),
      properties: clone(input.properties ?? {})
    };
    if (
      this.projects.has(entity.id) ||
      this.scenes.has(entity.id) ||
      this.entities.has(entity.id)
    ) {
      return failure("CONFLICT", "Generated entity ID already exists.");
    }
    this.entities.set(entity.id, entity);
    scene.entityIds.push(entity.id);
    project.updatedAt = new Date().toISOString();
    return success(clone(entity));
  }

  async updateEntity(input: UpdateEntityInput): Promise<Result<Entity>> {
    const project = this.projects.get(input.projectId);
    const scene = this.scenes.get(input.sceneId);
    const entity = this.entities.get(input.entityId);
    if (project === undefined) {
      return failure("NOT_FOUND", "Project does not exist.", {
        projectId: input.projectId
      });
    }
    if (
      scene === undefined ||
      scene.projectId !== project.id ||
      !project.sceneIds.includes(scene.id)
    ) {
      return failure("NOT_FOUND", "Scene does not belong to the project.", {
        projectId: input.projectId,
        sceneId: input.sceneId
      });
    }
    if (
      entity === undefined ||
      entity.sceneId !== scene.id ||
      !scene.entityIds.includes(entity.id)
    ) {
      return failure("NOT_FOUND", "Entity does not belong to the scene.", {
        sceneId: input.sceneId,
        entityId: input.entityId
      });
    }

    if (input.name !== undefined) entity.name = input.name;
    if (input.transform !== undefined) {
      entity.transform = clone(input.transform);
    }
    if (input.components !== undefined) {
      entity.components = clone(input.components);
    }
    if (input.properties !== undefined) {
      entity.properties = clone(input.properties);
    }
    project.updatedAt = new Date().toISOString();
    return success(clone(entity));
  }

  async deleteEntity(
    projectId: string,
    sceneId: string,
    entityId: string
  ): Promise<Result<DeletedResource>> {
    const entityResult = await this.getEntity(projectId, sceneId, entityId);
    if (!entityResult.ok) return entityResult;
    const scene = this.scenes.get(sceneId);
    const project = this.projects.get(projectId);
    if (scene === undefined || project === undefined) {
      return failure("INTEGRITY_ERROR", "Entity references changed during deletion.");
    }
    this.entities.delete(entityId);
    scene.entityIds = scene.entityIds.filter((id) => id !== entityId);
    project.updatedAt = new Date().toISOString();
    return success({ id: entityId });
  }

  async getEntity(
    projectId: string,
    sceneId: string,
    entityId: string
  ): Promise<Result<Entity>> {
    const project = this.projects.get(projectId);
    const scene = this.scenes.get(sceneId);
    const entity = this.entities.get(entityId);
    if (project === undefined) {
      return failure("NOT_FOUND", "Project does not exist.", { projectId });
    }
    if (
      scene === undefined ||
      scene.projectId !== project.id ||
      !project.sceneIds.includes(scene.id)
    ) {
      return failure("NOT_FOUND", "Scene does not belong to the project.", {
        projectId,
        sceneId
      });
    }
    if (
      entity === undefined ||
      entity.sceneId !== scene.id ||
      !scene.entityIds.includes(entity.id)
    ) {
      return failure("NOT_FOUND", "Entity does not belong to the scene.", {
        sceneId,
        entityId
      });
    }
    return success(clone(entity));
  }

  async saveProject(projectId: string): Promise<Result<ProjectSnapshot>> {
    const project = this.projects.get(projectId);
    if (project === undefined) {
      return failure("NOT_FOUND", "Project does not exist.", { projectId });
    }
    const scenes: ProjectSnapshot["scenes"] = [];
    for (const sceneId of project.sceneIds) {
      const scene = this.scenes.get(sceneId);
      if (scene === undefined || scene.projectId !== project.id) {
        return failure("INTEGRITY_ERROR", "Project scene reference is invalid.", {
          projectId,
          sceneId
        });
      }
      const entities: Entity[] = [];
      for (const entityId of scene.entityIds) {
        const entity = this.entities.get(entityId);
        if (entity === undefined || entity.sceneId !== scene.id) {
          return failure("INTEGRITY_ERROR", "Scene entity reference is invalid.", {
            sceneId,
            entityId
          });
        }
        entities.push(clone(entity));
      }
      scenes.push({ scene: clone(scene), entities });
    }
    return success({
      version: 1,
      project: clone(project),
      scenes
    });
  }

  async loadProject(snapshot: ProjectSnapshot): Promise<Result<Project>> {
    const issue = validateSnapshot(snapshot);
    if (issue !== undefined) {
      return failure("INTEGRITY_ERROR", issue);
    }
    if (this.projects.has(snapshot.project.id)) {
      return failure("CONFLICT", "Project ID is already loaded.", {
        projectId: snapshot.project.id
      });
    }
    if (
      this.scenes.has(snapshot.project.id) ||
      this.entities.has(snapshot.project.id) ||
      snapshot.scenes.some(({ scene, entities }) =>
        this.projects.has(scene.id) ||
        this.scenes.has(scene.id) ||
        this.entities.has(scene.id) ||
        entities.some(
          (entity) =>
            this.projects.has(entity.id) ||
            this.scenes.has(entity.id) ||
            this.entities.has(entity.id)
        )
      )
    ) {
      return failure(
        "CONFLICT",
        "Snapshot contains an ID already used by another loaded resource."
      );
    }

    const project = clone(snapshot.project);
    const scenes = snapshot.scenes.map(({ scene }) => clone(scene));
    const entities = snapshot.scenes.flatMap(({ entities: sceneEntities }) =>
      sceneEntities.map((entity) => clone(entity))
    );

    this.projects.set(project.id, project);
    for (const scene of scenes) this.scenes.set(scene.id, scene);
    for (const entity of entities) this.entities.set(entity.id, entity);
    return success(clone(project));
  }

  async inspectScene(
    projectId: string,
    sceneId: string
  ): Promise<Result<SceneInspection>> {
    const project = this.projects.get(projectId);
    const scene = this.scenes.get(sceneId);
    if (project === undefined) {
      return failure("NOT_FOUND", "Project does not exist.", { projectId });
    }
    if (
      scene === undefined ||
      scene.projectId !== project.id ||
      !project.sceneIds.includes(scene.id)
    ) {
      return failure("NOT_FOUND", "Scene does not belong to the project.", {
        projectId,
        sceneId
      });
    }
    const entities: Entity[] = [];
    for (const entityId of scene.entityIds) {
      const entity = this.entities.get(entityId);
      if (entity === undefined || entity.sceneId !== scene.id) {
        return failure("INTEGRITY_ERROR", "Scene entity reference is invalid.", {
          sceneId,
          entityId
        });
      }
      entities.push(clone(entity));
    }
    return success({ projectId, scene: clone(scene), entities });
  }

  async runProject(projectId: string): Promise<Result<RuntimeResult>> {
    const snapshotResult = await this.saveProject(projectId);
    if (!snapshotResult.ok) return snapshotResult;
    const sceneCount = snapshotResult.value.scenes.length;
    const entityCount = snapshotResult.value.scenes.reduce(
      (count, entry) => count + entry.entities.length,
      0
    );
    return success({
      projectId,
      backend: "in-memory",
      rendered: false,
      validated: true,
      sceneCount,
      entityCount,
      message:
        "Project data and references validated by the in-memory backend; no 3D rendering was performed."
    });
  }
}

function validateSnapshot(snapshot: unknown): string | undefined {
  if (!isRecord(snapshot) || !isRecord(snapshot.project)) {
    return "Snapshot structure is invalid.";
  }
  if (snapshot.version !== 1) return "Unsupported project snapshot version.";
  const project = snapshot.project;
  if (
    !isNonEmptyString(project.id) ||
    !isNonEmptyString(project.name) ||
    !isNonEmptyString(project.renderer) ||
    !isNonEmptyString(project.targetPlatform) ||
    !isJsonObject(project.settings) ||
    !stringArray(project.sceneIds) ||
    !isNonEmptyString(project.createdAt) ||
    !isNonEmptyString(project.updatedAt) ||
    !Array.isArray(snapshot.scenes)
  ) {
    return "Snapshot project metadata is invalid.";
  }

  const sceneIds = new Set<string>();
  const entityIds = new Set<string>();
  const listedSceneIds: string[] = [];
  for (const item of snapshot.scenes) {
    if (!isRecord(item) || !isRecord(item.scene) || !Array.isArray(item.entities)) {
      return "Snapshot scene entry is invalid.";
    }
    const scene = item.scene;
    if (
      !isNonEmptyString(scene.id) ||
      !isNonEmptyString(scene.projectId) ||
      !isNonEmptyString(scene.name) ||
      !isJsonObject(scene.settings) ||
      !isJsonObject(scene.environment) ||
      !stringArray(scene.entityIds) ||
      scene.projectId !== project.id ||
      scene.id === project.id ||
      entityIds.has(scene.id) ||
      sceneIds.has(scene.id)
    ) {
      return "Snapshot contains an invalid or duplicate scene.";
    }
    sceneIds.add(scene.id);
    listedSceneIds.push(scene.id);

    if (
      scene.entityIds.length !== item.entities.length ||
      new Set(scene.entityIds).size !== scene.entityIds.length
    ) {
      return "Scene entity references do not match snapshot entities.";
    }
    for (const entityValue of item.entities) {
      if (!isRecord(entityValue)) {
        return "Snapshot entity entry is invalid.";
      }
      const entity = entityValue;
      if (
        !isNonEmptyString(entity.id) ||
        !isNonEmptyString(entity.sceneId) ||
        !isNonEmptyString(entity.name) ||
        entity.sceneId !== scene.id ||
        entity.id === project.id ||
        sceneIds.has(entity.id) ||
        entityIds.has(entity.id) ||
        !isTransform(entity.transform) ||
        !Array.isArray(entity.components) ||
        !isJsonObject(entity.properties) ||
        !scene.entityIds.includes(entity.id)
      ) {
        return "Snapshot contains an invalid or duplicate entity.";
      }
      if (
        entity.components.some(
          (component) =>
            !isRecord(component) ||
            !isNonEmptyString(component.type) ||
            !isJsonObject(component.properties)
        )
      ) {
        return "Snapshot contains invalid component data.";
      }
      entityIds.add(entity.id);
    }
  }
  if (
    new Set(project.sceneIds).size !== project.sceneIds.length ||
    project.sceneIds.length !== listedSceneIds.length ||
    project.sceneIds.some((id) => !sceneIds.has(id))
  ) {
    return "Project scene references do not match snapshot scenes.";
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function stringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isNonEmptyString);
}

function isTransform(value: unknown): value is Transform {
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

function isJsonObject(value: unknown): value is JsonObject {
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
  if (typeof value !== "object" || ancestors.has(value)) return false;
  ancestors.add(value);
  const valid = Array.isArray(value)
    ? value.every((item) => isJsonValue(item, ancestors))
    : Object.values(value).every((item) => isJsonValue(item, ancestors));
  ancestors.delete(value);
  return valid;
}