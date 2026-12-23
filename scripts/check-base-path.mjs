/**
 * Fails if code assumes the app lives at the root of its address. Under a base path (/v2) such code would send the
 * request or link to the LIVE site. Run: npm run check:base-path
 *
 * Flags (in src/):
 *  - fetch("/...")      use apiFetch() from "@/lib/base-path"
 *  - <a href="/...">    use withBase() or <Link>
 *  - window.location = "/..."
 *  - process.env.NEXTAUTH_URL outside lib/app-url.ts   use appBaseUrl()
 * Add "// base-path-ok" to a line that is genuinely fine.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const root = join(process.cwd(), "src");
const rules = [
  { name: 'fetch("/…") without the base path', test: (l) => /\bfetch\(\s*["'`]\//.test(l), hint: 'use apiFetch() from "@/lib/base-path"' },
  { name: 'plain <a href="/…">', test: (l) => /<a\s[^>]*href=\{?["'`]\/(?!\/)/.test(l), hint: "use withBase() or <Link>" },
  { name: 'window.location = "/…"', test: (l) => /window\.location(\.href)?\s*=\s*["'`]\//.test(l), hint: "use withBase()" },
  {
    name: "NEXTAUTH_URL read directly",
    test: (l, file) => /process\.env\.NEXTAUTH_URL/.test(l) && !file.endsWith(`lib${sep}app-url.ts`) && !file.endsWith(`lib${sep}auth-cookies.ts`),
    hint: 'use appBaseUrl() from "@/lib/app-url"',
  },
];

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

let problems = 0;
for (const file of walk(root)) {
  readFileSync(file, "utf8")
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (line.includes("base-path-ok") || /^\s*(\/\/|\*|\/\*)/.test(line)) return;
      for (const rule of rules) {
        if (rule.test(line, file)) {
          problems++;
          console.log(`${relative(process.cwd(), file)}:${i + 1}  ${rule.name}  (${rule.hint})\n    ${line.trim().slice(0, 140)}`);
        }
      }
    });
}
if (problems > 0) {
  console.log(`\n${problems} problem(s) found.`);
  process.exit(1);
}
console.log("OK: no root-path assumptions found.");
