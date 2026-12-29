---
name: vue
description: >-
  Vue 3 and 3.5+ <script setup> Composition API, Reactive Props Destructure,
  ref vs reactive reactivity safety, defineModel, composables, and Options API
  patterns. Use when authoring or debugging .vue Single File Components or Nuxt
  apps. Do not use for React, Svelte, or plain backend code.
license: MIT
compatibility: Vue 3 and 3.5+ / Nuxt
category: framework
version: 2.2.0
paths:
  - "**/*.vue"
  - "nuxt.config.*"
metadata:
  author: fecode
---

## When to use

- authoring or debugging `.vue` Single File Components (SFCs)
- working with Vue 3 `<script setup>`, Vue 3.5+ Reactive Props Destructure, or Options API
- extracting `use*` composables or debugging lost reactivity (`ref`, `reactive`, `toRefs`, `computed`, `watch`)

## When not to use

- React, Svelte, or standalone CSS tasks unrelated to Vue components
- backend API work unrelated to Vue or Nuxt

## Instructions

- **Inspect `package.json` and nearby `.vue` files first**: Check the Vue version (`2.x` vs. `3.x` vs. `3.5+`), whether Nuxt is used, and whether the codebase uses Composition API (`<script setup>`) or Options API (`export default { ... }`). Never switch a file's API style unless migration is requested.
- **Vue 3.5+ Reactive Props Destructure**: When `package.json` uses Vue `>= 3.5`, destructure `defineProps` directly with native JavaScript defaults (`const { title, count = 0 } = defineProps<Props>()`) instead of `withDefaults()`. Use factory functions for object/array defaults (`items = () => []`), and pass destructured props to `watch` or composables as getters (`() => count`).
- **`ref` vs. `reactive` and `defineModel`**: Prefer `ref()` for primitives and replaceable objects so variable destructuring or reassignment cannot silently break reactivity. Use `defineModel()` (Vue 3.4+) for two-way `v-model` bindings in modern Vue 3 components.
- **Computed vs. watchers**: Derive reactive values with `computed()`; reserve `watch()` and `watchEffect()` strictly for async/external side effects with cleanup (`onWatcherCleanup` in 3.5+ or `onCleanup`).

## Rules

- **Never mutate props directly**: Emit typed events via `defineEmits` or use `defineModel()` for controlled parent updates.
- **Preserve reactivity across destructuring**: Never destructure a `reactive()` object directly (`const { count } = state`) without `toRefs(state)`, and wrap destructured props in `() => prop` when passing them to `watch()` or composables expecting reactive sources.
- **Keep SFCs focused**: Extract reusable stateful logic into composables (`composables/use*.ts`) and split oversized templates into smaller components with clear slot boundaries.

## Anti-Patterns

- **Destructuring `reactive()` or watching raw destructured props**: `watch(count, ...)` on a destructured prop stops tracking updates—pass `() => count` instead.
- **Redundant `withDefaults()` in Vue 3.5+**: Use Reactive Props Destructure defaults (`const { count = 0 } = defineProps<Props>()`) on Vue 3.5+.
- **Using `watch()` for derived state**: Imperative updates drift out of sync—use `computed()`.
- **Mutating props directly**: Violates one-way data flow and triggers Vue runtime warnings.

## Workflow

1. Inspect `package.json` (`vue` version, `nuxt`, `vue-tsc`) and nearby `.vue` components before writing code.
2. Implement changes matching the project's `<script setup>` or Options API conventions and reactivity boundaries.
3. Run project typecheck (`npx vue-tsc --noEmit` if configured), lint, build, and test scripts.

## Examples

### Vue 3.5+ Reactive Props Destructure and Watch Getter

```vue
<script setup lang="ts">
import { computed, watch } from "vue";

const { title, count = 0 } = defineProps<{
  title: string;
  count?: number;
}>();

const modelValue = defineModel<string>({ default: "" });
const doubled = computed(() => count * 2);

watch(
  () => count,
  (next) => {
    console.debug("Count changed:", next);
  }
);
</script>
```

## References
- Vue 3.5+ Reactivity Patterns: references/vue-patterns.md (Reactive Props Destructure, `ref` vs `reactive`, `defineModel`, and `onWatcherCleanup`)
