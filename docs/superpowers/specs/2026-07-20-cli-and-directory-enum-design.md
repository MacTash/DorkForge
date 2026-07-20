# DorkForge CLI + Directory Enumeration Design

**Date:** 2026-07-20  
**Status:** Draft for review  
**Scope:** Make DorkForge CLI-native; add active directory enumeration and passive path→dork bridge; ship bundled wordlists.

---

## 1. Problem

DorkForge is a strong **AST-based multi-engine dork compiler** with a React UI, but:

- There is **no CLI** — operators cannot script, pipe, or CI-integrate compile/lint/preset flows.
- There is **no active recon** — directory/path discovery is left to external tools with no bridge back into dork generation.
- The core (`src/lib`) is solid but only reachable through the browser.

Goal: a **human-first CLI** that reuses the existing compiler/linter, adds **authorized HTTP path enumeration**, and **feeds discoveries back into dork queries**.

---

## 2. Goals and non-goals

### Goals (v1)

1. **CLI-native** entrypoint: `dorkforge <command>` with discoverable help, JSON output, correct exit codes.
2. **Shared core**: CLI and web both use `src/lib` (AST, compiler, linter) — no duplicated query logic.
3. **Commands**: `compile`, `lint`, `preset` (list/show/apply), `enum dir`, `dork-from-paths`.
4. **Active directory enumeration** against a single base URL with wordlist, extensions, concurrency, status filters, JSON/text output.
5. **Passive bridge**: paths (or enum JSON hits) → multi-engine dorks via AST (`SITE` + `INURL`).
6. **Bundled wordlists** so `enum dir` works out of the box; external wordlists still supported.
7. **Tests** for compiler-facing CLI paths and enum URL/wordlist construction (mocked HTTP).
8. **Ethics**: legal notice in help/README; identifiable User-Agent; conservative default concurrency.

### Non-goals (v1)

- Full ffuf/gobuster/dirsearch replacement (no recursion, no vhost/DNS/S3 modes, no interactive filter shell).
- Search-engine scraping or automated Google querying.
- Publishing to npm as a public package (bin is local/`npx`-ready; publish can follow later).
- Full monorepo tooling (pnpm workspaces / separate packages) — layout only.
- React UI for enum (module is importable later; no UI work in this slice).
- Proxy, client certs, raw request replay, auto-calibration.

---

## 3. Architecture (Approach 1 — lightweight shared-core layout)

```text
src/
  lib/                 # EXISTING — AST, compiler, linter (shared)
  enum/                # NEW — active HTTP path enumeration
    types.ts
    wordlist.ts        # load, dedupe, expand extensions
    client.ts          # fetch + timeout
    pool.ts            # concurrency / optional rate limit
    matcher.ts         # status include/exclude
    runner.ts          # orchestration + progress to stderr
    report.ts          # text + JSON serialization
  cli/
    index.ts           # bin entry (#!/usr/bin/env node)
    program.ts         # commander root
    commands/
      compile.ts
      lint.ts
      preset.ts
      enum-dir.ts
      dork-from-paths.ts
    format.ts          # color, quiet, JSON helpers
    paths.ts           # resolve data/ + wordlists/ relative to package root
  data/                # EXISTING — presets, operators, categories
  ...                  # React UI unchanged

wordlists/
  common.txt           # default ~300 curated high-signal paths
  sensitive.txt        # configs/backups/secrets-ish paths (authorized use only)
  README.md            # attribution, usage, SecLists pointer

docs/superpowers/specs/
  2026-07-20-cli-and-directory-enum-design.md
```

### Packaging

| Concern | Choice |
|--------|--------|
| Runtime | Node ≥18, ESM (`"type": "module"`) |
| Arg parser | **commander** (Node ecosystem standard; clig.dev-friendly) |
| Dev run | `tsx src/cli/index.ts` |
| Build | **tsup** → `dist/cli/index.js` (+ sourcemap) |
| Binary | `"bin": { "dorkforge": "./dist/cli/index.js" }` |
| Scripts | `cli`, `build:cli`, `test`; keep existing Vite `dev`/`build` |
| Data resolution | Resolve `wordlists/` and `src/data/` from package root (works from source and installed package) |

Web app remains Vite/React; no dependency on CLI packages at runtime.

---

## 4. CLI surface

