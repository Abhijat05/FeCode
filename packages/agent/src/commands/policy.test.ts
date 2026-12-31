import { describe, it, expect } from "vitest";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import {
  DefaultCommandPolicy,
  hasUnquotedForbiddenChars,
  tokenizeCommand
} from "./policy.js";
import { NodeCommandExecutor } from "./nodeExecutor.js";

describe("DefaultCommandPolicy", () => {
  const policy = new DefaultCommandPolicy();

  it("allows standard frontend tools (npm, npx, pnpm, yarn, bun, node) with arguments", () => {
    const resNpm = policy.validate("npm test");
    expect(resNpm.type).toBe("allowed");
    expect(resNpm.executable).toBe("npm");
    expect(resNpm.args).toEqual(["test"]);

    const resNpx = policy.validate("npx tsc --noEmit");
    expect(resNpx.type).toBe("allowed");
    expect(resNpx.executable).toBe("npx");
    expect(resNpx.args).toEqual(["tsc", "--noEmit"]);

    const resNode = policy.validate("node -v");
    expect(resNode.type).toBe("allowed");
    expect(resNode.executable).toBe("node");

    const resBun = policy.validate("bun run dev");
    expect(resBun.type).toBe("allowed");
    expect(resBun.executable).toBe("bun");

    const resGit = policy.validate("git status");
    expect(resGit.type).toBe("allowed");
    expect(resGit.executable).toBe("git");
    expect(resGit.args).toEqual(["status"]);
  });

  it("rejects unknown executables and provides redirection hints for file utilities", () => {
    const resMalicious = policy.validate("npm-malicious test");
    expect(resMalicious.type).toBe("denied");
    expect(resMalicious.code).toBe("COMMAND_NOT_ALLOWED");

    const resBash = policy.validate("bash -c 'echo hi'");
    expect(resBash.type).toBe("denied");
    expect(resBash.code).toBe("COMMAND_NOT_ALLOWED");

    const resCat = policy.validate("cat package.json");
    expect(resCat.type).toBe("denied");
    expect(resCat.code).toBe("COMMAND_NOT_ALLOWED");
    expect(resCat.reason).toContain("use the 'read_file' tool directly");

    const resFind = policy.validate("find . -name '*.ts'");
    expect(resFind.type).toBe("denied");
    expect(resFind.code).toBe("COMMAND_NOT_ALLOWED");
    expect(resFind.reason).toContain("use the 'search_files' or 'list_directory' tool directly");
  });

  it("rejects shell chaining operators (; && ||)", () => {
    const resSemicolon = policy.validate("npm test ; rm -rf /");
    expect(resSemicolon.type).toBe("denied");
    expect(resSemicolon.code).toBe("UNSUPPORTED_SHELL_SYNTAX");

    const resAnd = policy.validate("npm test && npm run build");
    expect(resAnd.type).toBe("denied");
    expect(resAnd.code).toBe("UNSUPPORTED_SHELL_SYNTAX");

    const resOr = policy.validate("npm test || echo fail");
    expect(resOr.type).toBe("denied");
    expect(resOr.code).toBe("UNSUPPORTED_SHELL_SYNTAX");
  });

  it("rejects pipes (|), redirects (>, >>, <), and subshells ($(), ``)", () => {
    const resPipe = policy.validate("npm test | grep pass");
    expect(resPipe.type).toBe("denied");
    expect(resPipe.code).toBe("UNSUPPORTED_SHELL_SYNTAX");

    const resRedirect = policy.validate("npm test > output.txt");
    expect(resRedirect.type).toBe("denied");
    expect(resRedirect.code).toBe("UNSUPPORTED_SHELL_SYNTAX");

    const resSubshell1 = policy.validate("npm test $(whoami)");
    expect(resSubshell1.type).toBe("denied");
    expect(resSubshell1.code).toBe("UNSUPPORTED_SHELL_SYNTAX");

    const resSubshell2 = policy.validate("npm test `id`");
    expect(resSubshell2.type).toBe("denied");
    expect(resSubshell2.code).toBe("UNSUPPORTED_SHELL_SYNTAX");
  });

  it("rejects empty or whitespace-only commands", () => {
    const resEmpty = policy.validate("   ");
    expect(resEmpty.type).toBe("denied");
    expect(resEmpty.code).toBe("INVALID_COMMAND");
  });

  it("rejects newline command injection (\\n, \\r, \\r\\n)", () => {
    const resLf = policy.validate("npm test\ncalc.exe");
    expect(resLf.type).toBe("denied");
    expect(resLf.code).toBe("UNSUPPORTED_SHELL_SYNTAX");

    const resCrlf = policy.validate("npm test\r\necho pwned");
    expect(resCrlf.type).toBe("denied");
    expect(resCrlf.code).toBe("UNSUPPORTED_SHELL_SYNTAX");

    const resCr = policy.validate("npm test\rcalc.exe");
    expect(resCr.type).toBe("denied");
    expect(resCr.code).toBe("UNSUPPORTED_SHELL_SYNTAX");
  });
});

