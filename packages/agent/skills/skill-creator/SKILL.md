---
name: skill-creator
description: >-
  Author, structure, validate, and trigger-tune reusable FeCode skill packages
  under .fecode/skills/<name>/SKILL.md (or workspace rule files under .fecode/rules/*.md).
  Supports capturing repeatable workflows or project learnings via /learn or /skill-creator.
  Use only when explicitly creating, editing, auditing, or converting a workflow into a skill.
  Do not load autonomously during normal feature implementation.
license: MIT
disable-model-invocation: true
metadata:
  author: fecode
  category: meta
  version: "1.0.0"
---

# Skill Creator

## When to use
- Creating a new project skill in `.fecode/skills/<name>/SKILL.md`
- Turning a repeated debugging lesson or project convention into a skill or rule via `/learn`
- Auditing trigger accuracy (`description`, `paths`, `When to use` / `When not to use`) and file layout of an existing skill

## When not to use
- Implementing normal application features when an existing domain skill already applies

## Instructions

### 1. Decide Scope: Skill Package vs. Workspace Rule
- Choose **`.fecode/rules/<topic>.md`** when capturing concise project-specific invariants (build commands, forbidden imports, local repo conventions) that apply unconditionally or by `paths:` across runs.
- Choose **`.fecode/skills/<name>/SKILL.md`** when capturing a reusable, step-by-step domain workflow, checklist, reference table, or helper script invoked on demand via `activate_skill` or `/<name>`.

### 2. Follow Open Agent Skills Frontmatter & Budget Rules
- **Directory & Name:** Place the file at `<scope>/<name>/SKILL.md`. `name` must be lowercase kebab-case (`^[a-z0-9]+(?:-[a-z0-9]+)*$`), at most 64 characters, and match its parent directory name.
- **Trigger Description:** Keep `description` concise (<= 1024 characters) covering *what* the skill does, *when* to activate it, and negative boundaries (*do not use for ...*).
- **Optional Runtime Controls:**
  - `paths:` array of glob patterns (`"src/components/**/*.tsx"`) to surface relevance hints when working in matching files.
  - `disable-model-invocation: true` for manual-only `/<name>` workflows with side effects.
  - `user-invocable: false` for background domain knowledge skills.
  - `context: fork` for read-only audit/critique skills that should execute isolated in `plan` mode.
- **Keep `SKILL.md` Focused:** Aim for <= 200 lines in `SKILL.md`; split lengthy lookup tables, matrices, or API examples into `<skill_dir>/references/*.md` and reusable Node scripts into `<skill_dir>/scripts/*.mjs`.

### 3. Preserve Security & Portability Invariants
- Never hardcode secrets, tokens, or absolute machine-specific paths inside skills.
- Keep shell commands parameterized and avoid embedding unvalidated user inputs into scripts.
- Note in instructions when scripts rely on `<skill_base_dir>` provided inside `<skill_content>`.

## Workflow
1. Check existing skills/rules (`list_directory`, `read_file`) to confirm whether an existing skill should be refined instead of creating a duplicate.
2. Draft clean frontmatter (`name`, `description`, `paths`, `metadata`) and crisp impact-ordered sections (`When to use`, `When not to use`, `Instructions`, `Workflow`, `Rules`, `Anti-Patterns`, `Examples`).
3. Split overflow reference matrices into `references/<topic>.md` and link them under `## References`.
4. Instruct the user to run `/skill validate <path>` (or run validation tests) to verify schema, naming, and catalog budget compliance.

## Rules
- Never put test fixtures or scratch files inside `packages/agent/skills/` (all subdirectories ship in the npm package).
- Ensure every new skill includes both `When to use` triggers and `When not to use` negative boundaries to prevent false-positive recommendations.

## Anti-Patterns
- Dumping textbook documentation or repeating generic coding rules already enforced by FeCode's system policy.
- Writing vague 5-word descriptions that cause the skill catalog to misfire or go unused.
- Monolithic 500-line `SKILL.md` files that blow prompt budgets instead of splitting `references/`.

## Examples

### Minimal Valid `.fecode/skills/<name>/SKILL.md` Template
```markdown
---
name: api-client-conventions
description: >-
  Enforce workspace REST/tRPC client error handling, retry policies, and Zod response
  parsing in frontend services. Use when editing src/api/** or data-fetching hooks.
  Do not use for CSS styling or component layout.
paths:
  - "src/api/**"
metadata:
  author: team
  category: architecture
  version: "1.0.0"
---
```
