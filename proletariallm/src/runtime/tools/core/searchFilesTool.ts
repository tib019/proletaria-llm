import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import type { ToolDefinition } from "@/runtime/tools/contracts";

interface SearchHit {
  path: string;
  line: number;
  text: string;
}

const SKIP_DIRS = new Set(["node_modules", ".git", ".idea", ".vscode", "dist", "build"]);
const MAX_RESULTS = 20;

async function collectFiles(root: string): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const absolutePath = join(root, entry.name);

    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) {
        continue;
      }

      files.push(...(await collectFiles(absolutePath)));
      continue;
    }

    files.push(absolutePath);
  }

  return files;
}

export const searchFilesTool: ToolDefinition<{ query?: string }> = {
  name: "search_files",
  description: "Searches recursively for text in files under the current working directory.",
  dangerLevel: "low",
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string" }
    },
    required: ["query"]
  },
  async execute(input, context) {
    const query = input.query?.trim();

    if (!query) {
      return {
        status: "failed",
        content: "Missing query input.",
        errorMessage: "Missing query input."
      };
    }

    try {
      const files = await collectFiles(context.cwd);
      const hits: SearchHit[] = [];

      for (const file of files) {
        if (hits.length >= MAX_RESULTS) {
          break;
        }

        let content: string;

        try {
          content = await readFile(file, "utf8");
        } catch {
          continue;
        }

        const lines = content.split(/\r?\n/);
        for (let index = 0; index < lines.length; index += 1) {
          if (!lines[index].includes(query)) {
            continue;
          }

          hits.push({
            path: relative(context.cwd, file),
            line: index + 1,
            text: lines[index]
          });

          if (hits.length >= MAX_RESULTS) {
            break;
          }
        }
      }

      if (hits.length === 0) {
        return {
          status: "completed",
          content: `No matches found for "${query}".`
        };
      }

      return {
        status: "completed",
        content: hits.map((hit) => `${hit.path}:${hit.line}: ${hit.text}`).join("\n"),
        structuredData: hits,
        observations: hits.length >= MAX_RESULTS ? ["Result set truncated at 20 matches."] : undefined
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Search failed.";

      return {
        status: "failed",
        content: message,
        errorMessage: message
      };
    }
  }
};
