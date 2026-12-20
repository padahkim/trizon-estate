import assert from "node:assert/strict";
import test from "node:test";
import { crawlDelaySeconds, isAllowed } from "./robots.ts";

const agent = "personal-rental-checker/1.0";

test("supports wildcards, end anchors, longest match and Allow on ties", () => {
  const text = "User-agent: *\nDisallow: /a/*/x # comment\nDisallow: /end$\nDisallow: /p\nAllow: /p/ok\nDisallow: /tie\nAllow: /tie\nDisallow:\n";
  assert.equal(isAllowed(text, agent, "/a/b/x?page=1"), false);
  assert.equal(isAllowed(text, agent, "/end"), false);
  assert.equal(isAllowed(text, agent, "/end/more"), true);
  assert.equal(isAllowed(text, agent, "/p/no"), false);
  assert.equal(isAllowed(text, agent, "/p/ok"), true);
  assert.equal(isAllowed(text, agent, "/tie"), true);
  assert.equal(isAllowed(text, agent, "/other"), true);
  assert.equal(isAllowed("User-agent: *\nDisallow: /q?x[]=\n", agent, "/q?x[]=1"), false);
});

test("prefers the group naming this agent and ignores other bots' groups", () => {
  const text = "User-agent: *\nDisallow: /general\n\nUser-agent: otherbot\nCrawl-delay: 30\nDisallow: /\n\nUser-agent: helper\nUser-agent: Personal-Rental-Checker\nDisallow: /mine\nCrawl-delay: 20\n";
  assert.equal(isAllowed(text, agent, "/mine"), false);
  assert.equal(isAllowed(text, agent, "/general"), true);
  assert.equal(crawlDelaySeconds(text, agent), 20);
  assert.equal(crawlDelaySeconds("User-agent: otherbot\nCrawl-delay: 30\n", agent), null);
  assert.equal(isAllowed("User-agent: otherbot\nDisallow: /\n", agent, "/x"), true);
});

test("matches many wildcards without backtracking", () => {
  const text = `User-agent: *\nDisallow: /${"*a".repeat(40)}b\nDisallow: /x*yz$\nDisallow: /m*n*$\n`;
  const started = performance.now();
  assert.equal(isAllowed(text, agent, `/${"a".repeat(200)}`), true);
  assert.ok(performance.now() - started < 500);
  assert.equal(isAllowed(text, agent, "/x-yz-yz"), false);
  assert.equal(isAllowed(text, agent, "/xyz-"), true);
  assert.equal(isAllowed(text, agent, "/m1n2"), false);
  assert.equal(isAllowed("User-agent: *\nDisallow: /ab*b$\n", agent, "/ab"), true);
});
