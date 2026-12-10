# CatTD release engineering

## Windows setup and offline verification

Run these commands from a clean snapshot in Windows PowerShell or PowerShell 7. Bootstrap verifies the official Node x64 executable, Luau zip and four extracted executables against the checked-in lock. It places them under the user's local application data, outside Git. The setup can be dot-sourced again offline when the two downloads are cached. Windows PowerShell 5.1 or PowerShell 7 with Expand-Archive suffices. The gate uses only Node built-ins and these Luau tools.

```powershell
. ./tools/bootstrap.ps1
& $env:CATTD_NODE tools/prebind.cjs --mode snapshot --root .
& $env:CATTD_NODE tools/selftest.cjs --mode snapshot --root .
```

When the pinned Node is on PATH, the ordinary clone command is `node tools/prebind.cjs`. The output names the roles, counts, timing and limiting metrics. Add `--json <new-file-outside-checkout>` for the complete machine receipt. Exit 0 means qualification passed for those inputs. Exit 1 includes the failing path or invariant. Run the gate before the binder or Studio. The canonical command is `node runtime/tools/prebind.cjs --mode canonical --root .`. The canonical mode additionally authenticates the preceding review, checks its index and hashes every listed byte. The accepted LB52B index excludes transient adjacent place lock files, which are reported explicitly. Final-index mode requires exact coverage of the entire task folder except the index itself.

The clone contains all eight accepted natives, 688 sources and their instance classes. Choose the registered build, environment and role from release.json. Verify the snapshot before opening a restored native. The private canonical evidence index stays in the canonical package. Hosted assets, access grants, account saves and historical or unreleased work retain their original storage. Verification runs offline after bootstrap. Fresh Windows Git operations use Git for Windows 2.56.0.windows.4. The installer digest, release sites and licenses are in dependencies.json. Git and ordinary sign-in are needed for refresh and remote readback.

## Proposed changes and existing-instance binding

Use the exact current sealed inputs. Create a separate staged directory with the hierarchy `published/Main/Gameplay/src/...` or its corresponding package. Stage only intended edits or a complete role source tree. The binder can replace sources on existing instances. New, removed or renamed instances and class changes require separate native authoring and approval of the new binding inventory. The wrapper refuses these in a source-only change.

Place intent.json beside the staged directory. Each edit must name its package, dotted instance path, accepted SHA, proposed SHA and reason. An attributed semantic review covers new inline panels, specialist behavior, lifecycle and observer ownership. Apply [the engineering rules](Engineering-Rules.md). A change to either side of a divergent path needs a separately reviewed pair with the previous hashes and the exact proposed hashes. An unlisted divergence fails. When equality is restored, supply both equal new hashes. For a new difference use null for previous. Update the versioned parity inventory through review when adopting a new baseline.

```json
{
  "staged": "staged",
  "reviewer": "<reviewer>",
  "architectureReview": "<reviewed responsibilities, inputs and event ownership>",
  "changes": [
    {"package":"published/Main/Gameplay","path":"<exact instance>","before":"<accepted sha256>","after":"<new sha256>","reason":"<why>"}
  ],
  "parity": [
    {"build":"published","role":"Gameplay","path":"<exact instance>","class":"ModuleScript","previous":{"Main":"<old>","TestLab":"<old>"},"Main":"<new>","TestLab":"<new>","reason":"<reviewed difference>","reviewer":"<reviewer>"}
  ]
}
```

Use an empty parity array for a shared change that preserves hash equality. Keep intent and JSON reports outside the checkout. From the canonical root, use the following commands after providing the real paths. The bind command is for an authorized future candidate. It repeats qualification, holds checked input bytes and writes the native and readback manifest into a fresh directory. It creates the legacy Baseline.json privately and always supplies an explicit filename. Direct legacy invocation lacks these protections.

```text
node runtime/tools/prebind.cjs --mode canonical --root . --changes ../work/intent.json
node runtime/tools/prebind.cjs --mode canonical --root . --changes ../work/intent.json --package published/Main/Gameplay --bind ../work/new-output --filename Candidate.rbxl
node runtime/tools/prebind.cjs --mode canonical --root . --changes ../work/intent.json --package published/Main/Gameplay --post ../work/new-output/Gameplay-Candidate-Bindings.json --filename Candidate.rbxl
node runtime/tools/prebind.cjs --index ../task/Artifact-Index.json
```

Pass `--pin <trusted-index-sha256>` to independently authenticate a finalized index. Post-bind requires matching baseline and candidate, changed-path set, native hash, decoded native source bytes, source paths, classes, lengths and hashes. Preserve referenced sources and the prior release. Native decoding covers script/source agreement, not whole-scene semantics.

## Compiler measures

The pinned 0.744 compiler qualifies every distinct staged or inherited source using -O1 -g2. Every binding has a 150,000 raw byte limit. Every emitted prototype, including nested functions, has a 190-register limit. Both limits include the stated value. A compiler refusal identifies the source and, for a frame over the project limit, the function. Split the function or move a responsibility into a bound module. The client AST counts direct chunk declarations, including each name in a multi-name declaration and local functions. Debug local lifetimes use inclusive instruction endpoints from the compiler disassembly. Overlapping names may share storage. An opaque-local pressure probe reports the largest passing prefix and the immediately failing prefix, held live through the actual client. The binary prototype header provides exact upvalues, arguments and maxstacksize, including temporary registers, for every emitted function.

