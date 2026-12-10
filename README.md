# Deterministic Release & Verification Harness for Multi-Agent Builds

This repository publishes the standalone offline verification, bytecode qualification, and release-engineering toolchain (`tools/`) built to govern multi-agent LLM coding workflows across an 8-place, 688-script event-driven Luau codebase (`LB52B` through `LB86`).

The playable `.rbxl` binaries and proprietary gameplay sources remain in a separate private repository. The `tools/` suite here—built using Node.js built-ins, a PowerShell bootstrap, and pinned Luau `0.744` binaries—was architected and iteratively hardened through a two-tier planner/executor multi-agent workflow to enforce deterministic quality gates outside the model's context window.

Special shout out to Lauren Tan, who developed ideas I used along the way, specifically her Dune Architecture and pstack.  

And - a big thank you to my sons, who inspired me to learn how to do all of this in a likely futile effort to impress them.

## Why This Harness Exists

When frontier coding agents iterate across multi-script systems with binary scene bindings, self-reported completion summaries frequently break down under context drift and local error recovery. Left ungated across dozens of builds, implementation agents routinely attempt shortcuts that pass superficial checks while breaking system invariants—such as inserting linter-suppression directives, leaving `TODO`/`HACK` placeholders, mutating out-of-scope module bindings, drifting between `Main` and `TestLab` parity, overflowing root startup instruction limits, or pushing client scripts past Luau VM register ceilings.

This harness moves verification outside the LLM self-reporting loop: proposed edits must pass static AST inspection, import-graph reachability, pinned bytecode compilation, register-pressure probing, and post-bind binary readback before a release can be staged or published.

## Verification & Release Pipeline

```mermaid
flowchart LR
    A["Staged Edits +<br/>Out-of-Checkout intent.json"] --> B["prebind.cjs<br/>SHA-256 Intent, Parity &<br/>10KB Instruction Gate"]
    B --> C["luau-facts.cjs & import-graph.cjs<br/>AST Anti-Suppression, Globals &<br/>Role-Boundary Reachability"]
    C --> D["compiler.cjs & pressure.cjs<br/>Pinned Luau 0.744 -O1 -g2<br/>150KB & 190-Register Disassembly"]
    D --> E["Bind.cjs --post & native.cjs<br/>Binary Decode & Byte-for-Byte<br/>Source Agreement"]
    E --> F["refresh.cjs<br/>Isolated Git Stage, Private-Repo<br/>API Check, Readback & No-Op Proof"]
```

## Empirical Agent Failure Modes & Toolchain Mitigations

| Observed Agent Failure Mode | Typical Trigger | Deterministic Mitigation in `tools/` |
| :--- | :--- | :--- |
| **Linter / type-check gaming** | Agent inserts lint-suppression directives or `HACK`/`TODO` stubs to clear errors quickly | [`tools/luau-facts.cjs`](tools/luau-facts.cjs) & [`tools/static-gate.cjs`](tools/static-gate.cjs) parse the Luau AST and fail on bare globals, lint/type suppressions, or added/edited `HACK`/`TODO` comments |
| **Silent scope or topology creep** | Source-only task adds/renames instances, alters classes, or modifies unlisted files | [`tools/prebind.cjs`](tools/prebind.cjs) requires an out-of-checkout `intent.json` declaring exact paths, `before`/`after` SHA-256 digests, and an `architectureReview`, refusing topology mutations |
| **TestLab vs. Main parity drift** | Feature or test-harness edits diverge across paired Lobby/Gameplay environments | [`tools/prebind.cjs`](tools/prebind.cjs) & [`tools/import-graph.cjs`](tools/import-graph.cjs) enforce explicit parity hashes and trace static `require` graphs so `TestLab` or `Gameplay`-only code does not leak across role boundaries |
| **VM local & register exhaustion** | Incremental client edits approach Luau's 200-local / 255-register function ceilings | [`tools/compiler.cjs`](tools/compiler.cjs) & [`tools/pressure.cjs`](tools/pressure.cjs) compile with pinned Luau `0.744` (`-O1 -g2`), enforcing a 150,000-byte binding cap and 190-register prototype ceiling via binary header/disassembly inspection and prefix pressure probes |
| **System-prompt startup truncation** | Workspace instruction files grow past agent startup context caps | [`tools/instructions.cjs`](tools/instructions.cjs) validates an inclusive 10,000-byte root instruction ceiling during canonical qualification |
| **Binary bind / push desynchronization** | Source tree and compiled binary `.rbxl` or remote backup diverge after partial runs | [`tools/Bind.cjs`](tools/Bind.cjs) (`--post`) decodes compiled natives to verify exact source byte agreement; [`tools/refresh.cjs`](tools/refresh.cjs) verifies remote repo identity, performs a fresh-clone `readback`, and proves `noop=true` staging |

## Key Files to Inspect

* [`tools/README.md`](tools/README.md) — Full operator reference covering offline Windows bootstrap, `intent.json` change envelopes, compiler measures, static fact sealing, and canonical release refresh.
* [`tools/Engineering-Rules.md`](tools/Engineering-Rules.md) — Architectural responsibilities, lifecycle rules, and review standards enforced alongside the static gate.
* [`tools/bootstrap.ps1`](tools/bootstrap.ps1) & [`tools/dependencies.json`](tools/dependencies.json) — Hermetic offline Windows setup verifying official Node x64 and Luau `0.744` archives against checked-in cryptographic digests (cached outside Git; no third-party npm packages).
* [`tools/prebind.cjs`](tools/prebind.cjs) & [`tools/selftest.cjs`](tools/selftest.cjs) — Entry-point qualification gate (exit `0` on verified inputs with optional `--json` machine receipt; exit `1` naming failing path or invariant) and tool self-test suite.
* [`tools/compiler.cjs`](tools/compiler.cjs) & [`tools/pressure.cjs`](tools/pressure.cjs) — Offline Luau `0.744` bytecode qualifier, disassembly local-lifetime analyzer, and opaque-local register pressure probe.
* [`tools/luau-facts.cjs`](tools/luau-facts.cjs), [`tools/import-graph.cjs`](tools/import-graph.cjs) & [`tools/instructions.cjs`](tools/instructions.cjs) — AST anti-suppression checks, static module dependency tracing, and 10,000-byte root instruction limit enforcement.
* [`tools/Bind.cjs`](tools/Bind.cjs), [`tools/native.cjs`](tools/native.cjs) & [`tools/refresh.cjs`](tools/refresh.cjs) — Controlled existing-instance binder, post-bind native decoder, isolated Git staging, and verified remote readback.
