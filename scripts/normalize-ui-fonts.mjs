import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const root = resolve(process.cwd(), "src");
const files = [];

async function visit(path) {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const target = join(path, entry.name);
    if (entry.isDirectory()) await visit(target);
    else if (entry.isFile() && entry.name.endsWith(".css")) files.push(target);
  }
}

function raiseSizes(value) {
  return value.replace(/(\d+(?:\.\d+)?)px/g, (match, size) =>
    Number(size) < 16 ? "16px" : match,
  );
}

await visit(root);
for (const path of files) {
  const source = await readFile(path, "utf8");
  const updated = source
    .replace(/font-size:\s*[^;]+;/g, (declaration) => raiseSizes(declaration))
    .replace(/font:\s*[^;]+;/g, (declaration) => raiseSizes(declaration));
  if (updated !== source) await writeFile(path, updated, "utf8");
}
