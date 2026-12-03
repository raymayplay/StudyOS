import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

// pocket/ deploys on its own, so it carries a copy of the shared UNIPA parser. Keep them identical.
test("pocket's UNIPA parser matches lib/unipa.ts", { skip: !fs.existsSync(new URL("../../lib/unipa.ts", import.meta.url)) }, () => {
  assert.equal(fs.readFileSync(new URL("../src/unipa.ts", import.meta.url), "utf8"), fs.readFileSync(new URL("../../lib/unipa.ts", import.meta.url), "utf8"));
});
