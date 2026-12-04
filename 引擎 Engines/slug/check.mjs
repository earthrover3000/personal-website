// The JS half of slug against the shared cases (cases.json) — run by
// `python -m slug` beside the Python half's own self_check. Prints one
// summary line; exits 1 on the first mismatch.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const { slug, unique, address } = createRequire(import.meta.url)("./slug.js");

const cases = JSON.parse(readFileSync(new URL("./cases.json", import.meta.url)));
let n = 0;
const fail = (what, c, got) => {
  console.error(`${what} ${JSON.stringify(c)}: got ${JSON.stringify(got)}`);
  process.exit(1);
};
for (const [name, want] of cases.slug) {
  const got = slug(name);
  if (got !== want) fail("slug", name, got);
  if (address(name) !== want) fail("address", name, address(name));
  n++;
}
for (const name of cases.empty) {
  let threw = false;
  try { slug(name); } catch (e) { threw = true; }
  if (!threw) fail("slug should throw", name, "no throw");
  if (address(name) !== "") fail("address should be empty", name, address(name));
  n++;
}
for (const [names, want] of cases.unique) {
  const got = unique(names);
  if (JSON.stringify(got) !== JSON.stringify(want)) fail("unique", names, got);
  n++;
}
console.log(`slug.js: ${n} cases`);