describe("hasUnquotedForbiddenChars — honorSingleQuotes option (Windows shell-injection fix)", () => {
  // cmd.exe (used via shell:true for Windows batch executables like npm/npx)
  // assigns no special meaning to single quotes, unlike the shell:false argv
  // path. A string such as `npm install 'x & del /s /q C:\Users'` must still
  // be flagged when it is about to be handed to that real shell, even though
  // it looks "safely quoted" to the default (shell:false-oriented) scan.

  it("treats single-quoted regions as safe by default, matching the shell:false argv path", () => {
    expect(hasUnquotedForbiddenChars("install 'x & del /s /q C:\\Users'")).toBe(false);
  });

  it("flags metacharacters inside single quotes when honorSingleQuotes is false", () => {
    expect(
      hasUnquotedForbiddenChars("install 'x & del /s /q C:\\Users'", {
        honorSingleQuotes: false
      })
    ).toBe(true);
  });

  it("still honors double quotes as a safe region even when honorSingleQuotes is false", () => {
    expect(
      hasUnquotedForbiddenChars('install "package-name"', { honorSingleQuotes: false })
    ).toBe(false);
  });

  it("still flags $() subshells inside double quotes regardless of the option", () => {
    expect(
      hasUnquotedForbiddenChars('install "$(whoami)"', { honorSingleQuotes: false })
    ).toBe(true);
  });

  it("flags bare, unquoted forbidden characters regardless of the option", () => {
    expect(hasUnquotedForbiddenChars("install pkg & calc.exe")).toBe(true);
    expect(
      hasUnquotedForbiddenChars("install pkg & calc.exe", { honorSingleQuotes: false })
    ).toBe(true);
  });

  it("DefaultCommandPolicy denies single-quoted metacharacters for Windows batch commands", () => {
    const winPolicy = new DefaultCommandPolicy({ platform: "win32" });
    const linuxPolicy = new DefaultCommandPolicy({ platform: "linux" });

    // On Windows, npm is a batch command executed in cmd.exe which ignores single quotes
    const winRes = winPolicy.validate("npm test 'x & echo bad'");
    expect(winRes.type).toBe("denied");
    expect(winRes.code).toBe("UNSUPPORTED_SHELL_SYNTAX");

    // On Linux, single quotes are honored
    const linuxRes = linuxPolicy.validate("npm test 'x & echo bad'");
    expect(linuxRes.type).toBe("allowed");

    // On Windows, node does not invoke cmd.exe (shell: false), so single quotes are honored
    const nodeWinRes = winPolicy.validate("node -e 'console.log(\"hello & world\")'");
    expect(nodeWinRes.type).toBe("allowed");
  });

  it("flags backslash-prefixed metacharacters when honorSingleQuotes is false (Windows cmd bypass prevention)", () => {
    // In cmd.exe, \\ is not an escape, so \\& is executed as \\ followed by command separator &
    expect(
      hasUnquotedForbiddenChars("npm test \\& del /s /q C:\\Users", {
        honorSingleQuotes: false
      })
    ).toBe(true);

    const winPolicy = new DefaultCommandPolicy({ platform: "win32" });
    const winRes = winPolicy.validate("npm test \\& del /s /q C:\\Users");
    expect(winRes.type).toBe("denied");
    expect(winRes.code).toBe("UNSUPPORTED_SHELL_SYNTAX");
  });

  it("flags Windows cmd.exe caret-quote (^\" ) desynchronization attempts", () => {
    expect(
      hasUnquotedForbiddenChars('npm test ^"&calc.exe', {
        honorSingleQuotes: false
      })
    ).toBe(true);

    const winPolicy = new DefaultCommandPolicy({ platform: "win32" });
    const winRes = winPolicy.validate('npm test ^" & calc.exe ^"');
    expect(winRes.type).toBe("denied");
    expect(winRes.code).toBe("UNSUPPORTED_SHELL_SYNTAX");
  });

  it("blocks living-off-the-land config overrides, diff --no-index, npx -c, and --no-verify", () => {
    const policy = new DefaultCommandPolicy();

    expect(policy.validate("git -c core.fsmonitor=calc.exe status").type).toBe("denied");
    expect(policy.validate("git --config-env=core.sshCommand=EVIL log").type).toBe("denied");
    expect(policy.validate("git diff --no-index a.txt b.txt").type).toBe("denied");
    expect(policy.validate('git commit --no-verify -m "skip"').type).toBe("denied");
    expect(policy.validate('npx -c "echo bad"').type).toBe("denied");
    expect(policy.validate('npx --call="echo bad"').type).toBe("denied");

    // Normal safe git and npx commands stay allowed
    expect(policy.validate("git -C apps/cli log -n 5").type).toBe("allowed");
    expect(policy.validate("git diff HEAD~1").type).toBe("allowed");
    expect(policy.validate("npx tsc --noEmit").type).toBe("allowed");
  });

  it("preserves Windows backslash paths in unquoted, double-quoted, and single-quoted arguments", () => {
    const winPolicy = new DefaultCommandPolicy({ platform: "win32" });

    const unquoted = winPolicy.validate(
      "node C:\\Users\\ASUS\\.agents\\skills\\design-taste-frontend\\scripts\\consistency.mjs index.html"
    );
    expect(unquoted.type).toBe("allowed");
    expect(unquoted.args).toEqual([
      "C:\\Users\\ASUS\\.agents\\skills\\design-taste-frontend\\scripts\\consistency.mjs",
      "index.html"
    ]);

    const quotedWithSpaces = winPolicy.validate(
      'node "C:\\Users\\ASUS\\My Project\\scripts\\start.mjs" --port 3000'
    );
    expect(quotedWithSpaces.type).toBe("allowed");
    expect(quotedWithSpaces.args).toEqual([
      "C:\\Users\\ASUS\\My Project\\scripts\\start.mjs",
      "--port",
      "3000"
    ]);

    const uncPath = winPolicy.validate("node \\\\server\\share\\scripts\\start.mjs");
    expect(uncPath.type).toBe("allowed");
    expect(uncPath.args).toEqual(["\\\\server\\share\\scripts\\start.mjs"]);

    expect(
      tokenizeCommand("node 'C:\\Users\\ASUS\\scripts\\start.mjs'", {
        platform: "win32"
      })
    ).toEqual(["node", "C:\\Users\\ASUS\\scripts\\start.mjs"]);

    // Preserves explicit \" and \\ escapes inside double-quoted inline code strings
    expect(
      tokenizeCommand('node -e "console.log(\\"C:\\\\\\\\dir\\\\\\\\file\\")"', {
        platform: "win32"
      })
    ).toEqual(["node", "-e", 'console.log("C:\\\\dir\\\\file")']);
  });

  it("executes node scripts addressed via backslash paths on Windows", async () => {
    if (process.platform !== "win32") {
      return;
    }

    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "fecode-win-path-"));
    try {
      const subDir = path.join(tempDir, "nested dir");
      await fs.mkdir(subDir, { recursive: true });
      const scriptA = path.join(tempDir, "direct.mjs");
      const scriptB = path.join(subDir, "spaced.mjs");
      await fs.writeFile(scriptA, 'console.log("direct-ok");\n', "utf-8");
      await fs.writeFile(scriptB, 'console.log("spaced-ok");\n', "utf-8");

      const executor = new NodeCommandExecutor();
      const resA = await executor.execute(`node ${scriptA}`, {
        cwd: tempDir,
        signal: new AbortController().signal
      });
      expect(resA.exitCode).toBe(0);
      expect(resA.stdout).toContain("direct-ok");

      const resB = await executor.execute(`node "${scriptB}"`, {
        cwd: tempDir,
        signal: new AbortController().signal
      });
      expect(resB.exitCode).toBe(0);
      expect(resB.stdout).toContain("spaced-ok");
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });
});
