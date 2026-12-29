# Vue 3 & 3.5+ Reactivity & Composition Patterns

## 1. Vue 3.5+ Reactive Props Destructure
Prior to Vue 3.5, destructuring `defineProps` broke reactivity. On **Vue `>= 3.5`**, reactive tracking is compiled automatically:
```vue
<script setup lang="ts">
import { watch } from "vue";

const { title, count = 0, tags = () => [] } = defineProps<{
  title: string;
  count?: number;
  tags?: string[];
}>();

// IMPORTANT: Wrap destructured props in a getter when passing to watch or composables!
watch(() => count, (val) => console.debug(val));
</script>
```
On **Vue `< 3.5`**, keep `withDefaults(defineProps<...>(), { ... })` or access `props.count`.

## 2. `ref()` vs. `reactive()` Decision Rule
- Prefer **`ref()`** by default: works uniformly for primitives and objects, survives object replacement (`user.value = nextUser`), and cannot silently lose reactivity via destructuring.
- Avoid passing unwrapped `reactive()` fields (`const { count } = state`) into variables or returning them from composables without `toRefs(state)`.

## 3. Two-Way Component Binding (`defineModel`, Vue 3.4+)
Replace manual `modelValue` prop + `update:modelValue` emit boilerplate on Vue 3.4+ with:
```ts
const search = defineModel<string>({ default: "" });
```

## 4. Clean Watchers (`onWatcherCleanup` in Vue 3.5+)
Register timer/AbortController teardown cleanly inside `watch` / `watchEffect` via `onWatcherCleanup(() => controller.abort())` (or third arg `onCleanup` prior to 3.5).
