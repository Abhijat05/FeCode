import type { CodeContextResult } from "./types.js";
import { neutralizeFenceTags } from "./toolResultSanitizer.js";

function escapeSnippetAttr(val: string): string {
  return val
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[\r\n]+/g, " ");
}

export class CodeContextFormatter {
  public format(result: CodeContextResult): string {
    if (!result || result.regions.length === 0) {
      return "";
    }

    const lines: string[] = ["## Code Context"];

    // Group regions by file path
    const fileRegions = new Map<string, typeof result.regions>();
    for (const region of result.regions) {
      const existing = fileRegions.get(region.path) || [];
      existing.push(region);
      fileRegions.set(region.path, existing);
    }

    for (const [filePath, regions] of fileRegions.entries()) {
      const safeFilePath = neutralizeFenceTags(filePath).replace(/[\r\n]+/g, " ");
      lines.push(`\n### ${safeFilePath}`);
      const ext = filePath.split(".").pop() || "";
      const lang = [
        "tsx",
        "jsx",
        "ts",
        "js",
        "css",
        "scss",
        "html",
        "json",
        "svelte",
        "vue"
      ].includes(ext)
        ? ext
        : "";

      for (const region of regions) {
        lines.push(`\nLines ${region.startLine}-${region.endLine}`);
        if (region.reason) {
          lines.push(
            `Reason: ${neutralizeFenceTags(region.reason.replace(/[\r\n]+/g, " "))}`
          );
        }
        const neutralized = neutralizeFenceTags(region.content);
        const safeAttrPath = escapeSnippetAttr(filePath);
        lines.push(
          `\`\`\`${lang}\n<untrusted_code_snippet path="${safeAttrPath}" lines="${region.startLine}-${region.endLine}">\n${neutralized}\n</untrusted_code_snippet>\n\`\`\``
        );
      }
    }

    return lines.join("\n");
  }
}