Upstream documents 200 locals, 200 upvalues and 255 registers per function. Declared client names cannot grow above the accepted role baseline. The active-client held-local floors and chunk ceilings still apply. The JSON includes each root, per-function margins, limiting functions, deltas and calibrated prefix trials. Compiler results describe the pinned offline flags. [Luau limits](https://luau.org/compatibility/#implementation-limits) · [Pinned compiler](https://github.com/luau-lang/luau/tree/0.744) · [Node release checksums](https://nodejs.org/dist/v24.22.3/SHASUMS256.txt)

Canonical runs also validate the inclusive 10,000-byte root instruction limit and the frozen archive mirror if its directory exists. The independent cutover receipt identifies the archive and History holds the exact mirror recovery copy. A portable snapshot has no canonical instruction or archive dependency.

The Luau AST checks bare global reads, global assignments, Luau lint/type suppression directives and added or edited HACK/TODO comments. Runtime properties and strings are separate syntax. Import checks follow bound paths and the calling side through shared modules. Use a literal child path, a service alias or a `script` parent path for imports. Move legitimately shared modules to replicated storage. A truly dynamic lookup needs a traceable bound dependency before the gate can qualify it. Roblox's real client PlayerModule must resolve through the local player's PlayerScripts.

The LB69 Test Lab scenario proof applies to two exact require sites in the Lobby client. Its active Begin dispatch only reaches Lobby or Returned in that role. The gate verifies the paired Gameplay client and both bound targets and pins both role identities and the guard bindings. A change to any supporting input removes this proof from the corresponding role graph. If the conditional imports remain, give Master the changed guard evidence for review or put Gameplay-only code in the Gameplay role.

`reviewed-static-facts.json` stores source facts keyed by raw SHA-256 and fingerprints the tools, definitions and rules. Reuse needs the matching export seal, fingerprints and source bytes. The gate recompiles and reparses misses, checks the sealed role graphs and checks each changed role graph again after the overlay. No source or dependency exception is stored in the facts. For a baseline review, add `--facts <new-file-in-staging>` to a full gate invocation to generate a proposal with exact observations. Review the proposal and verifier result, then replace the reviewed facts, refresh the tool seal, and review the protected launcher's pins together. An emitted proposal does not authorize publishing, binding or adopting a baseline.

## After an accepted paired release

Master's current build selects the latest accepted verification. The canonical gate reads its four Candidates and four Recovery entries, cross-checks the current published revisions and authenticates the review, manifests and decoded sources. Earlier unchanged roles can be carried forward by referencing their accepted files. Only a newer accepted canonical source package can refresh a later release. The snapshot alone can restore the versions it contains.

For a different review layout, supply `--map runtime/path/to/reviewed-map.json` to canonical prebind and refresh. Give the map these fields: artifactIndex, indexSha256, readers (Main and TestLab, each with lobby and gameplay), roles (Candidates and Recovery, each with Main and TestLab, each with Gameplay and Lobby). Each role supplies manifest, manifestSha256, native, nativeSha256, sourceDirectory, place and publishedVersion. Paths may be bounded package-relative paths. The legacy reader relocates original absolute paths at their runtime directory. Bind this exact map's hash in release-policy.json after review. Update release/asOf, all eight sanitized place records, reviewed manifest SHA and bindingDigest (SHA-256 of UTF-8 JSON.stringify(rows,null,2) without a trailing newline), deliberate parity changes and reviewed planning content. Release tool updates require reviewing the export-tools.json file list, then refreshing export-seal.json for the exact new bytes. Sealing never authorizes a new path. Keep player-save exports, private media, raw handoffs, raw Current-Build and raw evidence outside the allowlist.

Stage in a new directory on the same volume as its parent. The default checkout must be clean and at the private origin's main head. Stage creates an isolated local Git checkout and qualifies its complete tree before returning the new SHA, tree and name-status preview. It leaves the original checkout and remote untouched. An identical refresh returns the existing SHA and noop=true. Review the preview before publication. Planning/design records are carried forward at their exact approved digests. A new planning export requires a reviewed sanitized document and matching digest. The A update appends only reviewed rule text to the existing workflow and a short tools link to the existing README.

```text
node runtime/tools/refresh.cjs --action stage --root . --checkout ../CatTD-GitHub --out ../prepared-release --json ../stage-result.json
node runtime/tools/refresh.cjs --action publish --checkout ../CatTD-GitHub --stage ../prepared-release --sha <prepared-main-sha> --privacy ../private-repo.json
node runtime/tools/refresh.cjs --action readback --out ../fresh-clone --sha <prepared-main-sha> --json ../local-master-receipt.json
```

Immediately before publish, independently read the repository with the authenticated GitHub connector or official repository API. Save its exact repository_full_name, visibility, id, default_branch and clone_url, plus verifiedAt (UTC), in private-repo.json outside Git. For GitHub's REST response, use full_name for repository_full_name. The script checks this independent observation, the exact fetch and push URLs, branch, prepared parent, remote main and clean state. It uses a normal fast-forward. If a push reports failure, it reads remote main before deciding whether the backup is pending. Resume the same prepared SHA after resolving a pending backup. Run readback even after an ambiguous push which the server accepted. Retain the receipt outside the snapshot and include it in the task's final index for Master incorporation. Re-run stage into a second fresh directory to prove a no-op. No Roblox operation is required for Git recovery.
