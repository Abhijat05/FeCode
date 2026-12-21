import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs/promises";
import type { Stats } from "fs";
import * as path from "path";
import * as os from "os";
import { EditFileTool } from "./editFile.js";
import type { ToolContext } from "@fecode/models";

describe("EditFileTool", () => {
  let tmpDir: string;
  let tool: EditFileTool;
  let context: ToolContext;
  const controller = new AbortController();

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "fecode-edit-file-test-"));
    tool = new EditFileTool();
    context = { cwd: tmpDir, signal: controller.signal };
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("declares permissionCategory = 'write'", () => {
    expect(tool.name).toBe("edit_file");
    expect(tool.permissionCategory).toBe("write");
  });

  it("replaces one exact occurrence of oldText with newText and generates diff", async () => {
    const fileRel = "src/Button.tsx";
    await fs.mkdir(path.join(tmpDir, "src"), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, fileRel),
      'import React from "react";\n\nexport const Button = () => <button className="old">Click</button>;\n'
    );

    const result = await tool.execute(
      {
        path: fileRel,
        oldText: 'className="old"',
        newText: 'className="rounded-lg px-4 py-2"'
      },
      context
    );

    expect(result.success).toBe(true);
    expect(result.output?.changed).toBe(true);
    expect(result.output?.replacements).toBe(1);
    expect(result.output?.diff).toContain('-export const Button = () => <button className="old">Click</button>;');
    expect(result.output?.diff).toContain('+export const Button = () => <button className="rounded-lg px-4 py-2">Click</button>;');

    const updatedOnDisk = await fs.readFile(path.join(tmpDir, fileRel), "utf-8");
    expect(updatedOnDisk).toContain('className="rounded-lg px-4 py-2"');
  });

  it("returns no-op result when oldText === newText without modifying file", async () => {
    const fileRel = "noop.txt";
    await fs.writeFile(path.join(tmpDir, fileRel), "same content");

    const result = await tool.execute(
      { path: fileRel, oldText: "same content", newText: "same content" },
      context
    );

    expect(result.success).toBe(true);
    expect(result.output?.changed).toBe(false);
    expect(result.output?.reason).toBe("NO_CHANGE");
  });

  it("returns EDIT_NOT_FOUND error when oldText is not present in file", async () => {
    const fileRel = "sample.txt";
    await fs.writeFile(path.join(tmpDir, fileRel), "hello world");

    const result = await tool.execute(
      { path: fileRel, oldText: "missing text", newText: "replacement" },
      context
    );

    expect(result.success).toBe(false);
    expect(result.error?.code).toBe("EDIT_NOT_FOUND");
  });

  it("returns AMBIGUOUS_EDIT error when oldText occurs multiple times in file", async () => {
    const fileRel = "multi.txt";
    await fs.writeFile(path.join(tmpDir, fileRel), "foo bar foo baz foo");

    const result = await tool.execute(
      { path: fileRel, oldText: "foo", newText: "bar" },
      context
    );

    expect(result.success).toBe(false);
    expect(result.error?.code).toBe("AMBIGUOUS_EDIT");
    expect(result.error?.message).toContain("multiple");
  });

  it("returns NOT_FOUND error when file does not exist", async () => {
    const result = await tool.execute(
      { path: "nonexistent.tsx", oldText: "old", newText: "new" },
      context
    );

    expect(result.success).toBe(false);
    expect(result.error?.code).toBe("NOT_FOUND");
  });

  it("returns PATH_OUT_OF_BOUNDS error for path traversal attempts", async () => {
    const result = await tool.execute(
      { path: "../../secret.txt", oldText: "old", newText: "new" },
      context
    );

    expect(result.success).toBe(false);
    expect(result.error?.code).toBe("PATH_OUT_OF_BOUNDS");
  });

  it("returns FILE_TOO_LARGE when proposed content exceeds maxBytes limit", async () => {
    const fileRel = "large.txt";
    await fs.writeFile(path.join(tmpDir, fileRel), "0123456789");

    const limitedTool = new EditFileTool({ maxBytes: 15 });
    const result = await limitedTool.execute(
      { path: fileRel, oldText: "0123456789", newText: "0123456789_extra_long_content" },
      context
    );

    expect(result.success).toBe(false);
    expect(result.error?.code).toBe("FILE_TOO_LARGE");

    const diskContent = await fs.readFile(path.join(tmpDir, fileRel), "utf-8");
    expect(diskContent).toBe("0123456789");
  });

  it("preserves CRLF and LF newlines and unicode characters cleanly", async () => {
    const fileRel = "crlf.txt";
    const content = "line 1\r\n🚀 old line 2\r\nline 3";
    await fs.writeFile(path.join(tmpDir, fileRel), content);

    const result = await tool.execute(
      { path: fileRel, oldText: "🚀 old line 2", newText: "✨ new line 2" },
      context
    );

    expect(result.success).toBe(true);

    const diskContent = await fs.readFile(path.join(tmpDir, fileRel), "utf-8");
    expect(diskContent).toBe("line 1\r\n✨ new line 2\r\nline 3");
  });

  it("matches and replaces multi-line oldText when disk file has CRLF but input uses LF", async () => {
    const fileRel = "windows_crlf.ts";
    const diskContent = "function hello() {\r\n  console.log('first');\r\n  console.log('second');\r\n}\r\n";
    await fs.writeFile(path.join(tmpDir, fileRel), diskContent);

    // LLM sends LF only
    const oldTextWithLf = "  console.log('first');\n  console.log('second');";
    const newTextWithLf = "  console.log('replaced 1');\n  console.log('replaced 2');";

    const result = await tool.execute(
      { path: fileRel, oldText: oldTextWithLf, newText: newTextWithLf },
      context
    );

    expect(result.success).toBe(true);
    expect(result.output?.changed).toBe(true);

    const updatedOnDisk = await fs.readFile(path.join(tmpDir, fileRel), "utf-8");
    // Verify content on disk retains CRLF line endings
    expect(updatedOnDisk).toBe("function hello() {\r\n  console.log('replaced 1');\r\n  console.log('replaced 2');\r\n}\r\n");
  });

  it("matches and replaces multi-line oldText when disk file has LF but input uses CRLF", async () => {
    const fileRel = "posix_lf.ts";
    const diskContent = "const a = 1;\nconst b = 2;\nconst c = 3;\n";
    await fs.writeFile(path.join(tmpDir, fileRel), diskContent);

    // Input payload has CRLF
    const oldTextWithCrlf = "const b = 2;\r\nconst c = 3;";
    const newTextWithCrlf = "const b = 20;\r\nconst c = 30;";

    const result = await tool.execute(
      { path: fileRel, oldText: oldTextWithCrlf, newText: newTextWithCrlf },
      context
    );

    expect(result.success).toBe(true);
    expect(result.output?.changed).toBe(true);

    const updatedOnDisk = await fs.readFile(path.join(tmpDir, fileRel), "utf-8");
    // Verify content on disk retains LF line endings
    expect(updatedOnDisk).toBe("const a = 1;\nconst b = 20;\nconst c = 30;\n");
  });

  it("rejects non-regular files like FIFOs, sockets, or devices with NOT_A_FILE before reading", async () => {
    const mockStat = {
      isDirectory: () => false,
      isFile: () => false,
      isFIFO: () => true,
      isSocket: () => false,
      isCharacterDevice: () => false,
      isBlockDevice: () => false,
      size: 0
    } as unknown as Stats;

    const fifoTool = new EditFileTool({ statFn: async () => mockStat });
    const result = await fifoTool.execute(
      { path: "hello.txt", oldText: "foo", newText: "bar" },
      context
    );

    expect(result.success).toBe(false);
    expect(result.error?.code).toBe("NOT_A_FILE");
    expect(result.error?.message).toMatch(/FIFO pipe/i);
  });

  it("detects external modifications to other lines during approval review and aborts with EDIT_CONFLICT", async () => {
    const fileRel = "concurrent.txt";
    const initialContent = "Header: line 1\nHeader: line 2\n\nBody: old content\n\nFooter: line 99\n";
    await fs.writeFile(path.join(tmpDir, fileRel), initialContent);

    // Simulate an external developer or linter modifying the Header during review
    const concurrentTool = new EditFileTool({
      onPreWrite: async () => {
        const externallyModified = "Header: modified by linter\nHeader: line 2\n\nBody: old content\n\nFooter: line 99\n";
        await fs.writeFile(path.join(tmpDir, fileRel), externallyModified);
      }
    });

    const result = await concurrentTool.execute(
      {
        path: fileRel,
        oldText: "Body: old content",
        newText: "Body: new content"
      },
      context
    );

    // Must detect conflict and reject
    expect(result.success).toBe(false);
    expect(result.error?.code).toBe("EDIT_CONFLICT");
    expect(result.error?.message).toMatch(/modified on disk/i);

    // Invariant: External modifications on disk MUST NOT be obliterated!
    const diskContent = await fs.readFile(path.join(tmpDir, fileRel), "utf-8");
    expect(diskContent).toBe("Header: modified by linter\nHeader: line 2\n\nBody: old content\n\nFooter: line 99\n");
  });

  it("rejects editing binary files by extension without corrupting file", async () => {
    const binPath = path.join(tmpDir, "database.sqlite");
    await fs.writeFile(binPath, "not a real sqlite but binary ext");

    const result = await tool.execute(
      {
        path: "database.sqlite",
        oldText: "not",
        newText: "yes"
      },
      context
    );

    expect(result.success).toBe(false);
    expect(result.error?.code).toBe("BINARY_FILE");
    expect(result.error?.message).toContain("Cannot edit binary file");
  });

  it("rejects editing extensionless binary files with null bytes or magic bytes", async () => {
    const binPath = path.join(tmpDir, "custom_app");
    const binaryData = Buffer.concat([
      Buffer.from([0x7f, 0x45, 0x4c, 0x46]), // ELF magic
      Buffer.alloc(100, 0x00)
    ]);
    await fs.writeFile(binPath, binaryData);

    const result = await tool.execute(
      {
        path: "custom_app",
        oldText: "ELF",
        newText: "MOD"
      },
      context
    );

    expect(result.success).toBe(false);
    expect(result.error?.code).toBe("BINARY_FILE");
    // Verify file content remains untouched
    const fresh = await fs.readFile(binPath);
    expect(fresh.equals(binaryData)).toBe(true);
  });

  it("rejects editing read-only files and provides actionable remediation instructions", async () => {
    const roPath = path.join(tmpDir, "readonly.txt");
    await fs.writeFile(roPath, "original content\n");
    await fs.chmod(roPath, 0o444);

    const result = await tool.execute(
      {
        path: "readonly.txt",
        oldText: "original",
        newText: "modified"
      },
      context
    );

    expect(result.success).toBe(false);
    expect(result.error?.code).toBe("PERMISSION_DENIED");
    expect(result.error?.message).toContain("file is marked read-only on disk");
    if (process.platform === "win32") {
      expect(result.error?.message).toContain("attrib -r");
    } else {
      expect(result.error?.message).toContain("chmod +w");
    }

    // Ensure content unchanged
    const unchanged = await fs.readFile(roPath, "utf-8");
    expect(unchanged).toBe("original content\n");

    // Clean up permission so afterEach can delete tmpDir
    await fs.chmod(roPath, 0o666);
  });

  it("matches and replaces text across Unicode NFC vs NFD normalization discrepancies", async () => {
    // Disk content uses decomposed Unicode (NFD, e.g. macOS APFS): 'e' + '\u0301'
    const decomposedText = "const re\u0301sume\u0301 = true;\n";
    const filePath = path.join(tmpDir, "unicode.ts");
    await fs.writeFile(filePath, decomposedText, "utf-8");

    // Agent provides precomposed Unicode (NFC, standard LLM output): '\u00E9'
    const precomposedOld = "const r\u00E9sum\u00E9 = true;";
    const precomposedNew = "const r\u00E9sum\u00E9 = false;";

    const result = await tool.execute(
      {
        path: "unicode.ts",
        oldText: precomposedOld,
        newText: precomposedNew
      },
      context
    );

    expect(result.success).toBe(true);
    expect(result.output?.changed).toBe(true);
    const updated = await fs.readFile(filePath, "utf-8");
    expect(updated.normalize("NFC")).toContain("const r\u00E9sum\u00E9 = false;");
  });

  it("detects and warns on Unicode bidirectional (Bidi) override characters in newText", async () => {
    const filePath = path.join(tmpDir, "bidi.ts");
    await fs.writeFile(filePath, 'const access = "user";\n', "utf-8");

    // Payload containing Trojan Source Bidi control character (e.g. \u202E Right-to-Left Override)
    const dangerousNewText = 'const access = "user\u202Eadmin";';

    const result = await tool.execute(
      {
        path: "bidi.ts",
        oldText: 'const access = "user";',
        newText: dangerousNewText
      },
      context
    );

    expect(result.success).toBe(true);
    expect(result.output?.warning).toBeDefined();
    expect(result.output?.warning).toContain("bidirectional (Bidi) override characters");
  });

  it("returns structured READ_ONLY_FILESYSTEM error when filesystem throws EROFS", async () => {
    const fileRel = "file_to_edit.txt";
    await fs.writeFile(path.join(tmpDir, fileRel), "initial data");

    const fakeWriteAtomic = async () => {
      const err = new Error("EROFS: read-only file system, open 'target'") as NodeJS.ErrnoException;
      err.code = "EROFS";
      throw err;
    };

    const roTool = new EditFileTool({ writeAtomicFn: fakeWriteAtomic });
    const result = await roTool.execute(
      { path: fileRel, oldText: "initial data", newText: "new data" },
      context
    );

    expect(result.success).toBe(false);
    expect(result.error?.code).toBe("READ_ONLY_FILESYSTEM");
    expect(result.error?.message).toMatch(/filesystem is mounted read-only/i);
  });

  it("rejects editing secret files, trailing-dot aliases, and hard-linked files", async () => {
    await fs.writeFile(path.join(tmpDir, ".env"), "KEY=val", "utf-8");
    const resEnv = await tool.execute(
      { path: ".env", oldText: "KEY=val", newText: "KEY=new" },
      context
    );
    expect(resEnv.success).toBe(false);
    expect(resEnv.error?.code).toBe("SECRET_FILE");

    const resAlias = await tool.execute(
      { path: ".npmrc.", oldText: "a", newText: "b" },
      context
    );
    expect(resAlias.success).toBe(false);
    expect(resAlias.error?.code).toBe("SECRET_FILE");

    const orig = path.join(tmpDir, "orig-edit.txt");
    const link = path.join(tmpDir, "link-edit.txt");
    await fs.writeFile(orig, "hello world", "utf-8");
    try {
      await fs.link(orig, link);
    } catch {
      return;
    }

    const resLink = await tool.execute(
      { path: "link-edit.txt", oldText: "hello", newText: "bye" },
      context
    );
    expect(resLink.success).toBe(false);
    expect(resLink.error?.code).toBe("HARDLINK_PROHIBITED");
    expect(await fs.readFile(orig, "utf-8")).toBe("hello world");
  });
});
