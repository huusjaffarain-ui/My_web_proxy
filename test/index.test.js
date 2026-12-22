import test from "node:test";
import assert from "node:assert/strict";
import { validateDestination } from "../src/index.js";

test("allows HTTPS URLs on explicitly configured public hostnames", () => {
  const result = validateDestination("https://www.youtube.com/watch?v=abc");
  assert.equal(result.destination.hostname, "www.youtube.com");
  assert.equal(result.destination.pathname, "/watch");
});

test("rejects unlisted domains and lookalike hostnames", () => {
  for (const address of [
    "https://example.com/",
    "https://www.youtube.com.example.com/",
    "https://youtube.com@127.0.0.1/",
    "http://www.reddit.com/"
  ]) {
    assert.ok(validateDestination(address).error, `${address} should be rejected`);
  }
});

test("rejects credentials and nonstandard ports", () => {
  assert.ok(validateDestination("https://user:pass@www.google.com/").error);
  assert.ok(validateDestination("https://www.google.com:8443/").error);
});
