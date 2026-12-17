import fs from "node:fs";
import path from "node:path";

export type MajorCategory = { name: string; majors: string[] };
export type MajorGroup = {
  code: string;
  name: string;
  categories: MajorCategory[];
};

let cache: MajorGroup[] | null = null;

export function majorGroups(): MajorGroup[] {
  if (!cache) {
    cache = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "data", "majors.json"), "utf8"),
    ) as MajorGroup[];
  }
  return cache;
}

export function allCategories(): MajorCategory[] {
  return majorGroups().flatMap((g) => g.categories);
}

export function categoryOfMajor(major: string): string | null {
  for (const g of majorGroups()) {
    for (const c of g.categories) {
      if (c.majors.includes(major)) return c.name;
    }
  }
  return null;
}

export function groupOfCategory(category: string): string | null {
  for (const g of majorGroups()) {
    if (g.categories.some((c) => c.name === category)) return g.name;
  }
  return null;
}
