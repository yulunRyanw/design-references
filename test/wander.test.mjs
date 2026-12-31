import assert from "node:assert/strict";
import { test } from "node:test";
import { wander, wanderText } from "../skills/design-references/lib/wander.mjs";

test("the pages are from three different collections, and never a front page", () => {
  for (let n = 0; n < 50; n++) {
    const pages = wander();
    assert.equal(new Set(pages.map(page => new URL(page).hostname)).size, 3);
    for (const page of pages) assert.ok(Number(page.match(/\/page\/(\d+)\/?$/)[1]) >= 2, page);
  }
  assert.match(wanderText(["https://a.example/page/2"]), /^https:\/\/a\.example\/page\/2\nnext: `find <page>`/);
});
