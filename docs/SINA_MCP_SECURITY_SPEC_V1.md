# SINA MCP Security Specification V1

## 1. Trust boundaries

Treat every MCP request, prompt-derived value, asset reference, script, project file and engine output as untrusted. MCP tools are a policy boundary, not thin direct calls to the adapter.

## 2. Required request controls

Every write tool must:
- Require a caller-provided `idempotencyKey`.
- Carry a trace ID from request metadata/header; generate UUIDv7 only at the trusted ingress if absent.
- Validate arguments against a strict schema (reject unknown fields where appropriate).
- Authorize the requested capability against the project-scoped token.
- Propagate cancellation when the HTTP/WebSocket/MCP request disconnects.
- Apply operation-specific timeout, payload and rate limits.
- Emit an audit record for success and failure.

No tool wrapper may call EngineAdapter before validation and authorization.

## 3. Capability model

Issue scoped capabilities per project and, where practical, per run. Example scopes: project:read, project:write, scene:write, entity:write, asset:read, runtime:start, runtime:stop, screenshot:read, build:create, diagnostics:read.

Tokens must be short-lived or revocable, audience-bound, least-privilege and never logged in plaintext. Do not use one global unrestricted token for all projects.

## 4. Sandbox and process isolation

- Confine project file operations to a canonical project root.
- Resolve symlinks and reject traversal outside the root.
- Run engine processes under a dedicated low-privilege identity/container.
- Enforce CPU, memory, disk, process-count and wall-clock budgets.
- Kill process trees on timeout, cancellation and shutdown.
- Deny network egress by default; permit only explicit allowlisted endpoints when required.
- Do not expose arbitrary shell or host filesystem tools through MCP.

## 5. Asset and URL safety

- Accept only known asset-library references or uploaded content handled by a controlled ingestion path.
- Block loopback, private, link-local, metadata-service and otherwise prohibited destinations.
- Validate redirects and DNS resolution at connection time.
- Record source URL/provider, license, attribution, hash and ingestion time.
- Scan/validate archive entries before extraction; reject path traversal and decompression bombs.

## 6. Script and generated-code safety

Generated scripts are untrusted code. Do not execute them in the host process. Apply sandbox limits, explicit approval/policy gates where needed, static checks where feasible, and complete audit provenance. No arbitrary shell execution.

## 7. Audit logging

Append-only JSONL records, partitioned by date (for example `<date>.log.jsonl`). Include timestamp, actor/client, project ID, tool name, request/trace ID, idempotency key hash, authorization decision, outcome, duration and safe error code. Exclude credentials, raw secrets and sensitive payloads. Restrict audit read access and define retention.

Audit events are required for denied requests and failed operations as well as successful writes.

## 8. Output sanitization

Before returning engine logs, diagnostics, screenshots or build metadata, remove secrets, environment values, internal absolute paths and unsafe markup. Bound output size and paginate logs.

## 9. Security acceptance checklist

- [ ] Strict schema validation on every tool.
- [ ] Project ownership and capability checks.
- [ ] Idempotency key mandatory on 100% of write tools.
- [ ] AbortSignal propagation and process-tree cleanup.
- [ ] Path traversal and symlink escape tests.
- [ ] SSRF and redirect/DNS rebinding tests for asset ingestion.
- [ ] Resource quotas and rate limits.
- [ ] Audit record on allow, deny, success and failure.
- [ ] Secret/path/log sanitization tests.
- [ ] No arbitrary shell or unrestricted host filesystem access.
