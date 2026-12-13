# @fecode/tui-activity-indicator

Standalone React + Ink multi-state activity loader with semantic terminal sprites and a continuous truecolor cosine shimmer wave.

## Features

- **Five semantic states** (`thinking`, `searching`, `writing`, `running`, `asking`) plus a general `working` state
- **Smooth truecolor cosine shimmer** (`getShimmerCharStyle`) interpolating muted base -> state pastel halo -> white peak on a synchronized `50ms` clock (`useAnimationClock`)
- **Long-wait phrase rotation** (`Thinking…` -> `Analyzing context…` -> `Planning next step…`) after `2.5s`
- **Accessible & CI-safe** with automatic `FE_REDUCED_MOTION` / `REDUCED_MOTION` / `TERM=dumb` and `NO_COLOR` / `FORCE_COLOR=0` fallbacks

## Usage

```tsx
import { ActivityIndicator, ActivitySprite, ShimmerText } from "@fecode/tui-activity-indicator";

<ActivityIndicator
  isActive={true}
  activity="writing"
  detail="index.ts"
  elapsedMs={1800}
  tokenCount={1250}
/>
```