Aligned with [Command Line Interface Guidelines](https://clig.dev/): human-first defaults, stdout for data, stderr for progress/errors, `--json` for machines, zero exit on success.

```text
dorkforge <command> [options]

Global:
  -h, --help
  -V, --version
  --json                 Machine-readable output where applicable
  -q, --quiet            Suppress non-essential stderr
  --no-color             Disable ANSI (also honors NO_COLOR, non-TTY)
```

### 4.1 `compile`

Build dorks from flags (or AST JSON on stdin).

```bash
dorkforge compile --site example.com --filetype pdf --inurl admin -e google
dorkforge compile --site example.com -e all --json
dorkforge compile --ast query.json
cat query.json | dorkforge compile --ast -
```

**Flags:** `--site`, `--filetype`, `--inurl`, `--intitle`, `--intext`, `--phrase`, `--term`, `--exclude` (repeatable or comma-separated), `-e, --engine` (`google|bing|duckduckgo|all`, default `google`), `--ast <file|->`.

**Output (human):** query string(s) + search URL(s) + warnings.  
**Output (`--json`):** `CompiledQuery` or map of engines.

### 4.2 `lint`

```bash
dorkforge lint "site:example.com filetype:pdf"
dorkforge lint --ast query.json -e bing
```

Exit code `1` if any **error**-severity findings; warnings alone exit `0` (unless `--strict`).

### 4.3 `preset`

```bash
dorkforge preset list
dorkforge preset show drive_exposure
dorkforge preset apply drive_exposure --site target.com -e all
```

Reads existing `src/data/presets.json`. Apply merges optional CLI overrides (`--site`, etc.) onto preset AST then compiles.

### 4.4 `enum dir`

Active HTTP path enumeration (authorized targets only).

```bash
dorkforge enum dir -u https://target.example -w wordlists/common.txt
dorkforge enum dir -u https://target.example          # uses bundled common.txt
dorkforge enum dir -u https://target.example -w wordlists/sensitive.txt \
  -x php,html,txt -t 10 -s 200,301,302,403 --json -o hits.json
```

| Flag | Default | Notes |
|------|---------|--------|
| `-u, --url` | required | Base URL; only `http:` / `https:` |
| `-w, --wordlist` | bundled `wordlists/common.txt` | Path; `-` = stdin |
| `-x, --extensions` | none | Comma list; also probes bare word |
| `-t, --threads` | `10` | Concurrency (cap documented; soft max 50) |
| `--timeout` | `10` | Seconds per request |
| `-s, --status` | `200,204,301,302,307,401,403` | Match set |
| `--exclude-status` | — | Optional blacklist |
| `-H, --header` | — | Repeatable `Name: Value` |
| `--user-agent` | `DorkForge/<version> (authorized recon; +cli)` | Identifiable; overridable |
| `--follow-redirects` | off | Report 3xx; do not chase by default |
| `--rate` | unlimited | Optional max requests/second |
| `-o, --output` | — | Write results file (still print summary to stderr unless quiet) |
| `--json` | off | JSON array of hits to stdout |
| `--method` | `GET` | v1: GET only (HEAD optional stretch) |

**Hit record:**

```ts
interface EnumHit {
  path: string;
  url: string;
  status: number;
  length: number;
  redirect?: string;
}
```

**Progress:** stderr only (counts, rate). No progress animations when stderr is not a TTY.

**Safety:**

- Help text and README restate: use only on systems you are authorized to test.
- Scheme validation; reject non-http(s).
- Conservative default threads (10).
- No hard auth gate in v1 (lab-friendly); stderr banner on start with target URL.

### 4.5 `dork-from-paths`

Passive / bridge command.

```bash
dorkforge dork-from-paths --site target.example -e all < paths.txt
dorkforge enum dir -u https://target.example --json \
  | dorkforge dork-from-paths --site target.example --from-enum-json -e all
```

- Input: newline paths, or `--from-enum-json` (array of `EnumHit` or `{ hits: EnumHit[] }`).
- Builds AST: optional `SITE` + OR of `INURL` values.
- Enables compiler sharding when OR size exceeds engine profile limits (`shardingEnabled: true`).
- Output: same as `compile`.

---

## 5. Wordlists

Directory enumeration requires wordlists. v1 ships **curated, compact** lists under `wordlists/` (not a full SecLists mirror).

| File | Purpose | Size target |
|------|---------|-------------|
| `common.txt` | Default scan: admin panels, APIs, static assets, common CMS paths | ~250–400 lines |
| `sensitive.txt` | Higher-signal configs/backups (`.env`, `backup`, `phpinfo`, etc.) | ~150–250 lines |
| `README.md` | How to use; legal note; pointer to [SecLists](https://github.com/danielmiessler/SecLists) Web-Content lists for larger jobs | — |

**Rules:**

- One path segment/path per line; `#` comments and blank lines skipped.
- Leading `/` optional (normalized).
- Extension expansion: for word `admin` and `-x php,html` → `admin`, `admin.php`, `admin.html`.
- Deduplicate after expansion.
- **Do not** vendor multi-MB SecLists into git; document `git clone` / path to external `-w`.
- Bundled lists are **original curated content** inspired by common public patterns (no wholesale GPL/copyleft dump). Attribute SecLists as recommended external source only.

**CLI convenience (optional v1.1):** `dorkforge wordlist path common` prints resolved filesystem path — not required for v1 if `-w` default is clear in help.

---

## 6. Data flow

```text
[flags | AST JSON | preset]
        │
        ▼
   formState / AST builders  ──►  RootNode
        │
        ▼
   DorkCompiler / QueryLinter  (src/lib)
        │
        ▼
   stdout (query / JSON)     stderr (warnings)

[wordlist] + [base URL]
        │
        ▼
   wordlist.expand → paths[]
        │
        ▼
   pool + client GET
        │
        ▼
   matcher → EnumHit[]
        │
        ├── stdout text/JSON
        └── pipe → dork-from-paths → AST → compile
```

---

## 7. Error handling and exit codes

| Code | Meaning |
|------|---------|
| `0` | Success (lint: no errors; enum: completed, even if 0 hits) |
| `1` | User/input error, lint errors (or `--strict` warnings), enum fatal config |
| `2` | Unexpected internal failure |

**Messages:** rewrite errors for humans on stderr; suggest correct flags. Example: missing `-u` → show concise enum help.

**Ctrl-C:** abort pool promptly; print partial hit count to stderr; exit non-zero (130 if signal mapping is straightforward).

**Network errors per path:** count as soft failures (stderr debug only with `--debug`); do not abort entire scan unless failure rate exceeds threshold (e.g. first 20 requests all fail → abort with clear message).

---

## 8. Testing

| Layer | What |
|-------|------|
| Unit | Wordlist parse/expand/dedupe; URL join; status matcher; AST builders used by CLI |
| Unit | `dork-from-paths` AST shape + compile snapshot for small path sets |
| Integration | CLI `compile`/`lint`/`preset list` via `node dist/cli` or `tsx` spawn |
| Integration | `enum dir` against mock HTTP server (Node `http.createServer`) — fixed status map |
| Manual | Smoke against local static server with known paths |

**Runner:** Node built-in test (`node:test`) + `tsx`, or **vitest** if preferred for TS DX. Recommendation: **vitest** (already Vite ecosystem).

---

## 9. Implementation plan (high level)

Ordered for reviewability; detailed plan follows user approval of this spec.

1. **Scaffold CLI** — commander, bin, `compile` + `lint` wired to `src/lib`.
2. **Presets command** — list/show/apply from `presets.json`.
3. **Wordlists** — add `common.txt`, `sensitive.txt`, README; loader module.
4. **Enum engine** — client, pool, matcher, runner; mock-tested.
5. **`enum dir` command** — flags, progress, JSON, output file.
6. **`dork-from-paths`** — stdin/JSON bridge + sharding.
7. **Docs** — README CLI section, legal banner, SecLists pointer.
8. **Build scripts** — `build:cli`, ensure `files` includes `wordlists/`.

---

## 10. Best-practice checklist (sources)

From **clig.dev**, **12-factor CLI**, gobuster/ffuf/dirsearch patterns:

- [x] Prefer flags over positional args for multi-field commands  
- [x] Full-length flags + short aliases for common ones  
- [x] stdout = data; stderr = progress/logs  
- [x] `--json` for machine consumers  
- [x] Exit codes meaningful  
- [x] Color off when non-TTY / `NO_COLOR`  
- [x] Quiet mode  
- [x] Conservative concurrency; identifiable UA  
- [x] Wordlist comments; extension expansion  
- [x] Status match/filter  
- [x] Do not silently scrape search engines  
- [x] Document authorization requirement  

---

## 11. Risks and mitigations

| Risk | Mitigation |
|------|------------|
| Users run enum against unauthorized targets | Clear legal text; identifiable UA; no stealth features |
| Scope creep toward full fuzzer | Hard non-goals list; no recursion in v1 |
| Dual web/CLI drift | Single `src/lib`; no second compiler |
| Huge wordlists bloating repo | Curated small defaults; external path for SecLists |
| TypeScript dual build pain | tsup for CLI only; Vite stays for web |

---

## 12. Success criteria

- `npx tsx src/cli/index.ts compile --site example.com --filetype pdf` prints a valid Google dork and URL.
- `dorkforge lint` fails with exit 1 on known-bad queries.
- `dorkforge enum dir -u http://127.0.0.1:<mock> -w wordlists/common.txt --json` returns expected hits only.
- `dork-from-paths` produces compilable multi-engine queries from enum JSON.
- Existing Vite web build still succeeds unchanged.
- Unit/integration tests pass in CI-friendly form (`npm test`).

---

## 13. Open decisions (resolved for v1)

| Topic | Decision |
|-------|----------|
| Architecture | Approach 1: shared `src/lib` + `src/cli` + `src/enum` |
| Enum scope | Active `enum dir` + passive `dork-from-paths` |
| Default wordlist | Bundled `wordlists/common.txt` when `-w` omitted |
| Auth hard-block | No (warn only) |
| Recursion | Out of scope v1 |
| CLI framework | commander |

---

## Appendix: Example end-to-end session

```bash
# 1. Compile a recon dork
dorkforge compile --site acme.example --inurl admin --filetype env -e all --json

# 2. Enumerate authorized lab target
dorkforge enum dir -u https://lab.acme.example \
  -w wordlists/common.txt -x php,txt -t 10 --json -o /tmp/hits.json

# 3. Turn hits into follow-up dorks
dorkforge dork-from-paths --site acme.example --from-enum-json -e google < /tmp/hits.json

# 4. Apply a cloud exposure preset
dorkforge preset apply drive_exposure --term acme -e google
```
