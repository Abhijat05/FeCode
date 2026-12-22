import type { ExplorationResult } from "./types.js";
import { fenceUntrustedContent } from "../context/toolResultSanitizer.js";

export class RepositoryExplorationFormatter {
  public format(result: ExplorationResult): string {
    if (!result || result.relevantFiles.length === 0) {
      return "";
    }

    const bodyLines = ["Relevant files:"];
    for (const file of result.relevantFiles) {
      const safePath = file.path.replace(/[\r\n]+/g, " ");
      const safeReason = file.reason.replace(/[\r\n]+/g, " ");
      bodyLines.push(`- ${safePath} — ${safeReason}`);
    }

    if (result.directories.length > 0) {
      bodyLines.push("\nDirectories:");
      for (const dir of result.directories) {
        bodyLines.push(`- ${dir.replace(/[\r\n]+/g, " ")}`);
      }
    }

    return [
      "## Repository Exploration",
      fenceUntrustedContent(bodyLines.join("\n"), {
        source: "repository_exploration"
      })
    ].join("\n\n");
  }
}
