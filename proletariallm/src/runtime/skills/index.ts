import { readdir, readFile, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { parseFrontmatter } from "@/shared/frontmatter";
import type { SkillLookup, SkillSummary } from "@/runtime/tools/contracts";

export interface SkillSource { dir: string; source: string }

async function isDir(path: string): Promise<boolean> {
  try { return (await stat(path)).isDirectory(); } catch { return false; }
}

/** Sucht <dir>/<name>/SKILL.md. Spätere Quellen überschreiben frühere bei gleichem Namen (Projekt > Nutzer). */
export async function discoverSkills(sources: SkillSource[]): Promise<SkillSummary[]> {
  const byName = new Map<string, SkillSummary>();
  for (const { dir, source } of sources) {
    if (!(await isDir(dir))) continue;
    for (const entry of await readdir(dir)) {
      const file = join(dir, entry, "SKILL.md");
      let text: string;
      try { text = await readFile(file, "utf8"); } catch { continue; }
      const { data } = parseFrontmatter(text);
      const name = data.name || entry;
      byName.set(name, { name, description: data.description ?? "", path: dirname(file), source });
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function createSkillLookup(skills: SkillSummary[]): SkillLookup {
  return {
    list: () => skills,
    async load(name) {
      const summary = skills.find((s) => s.name === name || basename(s.path) === name || s.name.endsWith(`:${name}`));
      if (!summary) return undefined;
      const { body } = parseFrontmatter(await readFile(join(summary.path, "SKILL.md"), "utf8"));
      return { summary, body: body.trim() };
    }
  };
}

export interface MarkdownDefinition {
  name: string;
  description: string;
  body: string;
  data: Record<string, string>;
  source: string;
}

/** Lädt agents/*.md bzw. commands/*.md (Frontmatter + Body). */
export async function discoverMarkdownDefinitions(sources: SkillSource[]): Promise<MarkdownDefinition[]> {
  const byName = new Map<string, MarkdownDefinition>();
  for (const { dir, source } of sources) {
    if (!(await isDir(dir))) continue;
    for (const entry of await readdir(dir)) {
      if (!entry.endsWith(".md")) continue;
      const text = await readFile(join(dir, entry), "utf8");
      const { data, body } = parseFrontmatter(text);
      const name = data.name || entry.replace(/\.md$/, "");
      byName.set(name, { name, description: data.description ?? "", body: body.trim(), data, source });
    }
  }
  return [...byName.values()];
}
