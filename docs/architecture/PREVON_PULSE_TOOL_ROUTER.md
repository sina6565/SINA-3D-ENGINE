# Prevon Pulse Tool-Router Bridge for SINA 3D Engine

**Status:** architecture proposal; no model weights or runtime dependency added.
**Reviewed:** 2026-12-31

## Decision

Use a small FunctionGemma-derived model as an optional **planner/tool router** for the existing engine-neutral SDK. It selects an operation and extracts arguments; the SINA engine remains the authority for validation, capability checks, execution, idempotency and persistence.

Candidate research:
- Google FunctionGemma: 270M parameters, text-only function-calling foundation model, intended for task-specific fine-tuning rather than general chat.
- Prevon Pulse MK4 is associated with the original 70-tool claim. MK5/MK8 model cards describe 79 tools.
- The latest reviewed candidate is Prevon Pulse MK8: 79-tool full fine-tune, model-written 600-row G1 evaluation with 99.5% end-to-end accuracy as reported by its publisher, and 1.17s median CPU call latency in that test. These are publisher-reported, app-specific metrics and are not independently verified for SINA.
- Prevon's tool names and action semantics are application-specific. Do not send SINA operations to these weights unchanged and assume correct behavior.
- Checkpoint licensing follows Gemma terms; review https://ai.google.dev/gemma/terms before commercial use or redistribution.

References:
- https://huggingface.co/PrevonFounder/prevon-pulse-mk8
- https://huggingface.co/PrevonFounder/prevon-pulse-mk4
- https://huggingface.co/google/functiongemma-270m-it
- https://ai.google.dev/gemma/terms

## Existing SINA integration point

The SDK already defines an engine-neutral operation surface and derives agent schemas from the operation table. Preserve that single source of truth:

- `packages/sdk/src/index.ts`: `OPERATIONS`, generated `sina.*` tool schemas, `SceneDef`, capability manifests and validation.
- The agent/model boundary should receive a serialized subset of the generated schemas.
- Tool calls must pass through the existing schema validation and `applyToolCall`/orchestrator path. Do not create a parallel engine API or hand-maintained duplicate schema list.

## Proposed call flow

```
Natural-language game request
  -> existing authoring/planning layer
  -> optional SINA ToolRouter (FunctionGemma-derived)
       input: prompt + allowed OPERATIONS schemas + backend manifest
       output: operation name + JSON arguments OR NoMatchingAction
  -> strict JSON/schema validation
  -> capability validation for godot / unity / unreal
  -> existing SDK operation dispatcher / adapter
  -> structured result + diagnostics
  -> planner continues or returns final SceneDef
  -> existing build / test / export pipeline
```

## Safety and correctness invariants

1. The router cannot execute an engine operation itself.
2. Never expose operations absent from the selected backend manifest.
3. Reject unsupported capabilities before adapter execution; retain existing native/emulated/unsupported semantics.
4. Validate all arguments against the canonical operation schema. Reject unknown fields and malformed IDs/vectors.
5. Enforce existing per-job call budgets, deadlines, idempotency and outbox semantics.
6. Never let generated GDScript, C#, C++, shell, or arbitrary code bypass the existing vetted templates and validators.
7. Use deterministic planner fallback when the router fails, times out, emits an invalid call, or returns `NoMatchingAction`.
8. Persist the selected operation, schema version, validation diagnostics, duration and fallback reason; do not persist secrets.

## SINA-specific fine-tuning data

Build a private dataset from the actual `OPERATIONS` table and test prompts across Godot, Unity and Unreal:

- Create scenes, entities, components, transforms, materials, cameras, lights, physics, input, audio, rules and animation.
- Convert Persian and English game briefs into the correct operation and arguments.
- Include multi-step tasks with tool-result context.
- Include backend-specific capability menus and unsupported-operation negatives.
- Include invalid/missing arguments, unknown entities, duplicate IDs, unsupported components and requests that must return `NoMatchingAction`.
- Include repair prompts based on real validator diagnostics.
- Keep held-out human-authored prompts; do not rely only on model-generated evaluation examples.

Fine-tune FunctionGemma using its own chat template and answer-token loss. Compare base FunctionGemma, Prevon Pulse, and the SINA fine-tune on identical held-out tests. Do not adopt Prevon's tool definitions or training rows without verified rights.

## Evaluation gates

- Operation-name accuracy, exact argument accuracy and complete-call success.
- Unsupported-operation false dispatch rate and correct no-match rate.
- Per-backend and Persian/English results.
- Multi-step completion rate, number of repair rounds and invalid-call rate.
- CPU latency (median/p95), model size, peak memory and target-device performance.
- Full existing test suite plus adversarial tests proving the router cannot bypass schema, capability, budget, sandbox or idempotency checks.

## Delivery boundary

This change records the integration design only. No model binary, third-party runtime, new executable tool, or claim of a working model integration is added. Runtime work should be implemented behind a separately testable `ToolRouter` interface after the model checkpoint and licensing are approved.
