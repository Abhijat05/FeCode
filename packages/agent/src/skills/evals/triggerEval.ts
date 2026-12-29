import type { ProjectContext } from "../../project/types.js";
import type { SkillRegistry } from "../types.js";
import { recommendSkillsFromRequest } from "../requestRecommender.js";

export interface TriggerEvalCase {
  id: string;
  request: string;
  projectContext?: ProjectContext;
  activeFiles?: string[];
  maxResults?: number;
  expectedIncluded?: string[];
  expectedExcluded?: string[];
  exactEmpty?: boolean;
}

export interface TriggerEvalCaseResult {
  id: string;
  passed: boolean;
  recommended: string[];
  failures: string[];
}

export interface TriggerPrecisionEvalReport {
  total: number;
  passed: number;
  precision: number;
  results: TriggerEvalCaseResult[];
}

function ctx(overrides: Partial<ProjectContext> = {}): ProjectContext {
  return {
    projectRoot: "/eval-repo",
    projectType: "frontend",
    languages: ["typescript"],
    framework: null,
    frameworks: [],
    frameworkVersion: null,
    buildTool: "vite",
    styling: [],
    testing: ["vitest"],
    packageManager: "npm",
    structure: {
      sourceDirectories: ["src"],
      componentDirectories: ["src/components"],
      routeDirectories: [],
      testDirectories: ["tests"],
      assetDirectories: []
    },
    scripts: {},
    configuration: { framework: [], styling: [], build: [], testing: [] },
    ...overrides
  };
}

