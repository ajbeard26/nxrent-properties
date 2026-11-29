import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appRoot = path.join(projectRoot, "app");
const importantDeclarationBudget = 865;

async function listCssFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const absolutePath = path.join(directory, entry.name);
      if (entry.isDirectory()) return listCssFiles(absolutePath);
      return entry.isFile() && entry.name.endsWith(".css") ? [absolutePath] : [];
    }),
  );
  return nested.flat();
}

function atRuleContext(node) {
  const contexts = [];
  let parent = node.parent;
  while (parent) {
    if (parent.type === "atrule") contexts.unshift(`@${parent.name} ${parent.params}`.trim());
    parent = parent.parent;
  }
  return contexts;
}

function ruleKey(rule, declarations) {
  return JSON.stringify([atRuleContext(rule), rule.selector, declarations]);
}

const files = (await listCssFiles(appRoot)).sort();
const issues = [];
const crossFileRules = new Map();
const stats = [];

for (const absolutePath of files) {
  const relativePath = path.relative(projectRoot, absolutePath).replaceAll("\\", "/");
  const source = await readFile(absolutePath, "utf8");
  const root = postcss.parse(source, { from: relativePath });
  const exactRules = new Map();
  let ruleCount = 0;
  let importantCount = 0;

  root.walkRules((rule) => {
    ruleCount += 1;
    const declarations = rule.nodes
      .filter((node) => node.type === "decl")
      .map((node) => `${node.prop}:${node.value}${node.important ? "!important" : ""}`)
      .join(";");
    const line = rule.source?.start?.line ?? 0;

    if (!declarations) {
      issues.push(`${relativePath}:${line} empty rule ${rule.selector}`);
      return;
    }

    const key = ruleKey(rule, declarations);
    const sameFileLines = exactRules.get(key) ?? [];
    sameFileLines.push(line);
    exactRules.set(key, sameFileLines);

    if (!relativePath.endsWith(".module.css")) {
      const occurrences = crossFileRules.get(key) ?? [];
      occurrences.push({ file: relativePath, line });
      crossFileRules.set(key, occurrences);
    }

    const seenDeclarations = new Map();
    rule.walkDecls((declaration) => {
      if (declaration.important) importantCount += 1;
      const declarationKey = `${declaration.prop}:${declaration.value}:${declaration.important}`;
      const lines = seenDeclarations.get(declarationKey) ?? [];
      lines.push(declaration.source?.start?.line ?? line);
      seenDeclarations.set(declarationKey, lines);
    });
    for (const [declaration, lines] of seenDeclarations) {
      if (lines.length > 1) {
        issues.push(`${relativePath}:${line} duplicate declaration ${declaration} at lines ${lines.join(", ")}`);
      }
    }
  });

  for (const [key, lines] of exactRules) {
    if (lines.length < 2) continue;
    const [, selector] = JSON.parse(key);
    issues.push(`${relativePath}:${lines[0]} exact duplicate rule ${selector} at lines ${lines.join(", ")}`);
  }

  stats.push({ file: relativePath, rules: ruleCount, important: importantCount });
}

for (const [key, occurrences] of crossFileRules) {
  const uniqueFiles = new Set(occurrences.map((occurrence) => occurrence.file));
  if (uniqueFiles.size < 2) continue;
  const [, selector] = JSON.parse(key);
  issues.push(
    `exact duplicate rule across files ${selector}: ${occurrences
      .map((occurrence) => `${occurrence.file}:${occurrence.line}`)
      .join(", ")}`,
  );
}

const totals = stats.reduce(
  (result, entry) => ({ rules: result.rules + entry.rules, important: result.important + entry.important }),
  { rules: 0, important: 0 },
);

console.log(`Checked ${files.length} CSS files (${totals.rules} rules, ${totals.important} !important declarations).`);

if (totals.important > importantDeclarationBudget) {
  issues.push(
    `!important declaration budget exceeded: ${totals.important} found, ${importantDeclarationBudget} allowed`,
  );
}

if (issues.length) {
  console.error(`Found ${issues.length} CSS quality issue${issues.length === 1 ? "" : "s"}:`);
  for (const issue of issues) console.error(`- ${issue}`);
  process.exitCode = 1;
} else {
  console.log("No empty rules, repeated declarations, or exact duplicate rule blocks found.");
}
