import assert from "node:assert/strict";
import { test } from "node:test";

import { newer } from "../shared/version.ts";

test("only a later whole version is an update", () => {
  assert.ok(newer("0.2.0", "0.1.9")); assert.ok(newer("0.10.0", "0.9.0")); assert.ok(newer("1.0.0", "0.99.99"));
  for (const [a, b] of [["0.1.0", "0.1.0"], ["0.1.0", "0.2.0"], ["0.2.0-beta.1", "0.1.0"], ["", "0.1.0"], ["latest", "0.1.0"]]) assert.ok(!newer(a, b), `${a} over ${b}`);
});