export const TRIGGER_EVAL_SUITE: TriggerEvalCase[] = [
  {
    id: "Q01-frontend-design-dashboard",
    request: "Build a polished billing settings dashboard UI",
    projectContext: ctx({ framework: "react", frameworks: ["react"] }),
    expectedIncluded: ["frontend-design", "react"],
    expectedExcluded: ["vue", "svelte", "skill-creator"]
  },
  {
    id: "Q02-ui-review-audit",
    request: "Review and critique this onboarding screen without editing code",
    projectContext: ctx({ framework: "react", frameworks: ["react"] }),
    expectedIncluded: ["ui-review"],
    expectedExcluded: ["frontend-testing"]
  },
  {
    id: "Q03-responsive-design-mobile",
    request: "Make this multi-column table and sidebar responsive across mobile viewports",
    projectContext: ctx({ framework: "react", frameworks: ["react"] }),
    expectedIncluded: ["responsive-design"],
    expectedExcluded: ["frontend-performance"]
  },
  {
    id: "Q04-frontend-debugging-crash",
    request: "Debug why the modal state is stale and crashes on submit",
    projectContext: ctx({ framework: "react", frameworks: ["react"] }),
    expectedIncluded: ["frontend-debugging"]
  },
  {
    id: "Q05-nextjs-app-router-cache",
    request: "Fix caching and async params in our Next.js Server Component",
    projectContext: ctx({ framework: "next", frameworks: ["react", "nextjs"], buildTool: "next" }),
    activeFiles: ["src/app/projects/[id]/page.tsx"],
    expectedIncluded: ["nextjs"],
    expectedExcluded: ["vue", "svelte"]
  },
  {
    id: "Q06-nextjs-path-glob-only",
    request: "Update metadata export for this route",
    activeFiles: ["app/dashboard/page.tsx"],
    expectedIncluded: ["nextjs"]
  },
  {
    id: "Q07-react-hooks",
    request: "Refactor this custom React hook and avoid unnecessary effect syncing",
    projectContext: ctx({ framework: "react", frameworks: ["react"] }),
    activeFiles: ["src/components/ProfileForm.tsx"],
    expectedIncluded: ["react"],
    expectedExcluded: ["vue", "svelte"]
  },
  {
    id: "Q08-vue-sfc",
    request: "Update reactive props destructuring in UserCard.vue",
    projectContext: ctx({ framework: "vue", frameworks: ["vue"] }),
    activeFiles: ["src/components/UserCard.vue"],
    expectedIncluded: ["vue"],
    expectedExcluded: ["react", "svelte"]
  },
  {
    id: "Q09-svelte-runes",
    request: "Fix $bindable prop and shared .svelte.ts state export",
    projectContext: ctx({ framework: "svelte", frameworks: ["svelte"] }),
    activeFiles: ["src/lib/counter.svelte.ts"],
    expectedIncluded: ["svelte"],
    expectedExcluded: ["react", "vue"]
  },
  {
    id: "Q10-tailwind-v4-theme",
    request: "Configure Tailwind dark variant and button utility spacing",
    projectContext: ctx({ styling: ["tailwind"] }),
    activeFiles: ["src/app/globals.css"],
    expectedIncluded: ["tailwind"]
  },
  {
    id: "Q11-css-cascade-oklch",
    request: "Fix stylesheet cascade specificity conflict and oklch hover mix",
    projectContext: ctx({ styling: [] }),
    expectedIncluded: ["css"],
    expectedExcluded: ["tailwind"]
  },
  {
    id: "Q12-css-path-glob",
    request: "Refactor panel layout rules",
    activeFiles: ["src/components/Panel.module.css"],
    expectedIncluded: ["css"]
  },
  {
    id: "Q13-accessibility-modal",
    request: "Make this dropdown menu keyboard accessible with ARIA focus management",
    expectedIncluded: ["accessibility"]
  },
  {
    id: "Q14-frontend-performance-cwv",
    request: "Why is this page slow with poor LCP and request waterfalls?",
    expectedIncluded: ["frontend-performance"]
  },
  {
    id: "Q15-frontend-testing-vitest",
    request: "Add Vitest component tests with MSW mocks for login form validation",
    activeFiles: ["src/components/LoginForm.test.tsx"],
    expectedIncluded: ["frontend-testing"]
  },
  {
    id: "Q16-browser-verification-live",
    request: "Boot localhost and capture Playwright browser screenshots to check console errors",
    expectedIncluded: ["browser-verification"]
  },
  {
    id: "Q17-typescript-frontend-contracts",
    request: "Fix TypeScript component prop contracts and synthetic DOM event typing",
    activeFiles: ["src/components/Select.tsx"],
    maxResults: 5,
    expectedIncluded: ["typescript-frontend"]
  },
  {
    id: "Q18-design-system-components",
    request: "Refactor this component library primitive tokens and compound variants",
    expectedIncluded: ["design-system-components"]
  },
  {
    id: "Q19-frontend-security-xss",
    request: "Sanitize dangerouslySetInnerHTML markdown preview and harden CSP headers",
    expectedIncluded: ["frontend-security"]
  },
  {
    id: "Q20-skill-creator-never-auto-triggered",
    request: "Create a new skill markdown workflow with skill-creator",
    maxResults: 10,
    expectedExcluded: ["skill-creator"]
  },
  {
    id: "Q21-backend-postgres-negative",
    request: "Create a PostgreSQL partial index and optimize SQL migration",
    projectContext: ctx({ framework: "next", frameworks: ["react", "nextjs"], styling: ["tailwind"] }),
    exactEmpty: true
  },
  {
    id: "Q22-backend-auth-middleware-negative",
    request: "Fix the API authentication middleware token rotation",
    projectContext: ctx({ framework: "next", frameworks: ["react", "nextjs"] }),
    expectedExcluded: [
      "frontend-design",
      "responsive-design",
      "ui-review",
      "frontend-security",
      "browser-verification"
    ]
  },
  {
    id: "Q23-backend-worker-negative",
    request: "Debug Redis queue worker retry backoff",
    projectContext: ctx({ framework: "react", frameworks: ["react"] }),
    exactEmpty: true
  },
  {
    id: "Q24-negative-no-react-on-reactive-word",
    request: "Make the backend stream store reactive",
    maxResults: 10,
    expectedExcluded: ["react"]
  },
  {
    id: "Q25-nextjs-server-action",
    request: "Authenticate this Next.js Server Action before updating the profile",
    projectContext: ctx({ framework: "next", frameworks: ["react", "nextjs"], buildTool: "next" }),
    activeFiles: ["src/app/actions/profile.ts"],
    expectedIncluded: ["nextjs"],
    expectedExcluded: ["vue", "svelte"]
  }
];

export function runTriggerPrecisionEval(registry: SkillRegistry): TriggerPrecisionEvalReport {
  const results: TriggerEvalCaseResult[] = [];

  for (const testCase of TRIGGER_EVAL_SUITE) {
    const recs = recommendSkillsFromRequest({
      request: testCase.request,
      registry,
      projectContext: testCase.projectContext,
      activeFiles: testCase.activeFiles,
      maxResults: testCase.maxResults ?? 3
    });
    const recommended = recs.map((r) => r.skill.name);
    const failures: string[] = [];

    if (testCase.exactEmpty && recommended.length > 0) {
      failures.push(`Expected 0 recommendations, got [${recommended.join(", ")}]`);
    }

    for (const expected of testCase.expectedIncluded ?? []) {
      if (!recommended.includes(expected)) {
        failures.push(`Expected '${expected}' in [${recommended.join(", ")}]`);
      }
    }

    for (const forbidden of testCase.expectedExcluded ?? []) {
      if (recommended.includes(forbidden)) {
        failures.push(`Did not expect '${forbidden}' in [${recommended.join(", ")}]`);
      }
    }

    results.push({
      id: testCase.id,
      passed: failures.length === 0,
      recommended,
      failures
    });
  }

  const passed = results.filter((r) => r.passed).length;
  const total = results.length;
  return {
    total,
    passed,
    precision: total === 0 ? 1 : passed / total,
    results
  };
}
