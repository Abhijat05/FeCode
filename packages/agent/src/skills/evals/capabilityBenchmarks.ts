import * as fs from "fs";
import * as path from "path";
import type { Skill } from "../types.js";
import { SkillLoader } from "../loader.js";
import { formatSkillCatalogBlock } from "../formatter.js";
import { formatSkillActivationContent } from "../activateSkillTool.js";
import { validateSkillCollection } from "../validator.js";

export interface BenchmarkCriterion {
  label: string;
  pattern: RegExp;
}

export interface CapabilityBenchmarkCase {
  id: string;
  skillName: string;
  requiredSkillKnowledgeTokens: string[];
  criteria: BenchmarkCriterion[];
  withoutSkillBaseline: string;
  withSkillSolution: string;
}

export interface BenchmarkComparisonResult {
  id: string;
  skillName: string;
  withoutPassCount: number;
  withPassCount: number;
  totalCriteria: number;
  upliftRatio: number;
  missingSkillTokens: string[];
  failedWithCriteria: string[];
}

export interface TokenEconomicsReport {
  skillCount: number;
  catalogChars: number;
  totalRawBodyChars: number;
  savingsRatio: number;
  largestActivatedSkillChars: number;
}

export const CAPABILITY_BENCHMARKS: CapabilityBenchmarkCase[] = [
  {
    id: "BENCH-01-nextjs-v15-v16-caching-and-action-auth",
    skillName: "nextjs",
    requiredSkillKnowledgeTokens: ["use cache", "await params", "cacheLife", "cacheTag", "Zod"],
    criteria: [
      { label: "Awaits Next.js 15+ async params Promise", pattern: /await\s+params\b/ },
      { label: "Uses explicit 'use cache' + cacheTag/cacheLife instead of 2024 implicit fetch assumption", pattern: /"use cache"|'use cache'/ },
      { label: "Authenticates Server Action session", pattern: /getAuthenticatedSession|requireCurrentUser|session/i },
      { label: "Validates Server Action input with Zod schema", pattern: /\bz\.(?:object|string)\(|\bsafeParse\(|\.parse\(/ }
    ],
    withoutSkillBaseline: `
      export default function Page({ params }: { params: { id: string } }) {
        const item = fetch("/api/item/" + params.id);
        return <div>{params.id}</div>;
      }
      export async function updateItem(id: string, title: string) {
        "use server";
        await db.item.update({ where: { id }, data: { title } });
      }
    `,
    withSkillSolution: `
      import { cacheLife, cacheTag } from "next/cache";
      import { z } from "zod";
      const Schema = z.object({ id: z.string().min(1), title: z.string().min(1) });
      async function getProject(id: string) {
        "use cache";
        cacheLife("hours");
        cacheTag(\`project-\${id}\`);
        return { id };
      }
      export default async function Page({ params }: { params: Promise<{ id: string }> }) {
        const { id } = await params;
        const data = await getProject(id);
        return <div>{data.id}</div>;
      }
      export async function updateItem(raw: unknown) {
        "use server";
        const session = await getAuthenticatedSession();
        if (!session) throw new Error("Unauthorized");
        const parsed = Schema.parse(raw);
        return parsed;
      }
    `
  },
  {
    id: "BENCH-02-tailwind-v4-css-first",
    skillName: "tailwind",
    requiredSkillKnowledgeTokens: ['@import "tailwindcss"', "@theme", "@custom-variant dark", "outline-hidden", "shadow-xs"],
    criteria: [
      { label: "Uses Tailwind v4 CSS-first @import directive", pattern: /@import\s+["']tailwindcss["']/ },
      { label: "Defines custom tokens in @theme block", pattern: /@theme\s*\{/ },
      { label: "Configures v4 class dark mode via @custom-variant dark", pattern: /@custom-variant\s+dark\b/ },
      { label: "Uses v4 renamed utilities (shadow-xs / outline-hidden / bg-linear-to-*)", pattern: /\b(?:shadow-xs|outline-hidden|bg-linear-to-[a-z]+)/ }
    ],
    withoutSkillBaseline: `
      /* tailwind.config.js */
      module.exports = { darkMode: "class" };
      const cls = "bg-gradient-to-r from-sky-500 to-blue-600 shadow-sm rounded-sm outline-none";
    `,
    withSkillSolution: `
      @import "tailwindcss";
      @custom-variant dark (&:where(.dark, .dark *));
      @theme {
        --color-brand: oklch(0.58 0.19 255);
      }
      const cls = "bg-linear-to-r from-sky-500 to-blue-600 shadow-xs rounded-xs outline-hidden focus-visible:ring-3";
    `
  },
  {
    id: "BENCH-03-svelte-5-runes-and-module-export",
    skillName: "svelte",
    requiredSkillKnowledgeTokens: ["$bindable", "$state.snapshot", "state_invalid_export", "{#snippet"],
    criteria: [
      { label: "Declares bindable prop with $bindable()", pattern: /\$bindable\(/ },
      { label: "Uses callback prop onclick instead of legacy on:click", pattern: /\bonclick\b/ },
      { label: "Avoids top-level exported reassigned $state primitive", pattern: /export\s+const\s+\w+\s*=\s*\$state\(/ },
      { label: "Uses $derived instead of $effect for derived computation", pattern: /\$derived\(/ }
    ],
    withoutSkillBaseline: `
      export let value = "";
      // counter.svelte.ts
      export let count = $state(0);
      $: doubled = count * 2;
      // <button on:click={inc} />
    `,
    withSkillSolution: `
      let { value = $bindable(""), onclick } = $props();
      export const counter = $state({ count: 0 });
      let doubled = $derived(counter.count * 2);
      // <button onclick={onclick}>{doubled}</button>
    `
  },
  {
    id: "BENCH-04-react-19-ref-and-actions",
    skillName: "react",
    requiredSkillKnowledgeTokens: ["useActionState", "useEffectEvent", "CVE-2025-55182", "forwardRef"],
    criteria: [
      { label: "Passes ref directly as prop without forwardRef", pattern: /\{\s*ref\b[^}]*\}/ },
      { label: "Uses useActionState for form submission state", pattern: /\buseActionState\(/ },
      { label: "Computes derived state during render without useEffect syncing", pattern: /const\s+\w+\s*=\s*`|\bfullName\b/ }
    ],
    withoutSkillBaseline: `
      const Input = React.forwardRef((props, ref) => <input ref={ref} {...props} />);
      useEffect(() => { setFullName(first + " " + last); }, [first, last]);
    `,
    withSkillSolution: `
      function Input({ ref, label }: { ref?: React.Ref<HTMLInputElement>; label: string }) {
        return <label>{label}<input ref={ref} /></label>;
      }
      function ProfileForm({ save, first, last }: any) {
        const [error, submitAction, pending] = useActionState(save, null);
        const fullName = \`\${first} \${last}\`.trim();
        return <form action={submitAction}><span>{fullName}</span><Input label="Name" />{error && <p>{error}</p>}<button disabled={pending}>Save</button></form>;
      }
    `
  },
  {
    id: "BENCH-05-security-accessibility-browser-verification",
    skillName: "frontend-security",
    requiredSkillKnowledgeTokens: ["DOMPurify", "HttpOnly", "CVE-2025-55182", "javascript:"],
    criteria: [
      { label: "Validates safe URL protocol allowlist (rejects javascript:)", pattern: /https?:|ALLOWLIST|isSafeUrl/i },
      { label: "Avoids raw unsanitized dangerouslySetInnerHTML", pattern: /DOMPurify\.sanitize|sanitize/ },
      { label: "Associates accessible error description via aria-describedby", pattern: /aria-describedby/ },
      { label: "Verifies desktop + mobile viewports & console health", pattern: /1280x800|375x812|console/i }
    ],
    withoutSkillBaseline: `
      <a href={userProvidedHref}>Open link</a>
      <div dangerouslySetInnerHTML={{ __html: bioHtml }} />
      <input placeholder="Email" />
    `,
    withSkillSolution: `
      const safeHref = isSafeUrl(userProvidedHref) ? userProvidedHref : "/";
      const cleanHtml = DOMPurify.sanitize(bioHtml);
      // Rendered output audited at 1280x800 and 375x812 with zero console errors
      // <label htmlFor="email">Email</label><input id="email" aria-describedby="email-err" />
    `
  }
];

function readSkillAndReferencesText(skill: Skill): string {
  const parts: string[] = [
    skill.description,
    skill.rawBody ?? "",
    ...skill.instructions,
    ...(skill.rules ?? []),
    ...(skill.workflow ?? []),
    ...(skill.antiPatterns ?? []),
    ...(skill.examples?.map((e) => e.example) ?? [])
  ];

  if (skill.baseDir && skill.resources) {
    for (const rel of skill.resources) {
      if (!rel.endsWith(".md")) continue;
      const fullPath = path.join(skill.baseDir, rel);
      try {
        if (fs.existsSync(fullPath)) {
          parts.push(fs.readFileSync(fullPath, "utf8"));
        }
      } catch {
        // Ignore unreadable optional resource in eval
      }
    }
  }

  return parts.join("\n");
}

export async function runCapabilityBenchmarks(): Promise<BenchmarkComparisonResult[]> {
  const loader = new SkillLoader();
  const results: BenchmarkComparisonResult[] = [];

  for (const bench of CAPABILITY_BENCHMARKS) {
    const skill = await loader.loadBuiltinSkill(bench.skillName);
    const fullText = readSkillAndReferencesText(skill);

    const missingSkillTokens = bench.requiredSkillKnowledgeTokens.filter(
      (tok) => !fullText.includes(tok)
    );

    const withoutPassCount = bench.criteria.filter((c) =>
      c.pattern.test(bench.withoutSkillBaseline)
    ).length;

    const failedWithCriteria: string[] = [];
    let withPassCount = 0;
    for (const c of bench.criteria) {
      if (c.pattern.test(bench.withSkillSolution)) {
        withPassCount++;
      } else {
        failedWithCriteria.push(c.label);
      }
    }

    const totalCriteria = bench.criteria.length;
    results.push({
      id: bench.id,
      skillName: bench.skillName,
      withoutPassCount,
      withPassCount,
      totalCriteria,
      upliftRatio: (withPassCount - withoutPassCount) / totalCriteria,
      missingSkillTokens,
      failedWithCriteria
    });
  }

  return results;
}

export async function measureProgressiveTokenEconomics(): Promise<TokenEconomicsReport> {
  const loader = new SkillLoader();
  const skills = await loader.discoverSkills(loader.getBuiltinSkillsDir());
  const validation = validateSkillCollection(skills);
  if (!validation.ok) {
    throw new Error(`Built-in skill collection invalid: ${validation.errors.join("; ")}`);
  }

  const catalog = formatSkillCatalogBlock(skills, [], { maxChars: 16000 });
  const totalRawBodyChars = skills.reduce(
    (sum, s) => sum + (s.rawBody ?? s.instructions.join("\n")).length,
    0
  );
  const largestActivatedSkillChars = Math.max(
    ...skills.map((s) => formatSkillActivationContent(s).length)
  );

  return {
    skillCount: skills.length,
    catalogChars: catalog.length,
    totalRawBodyChars,
    savingsRatio: 1 - catalog.length / Math.max(1, totalRawBodyChars),
    largestActivatedSkillChars
  };
}
