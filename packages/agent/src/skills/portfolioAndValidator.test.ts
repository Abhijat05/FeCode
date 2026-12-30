import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs/promises";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import { spawnSync } from "child_process";
import type { ModelEvent, ModelProvider } from "@fecode/models";
import { AgentRuntime } from "../runtime.js";
import { createDefaultToolRegistry } from "../tools/defaultRegistry.js";
import { SkillLoader } from "./loader.js";
import { DefaultSkillRegistry } from "./registry.js";
import { recommendSkillsFromRequest, matchesSkillPathGlob } from "./requestRecommender.js";
import { validateSkillCollection, validateSkillFile } from "./validator.js";

const EXPECTED_18_SKILLS = [
  "accessibility",
  "browser-verification",
  "css",
  "design-system-components",
  "frontend-debugging",
  "frontend-design",
  "frontend-performance",
  "frontend-security",
  "frontend-testing",
  "nextjs",
  "react",
  "responsive-design",
  "skill-creator",
  "svelte",
  "tailwind",
  "typescript-frontend",
  "ui-review",
  "vue"
] as const;

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close(() => reject(new Error("Unable to allocate port")));
        return;
      }
      const { port } = addr;
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

describe("18-Skill Portfolio Validation, with-server.mjs & Runtime Manual Skill Lifecycle", () => {
  let tmpRoot: string;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "fecode-phase3-skills-"));
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it("discovers and validates all 18 built-in skills with valid references, scripts, and catalog budget", async () => {
    const loader = new SkillLoader();
    const builtinDir = loader.getBuiltinSkillsDir();
    const skills = await loader.discoverSkills(builtinDir);
    const names = skills.map((s) => s.name);

    for (const expected of EXPECTED_18_SKILLS) {
      expect(names).toContain(expected);
    }

    const report = validateSkillCollection(skills);
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    for (const res of report.results) {
      expect(res.errors).toEqual([]);
      expect(res.warnings).toEqual([]);
      expect(res.ok).toBe(true);
    }
    expect(report.ok).toBe(true);
    expect(report.catalogChars).toBeLessThanOrEqual(16000);
  });

  it("validateSkillFile detects missing fields, dir mismatch warnings, and broken relative resource links", async () => {
    const skillDir = path.join(tmpRoot, "wrong-dir");
    await fs.mkdir(skillDir, { recursive: true });
    const filePath = path.join(skillDir, "SKILL.md");
    await fs.writeFile(
      filePath,
      `---
name: sample-skill
description: Valid trigger description when building dialogs. Do not use for backend APIs.
---

# Sample
Read references/does-not-exist.md before editing.
`,
      "utf8"
    );

    const result = await validateSkillFile(filePath);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes("references/does-not-exist.md"))).toBe(true);
    expect(result.warnings.some((w) => w.includes("wrong-dir"))).toBe(true);
  });

  it("with-server.mjs prints usage on --help, rejects already-occupied ports, fails fast on crash, and cleans up after check", async () => {
    const loader = new SkillLoader();
    const bvSkill = await loader.loadBuiltinSkill("browser-verification");
    const scriptPath = path.join(bvSkill.baseDir!, "scripts", "with-server.mjs");

    // 1. --help exits 0
    const helpRes = spawnSync(process.execPath, [scriptPath, "--help"], {
      encoding: "utf8"
    });
    expect(helpRes.status).toBe(0);
    expect(helpRes.stdout).toContain("--server");

    // 2. Occupied port rejected immediately before launching server
    const occupiedServer = net.createServer();
    await new Promise<void>((resolve) => occupiedServer.listen(0, "127.0.0.1", () => resolve()));
    const occupiedPort = (occupiedServer.address() as net.AddressInfo).port;
    try {
      const preflightRes = spawnSync(
        process.execPath,
        [
          scriptPath,
          "--port",
          String(occupiedPort),
          "--server",
          process.execPath,
          "-e",
          "setTimeout(() => {}, 5000)",
          "--",
          process.execPath,
          "-e",
          "process.exit(0)"
        ],
        { encoding: "utf8" }
      );
      expect(preflightRes.status).toBe(1);
      expect(preflightRes.stderr).toContain("already accepting connections");
    } finally {
      await new Promise<void>((resolve) => occupiedServer.close(() => resolve()));
    }

    // 3. Fail-fast crash detection with stderr tail
    const crashPort = await getFreePort();
    const startedAt = Date.now();
    const crashRes = spawnSync(
      process.execPath,
      [
        scriptPath,
        "--port",
        String(crashPort),
        "--timeout",
        "15000",
        "--server",
        process.execPath,
        "-e",
        "console.error('BOOT_CRASH_MARKER'); process.exit(2)",
        "--",
        process.execPath,
        "-e",
        "process.exit(0)"
      ],
      { encoding: "utf8" }
    );
    const elapsedMs = Date.now() - startedAt;
    expect(crashRes.status).toBe(1);
    expect(elapsedMs).toBeLessThan(8000);
    expect(crashRes.stderr).toContain("BOOT_CRASH_MARKER");

    // 4. Happy path + server cleanup
    const livePort = await getFreePort();
    const serverCode = `
      const http = require("node:http");
      const s = http.createServer((_req, res) => { res.end("OK_LIVE"); });
      s.listen(${livePort}, "127.0.0.1");
    `;
    const checkCode = `
      fetch("http://127.0.0.1:${livePort}").then(async (r) => {
        const txt = await r.text();
        if (txt !== "OK_LIVE") process.exit(2);
        process.stdout.write(txt);
      }).catch(() => process.exit(3));
    `;
    const okRes = spawnSync(
      process.execPath,
      [
        scriptPath,
        "--port",
        String(livePort),
        "--timeout",
        "10000",
        "--server",
        process.execPath,
        "-e",
        serverCode,
        "--",
        process.execPath,
        "-e",
        checkCode
      ],
      { encoding: "utf8" }
    );
    expect(okRes.status).toBe(0);
    expect(okRes.stdout).toContain("OK_LIVE");

    // Confirm server process tree was killed (port no longer accepting connections)
    const stillOpen = await new Promise<boolean>((resolve) => {
      const sock = net.createConnection({ host: "127.0.0.1", port: livePort });
      sock.once("connect", () => {
        sock.destroy();
        resolve(true);
      });
      sock.once("error", () => {
        sock.destroy();
        resolve(false);
      });
    });
    expect(stillOpen).toBe(false);

    // 5. Resolves and executes npm shell-free without ComSpec/cmd.exe
    const npmPort = await getFreePort();
    const envWithoutComSpec = { ...process.env };
    delete envWithoutComSpec.ComSpec;
    delete envWithoutComSpec.COMSPEC;
    const npmRes = spawnSync(
      process.execPath,
      [
        scriptPath,
        "--port",
        String(npmPort),
        "--timeout",
        "10000",
        "--server",
        process.execPath,
        "-e",
        `require("node:http").createServer((_, r) => r.end("ok")).listen(${npmPort}, "127.0.0.1")`,
        "--",
        "npm",
        "--version"
      ],
      { encoding: "utf8", env: envWithoutComSpec }
    );
    expect(npmRes.status).toBe(0);
    expect(npmRes.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("supports AgentRuntime manual activation and deactivation while keeping message history valid", async () => {
    const loader = new SkillLoader();
    const skills = await loader.discoverSkills(loader.getBuiltinSkillsDir());
    const skillRegistry = new DefaultSkillRegistry();
    for (const s of skills) skillRegistry.register(s);

    const provider: ModelProvider = {
      id: "manual-mock",
      capabilities: { streaming: true, toolCalling: true, vision: false, maxContextTokens: 8192 },
      async *generate(): AsyncIterable<ModelEvent> {
        yield { type: "text_delta", content: "Done." };
        yield { type: "completed", usage: { inputTokens: 5, outputTokens: 2, totalTokens: 7 } };
      }
    };

    const runtime = new AgentRuntime(provider, {
      registry: createDefaultToolRegistry(),
      skillRegistry,
      skillDisclosureMode: "progressive"
    });

    // Activate disableModelInvocation skill manually
    const first = runtime.activateSkillManually("skill-creator");
    expect(first.ok).toBe(true);
    expect(first.alreadyActive).toBe(false);
    expect(runtime.getActiveSkills()).toEqual(["skill-creator"]);

    const dup = runtime.activateSkillManually("skill-creator");
    expect(dup.ok).toBe(true);
    expect(dup.alreadyActive).toBe(true);

    // Ensure valid role: "user" (never an orphan role: "tool")
    const messagesAfterActivate = runtime.getState().messages;
    expect(messagesAfterActivate[0]?.role).toBe("user");
    expect(messagesAfterActivate[0]?.content).toContain('<skill_content name="skill-creator"');

    // Deactivate removes active status and neutralizes pinned block
    expect(runtime.deactivateSkill("skill-creator")).toBe(true);
    expect(runtime.getActiveSkills()).toEqual([]);
    expect(runtime.getState().messages[0]?.content).not.toContain('<skill_content name="skill-creator"');
    expect(runtime.deactivateSkill("skill-creator")).toBe(false);
  });

  it("routes requests accurately across newly added skills and CSS token keywords", async () => {
    const loader = new SkillLoader();
    const skills = await loader.discoverSkills(loader.getBuiltinSkillsDir());
    const registry = new DefaultSkillRegistry();
    for (const s of skills) registry.register(s);

    const browserRecs = recommendSkillsFromRequest({
      request: "Run playwright browser screenshot verification on localhost",
      registry
    });
    expect(browserRecs.map((r) => r.skill.name)).toContain("browser-verification");

    const securityRecs = recommendSkillsFromRequest({
      request: "Prevent XSS via dangerouslySetInnerHTML and tighten CSP headers",
      registry
    });
    expect(securityRecs.map((r) => r.skill.name)).toContain("frontend-security");

    const cssRecs = recommendSkillsFromRequest({
      request: "Fix stylesheet cascade specificity and oklch hover color",
      registry
    });
    expect(cssRecs.map((r) => r.skill.name)).toContain("css");

    // Pathological ReDoS inputs complete in linear time (<50ms)
    const startMs = Date.now();
    const evilInput = `src/${"-".repeat(50000)} file ${"a/".repeat(200)}b`;
    recommendSkillsFromRequest({ request: evilInput, registry });
    expect(matchesSkillPathGlob("src/a/b/c/d/e/f.ts", `${"**/".repeat(30)}*.ts`)).toBe(true);
    expect(matchesSkillPathGlob("src/a/b/c/d/e/f.txt", `${"**/".repeat(30)}*.ts`)).toBe(false);
    expect(Date.now() - startMs).toBeLessThan(200);
  });
});
