import assert from "node:assert/strict";
import { test } from "node:test";
import { isTimeout } from "../src/pipeline.js";

test("isTimeout: limita de timp a descărcării, nu alte erori", () => {
  assert.equal(isTimeout(new DOMException("The operation was aborted due to timeout", "TimeoutError")), true);
  assert.equal(isTimeout(new Error("The operation was aborted due to timeout")), true);
  assert.equal(isTimeout(new Error("HTTP 404 la https://x")), false);
  assert.equal(isTimeout(new TypeError("terminated")), false);
  assert.equal(isTimeout(undefined), false);
});
