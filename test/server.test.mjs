import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import test from "node:test";
import { renderPage, serve } from "../skills/design-references/lib/server.mjs";
import { FIRST, READING, SKILL, answerOf, browser, firstSets, isAlive, makeProject, png, reading, sleep, until } from "./session.helpers.mjs";

const wait = { timeout: 60_000 };
const unix = { ...wait, skip: process.platform === "win32" && "Windows has no process groups to kill" };

/** A project with its first step on the page, and the `open` that waits for it. */
async function shown(t, { step = firstSets(), args = [], group = false, pictures = FIRST } = {}) {
  const project = makeProject(t);
  await project.ready(pictures);
  const job = project.begin(["open", "-", ...args], { input: step, group });
  const address = await job.url();
  return { project, job, address, page: browser(address) };
}

/* Who may talk to it */

test("the server only answers to its own key, name and page", wait, async t => {
  const { page, address, project } = await shown(t);
  const { host, port, origin } = new URL(address);
  assert.match(address, /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/$/);
  const status = async (path, options) => (await page.ask(path, options)).status;

  assert.equal(await status("/"), 404);
  assert.equal(await status("/favicon.ico"), 404);
  assert.equal(await status(`/${"0".repeat(32)}/`), 404);
  assert.equal(await status(page.path.slice(0, -1)), 404);
  assert.equal(await status(`${page.path}session.json`), 404);
  assert.equal(await status(page.path, { headers: { host: "evil.example" } }), 403, "a website that points its own name at this computer");
  assert.equal(await status(page.path, { headers: { host: "127.0.0.1" } }), 403);
  assert.equal(await status(page.path, { headers: { host: `localhost:${port}` } }), 200);
  assert.equal(await status(page.path, { headers: { host } }), 200);

  const choices = { rev: 1, kept: ["charts"] };
  assert.equal((await page.post(1, choices, { origin: "https://evil.example" })).status, 403);
  assert.equal((await page.post(1, choices, { origin: "null" })).status, 403);
  assert.equal((await page.post(1, choices, { origin: `${origin}0` })).status, 403);
  assert.ok(!existsSync(join(project.sessionDir(), "steps/01-sets.choices.json")), "none of these were saved");
  assert.equal((await page.post(1, choices, { origin: `http://localhost:${port}` })).status, 200);
  assert.equal((await page.post(1, { rev: 2 }, {})).status, 200);
  assert.equal(await status(`${page.path}choices?n=1`, { method: "DELETE" }), 404);
});

test("bad choices are turned down and the server carries on", wait, async t => {
  const { page } = await shown(t);
  const post = body => page.ask(`${page.path}choices?n=1`, { method: "POST", body });
  assert.equal((await post("{")).status, 400);
  assert.equal((await post("null")).status, 400);
  assert.equal((await post('{"rev":"9"}')).status, 400);
  assert.equal((await page.post(9, { rev: 1 })).status, 404);
  assert.equal((await post(`{"rev":1,"chat":"${"x".repeat(1024 * 1024)}"}`)).status, 500);
  assert.equal((await page.ask(`${page.path}step?n=9`)).status, 404);
  assert.equal((await page.post(1, { rev: 1, kept: ["charts"] })).status, 200);
});

test("pictures come only from the session's own list", wait, async t => {
  const { page } = await shown(t);
  const picture = await page.ask(`${page.path}img/c1.png`);
  assert.equal(picture.status, 200);
  assert.equal(picture.headers["content-type"], "image/png");
  assert.match(picture.headers["cache-control"], /max-age/);
  assert.deepEqual(picture.bytes, png(600, 500, 0));
  for (const path of ["img/nope.png", "img/", "img/../session.json", "img/..%2fsession.json", "img/..%2F..%2Fproject.json", "img/%2e%2e/server.json", "img/c1.png/x", "steps/01-sets.json", "server.json"]) {
    assert.equal((await page.ask(page.path + path)).status, 404, path);
  }
});

test("every answer has strict headers, and the page's scripts need this answer's nonce", wait, async t => {
  const { page } = await shown(t);
  const first = await page.ask(page.path);
  const second = await page.ask(page.path);
  for (const { headers } of [first, await page.ask(`${page.path}step`), await page.ask("/"), await page.ask(`${page.path}img/c1.png`)]) {
    assert.equal(headers["x-content-type-options"], "nosniff");
    assert.equal(headers["referrer-policy"], "no-referrer");
    assert.match(headers["content-security-policy"], /default-src 'none'/);
    assert.match(headers["content-security-policy"], /frame-ancestors 'none'/);
    assert.equal(headers["access-control-allow-origin"], undefined);
  }
  assert.equal(first.headers["cache-control"], "no-store");
  const [, nonce] = first.headers["content-security-policy"].match(/script-src 'nonce-([^']+)'/);
  assert.doesNotMatch(first.headers["content-security-policy"], /unsafe|\*/);
  assert.ok(!second.headers["content-security-policy"].includes(nonce));
  const tags = [...first.text.matchAll(/<(script|style)\b([^>]*)>/g)].filter(([, , attributes]) => !attributes.includes("application/json"));
  assert.ok(tags.length > 1);
  for (const [tag] of tags) assert.ok(tag.includes(`nonce="${nonce}"`), tag);
  assert.ok(!first.text.includes("__NONCE__") && !first.text.includes("__BOOT__"));
});

test("text from a website can't break out of the page", wait, async t => {
  const nasty = "</script><script>alert(1)</script><!-- $& $' __NONCE__ __BOOT__ \u2028";
  const step = firstSets();
  step.sets[0].pictures[0].shows = nasty;
  step.sets[0].about = nasty;
  const { page } = await shown(t, { step });
  const { text } = await page.ask(page.path);
  assert.ok(!text.includes("<script>alert"));
  const scripts = html => html.match(/<\/script>/g).length;
  assert.equal(scripts(text), scripts(readFileSync(join(SKILL, "page.html"), "utf8")));
  const boot = await page.page();
  assert.equal(boot.pictures.c1.shows, nasty);
  assert.equal(boot.step.sets[0].about, nasty);
});

test("the page never hears why a set was made", wait, async t => {
  const step = firstSets({ shelf: ["c1"] });
  Object.assign(step.sets[0], { fits: [], breaks: [] });
  const { page } = await shown(t, { step });
  const everything = (await page.ask(page.path)).text + (await page.ask(`${page.path}step`)).text;
  const data = [await page.page(), await page.step()].map(boot => JSON.stringify(boot)).join();
  for (const word of ['"from"', '"fits"', '"breaks"', '"shelf"', "longshot"]) assert.ok(!data.includes(word), word);
  assert.ok(!everything.includes("longshot"));
});

test("server.json can only be read by its owner", unix, async t => {
  const { project } = await shown(t);
  assert.equal(statSync(join(project.sessionDir(), "server.json")).mode & 0o777, 0o600);
  assert.deepEqual(Object.keys(project.serverOf()).sort(), ["key", "pid", "port"]);
});

/* Staying alive */

test("the server survives when everything under open is killed", unix, async t => {
  const { project, job, address, page } = await shown(t, { group: true });
  const { pid } = project.serverOf();
  const tab = await page.tab();
  process.kill(-job.child.pid, "SIGKILL");
  assert.equal((await job.done).signal, "SIGKILL");
  await sleep(500);
  assert.ok(isAlive(pid));
  assert.equal(tab.closed, false);

  await page.post(1, { moved: "continue", kept: ["charts"], setNote: { charts: "still here" } });
  assert.deepEqual(answerOf(await project.run(["open"])).kept, [{ set: "charts", words: "still here" }]);
  assert.equal(project.serverOf().pid, pid);
  assert.equal(new URL(address).port, String(project.serverOf().port));
  tab.close();
});

test("the server is nobody's child, so stopping a whole process tree misses it", unix, async t => {
  const { project, job } = await shown(t);
  const [parent, group] = execFileSync("ps", ["-o", "ppid=,pgid=", "-p", String(project.serverOf().pid)], { encoding: "utf8" }).trim().split(/\s+/).map(Number);
  assert.notEqual(parent, job.child.pid);
  assert.notEqual(parent, process.pid);
  assert.notEqual(group, job.child.pid);
  // The process in between ends by itself, a moment after it has passed on the news.
  const parents = () => execFileSync("ps", ["-A", "-o", "ppid="], { encoding: "utf8" }).split("\n").map(Number);
  await until(() => !parents().includes(job.child.pid), "open to have no children left");
});

test("a dead server comes back at the same address, and an open tab counts as reconnected", wait, async t => {
  const { project, job, address, page } = await shown(t);
  await page.post(1, { rev: 1, kept: ["charts"] });
  const { pid } = project.serverOf();
  await project.killServer();
  await until(async () => project.serverOf().pid !== pid && (await page.step().catch(() => null)), "the server to come back");
  assert.deepEqual((await page.step()).choices.kept, ["charts"]);
  await page.post(1, { rev: 2, moved: "continue", kept: ["charts"] });
  const done = await job.done;
  assert.equal(done.out.match(/http:/g).length, 1, "same address, so nothing new to say");
  assert.equal(answerOf(done).moved, "continue");
  assert.ok(address.endsWith(`/${project.serverOf().key}/`));
});

test("the next open restarts a server that died in between", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  await project.answer(["-"], { moved: "continue", kept: ["charts"] }, firstSets());
  const before = project.serverOf();
  await project.killServer();
  const next = project.begin(["open", "-"], { input: reading() });
  const page = browser(await next.url());
  const after = project.serverOf();
  assert.deepEqual([after.port, after.key], [before.port, before.key]);
  assert.notEqual(after.pid, before.pid);
  assert.equal((await page.step()).kind, "reading");
});

test("when the old port is taken, a new one is used and said", wait, async t => {
  const { project, job, page } = await shown(t);
  const before = project.serverOf();
  await project.killServer();
  const other = createServer((request, response) => response.writeHead(200).end("not taste"));
  t.after(() => other.close());
  // Our own `open` looks every two seconds, so the port may already be back in use.
  await new Promise((done, fail) => other.once("error", fail).listen(before.port, "127.0.0.1", done)).catch(() => t.skip("the server came back too soon to take its port"));
  if (!other.listening) return;
  const second = await until(() => job.out.match(/http:\S+/g).length > 1 && job.out.match(/http:\S+/g)[1], "the new address");
  assert.notEqual(new URL(second).port, String(before.port));
  assert.equal(new URL(second).pathname, page.path);
  await until(() => job.out.match(/No browser was opened/g).length === 2, "the new address to be offered");
  await browser(second).post(1, { moved: "continue", kept: ["charts"] });
  assert.equal(answerOf(await job.done).moved, "continue");
});

test("many commands at once start one server", unix, async t => {
  const { project, address } = await shown(t, { args: ["--wait", "1"] });
  await project.killServer();
  const jobs = Array.from({ length: 4 }, () => project.begin(["open"]));
  const addresses = await Promise.all(jobs.map(job => job.url()));
  assert.deepEqual(new Set(addresses), new Set([address]));
  const pids = execFileSync("ps", ["-A", "-o", "pid=,command="], { encoding: "utf8" }).split("\n").filter(line => line.includes("serve") && line.includes(project.sessionDir()));
  assert.equal(pids.length, 1);
});

/* Opening the browser */

/** Stands in for the command that opens a browser, and writes down every address it gets. */
function fakeBrowser(project, exit = 0) {
  const bin = join(project.base, "bin");
  const log = join(project.base, "opened");
  mkdirSync(bin);
  for (const name of ["open", "xdg-open"]) writeFileSync(join(bin, name), `#!/bin/sh\necho "$1" >> "${log}"\nexit ${exit}\n`, { mode: 0o755 });
  return { env: { PATH: bin, TASTE_NO_BROWSER: "" }, opened: () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []) };
}

test("open opens the browser once, and leaves a tab that is still open alone", unix, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  const { env, opened } = fakeBrowser(project);
  const first = project.begin(["open", "-"], { input: firstSets(), env });
  const address = await first.url();
  await until(() => first.out.includes("It opened in their browser."), "the browser");
  await until(() => opened().length, "the address to be written down");
  assert.deepEqual(opened(), [address]);
  const page = browser(address);
  const tab = await page.tab();
  await page.post(1, { moved: "continue", kept: ["charts"] });
  await first.done;

  // The server dies while the agent works, and the tab keeps trying to find it.
  await project.killServer();
  await until(() => tab.closed, "the tab to notice");
  const second = project.begin(["open", "-"], { input: reading(), env });
  const again = await until(() => page.tab().catch(() => null), "the tab to reconnect");
  await until(() => second.out.includes("The tab they have open shows it now."), "the tab to count");
  assert.deepEqual(opened(), [address], "no second tab");
  again.close();
});

test("when no browser opens, the address is all they need", unix, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  const { env, opened } = fakeBrowser(project, 1);
  const { code, out } = await project.begin(["open", "-", "--wait", "1"], { input: firstSets(), env }).done;
  assert.equal(code, 3);
  assert.equal(opened().length, 1);
  assert.match(out, /No browser opened, so give them this address\./);
});

/* Telling the page */

test("an open tab hears about steps, lines and the end", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  const first = project.begin(["open", "-"], { input: firstSets() });
  const page = browser(await first.url());
  const tab = await page.tab();
  assert.deepEqual(await tab.hears("step"), ["step", { n: 1, ended: false }]);
  await page.post(1, { moved: "continue", kept: ["charts"] });
  await first.done;

  await project.ok(["say", "Writing down what I think you mean"]);
  await project.ok(["say", "Looking at 9 new pictures"]);
  const line = "Looking at 9 new pictures", told = await until(() => tab.heard.find(([event, data]) => event === "say" && data.text === line), "the second line");
  assert.deepEqual(told[1].said.map(({ text }) => text), ["Writing down what I think you mean", line], "the page can list what was done before");
  assert.ok(told[1].since <= told[1].said[0].at && told[1].said[0].at <= told[1].said[1].at, "the times count up from their answer");
  const late = await page.tab();
  assert.deepEqual(await late.hears("say"), ["say", told[1]], "a tab that was away hears it too");

  const second = project.begin(["open", "-"], { input: reading() });
  assert.match(await until(() => second.out.includes("Waiting") && second.out, "the second step"), /The tab they have open shows it now\./);
  await until(() => tab.heard.some(([event, data]) => event === "step" && data.n === 2), "the event for step 2");
  await project.ok(["start", "-", "--new"], { ...project.session().brief, needs: project.session().needs });
  assert.deepEqual(await tab.hears("end"), ["end", {}]);
  assert.match((await second.done).out, /was ended by another command/);
  const after = await page.tab();
  assert.equal((await after.hears("step"))[1].ended, true, "a tab that opens after the end can't wait for an agent");
  for (const one of [tab, late, after]) one.close();
});

test("the page learns whether an agent has the answer", wait, async t => {
  const { project, page, job } = await shown(t, { args: ["--wait", "1"] });
  assert.equal((await job.done).code, 3, "the agent stopped waiting");
  const tab = await page.tab();
  assert.deepEqual(await tab.hears("heard"), ["heard", { heard: false }]);
  await page.post(1, { moved: "continue", kept: ["charts"] });
  await sleep(700);
  assert.ok(!tab.heard.some(([event, data]) => event === "heard" && data.heard), "nobody has it yet");
  const step = await page.step();
  assert.deepEqual([step.waiting, step.heard], [true, false]);

  assert.equal(JSON.parse(await project.ok(["open"])).moved, "continue", "it gets the answer at once when they say so in the chat");
  await until(() => tab.heard.some(([event, data]) => event === "heard" && data.heard), "the news that an agent has it");
  assert.equal((await page.step()).heard, true);
  await page.post(1, { rev: 2, moved: "continue", kept: ["murals"] });
  await until(() => tab.heard.at(-1)[0] === "heard" && !tab.heard.at(-1)[1].heard, "a changed answer has to be picked up again");
  tab.close();
});

test("a tab doesn't hear its own choices back", wait, async t => {
  const { page } = await shown(t);
  const tab = await page.tab();
  await tab.hears("heard");
  assert.deepEqual(tab.heard.map(([event]) => event), ["step", "heard"], "what every tab hears first");
  await page.post(1, { rev: 1, kept: ["charts"] });
  await sleep(700);
  assert.equal(tab.heard.length, 2);
  tab.close();
});

test("a second tab hears that the step was answered in the first", wait, async t => {
  const { page, job } = await shown(t);
  const second = await page.tab();
  await second.hears("step");
  await page.post(1, { moved: "continue", kept: ["charts"] });
  await job.done;
  const steps = () => second.heard.filter(([event]) => event === "step");
  await until(() => steps().length > 1, "the answer");
  assert.deepEqual(steps()[1], ["step", { n: 1, ended: false }]);
  second.close();
});

test("a server that is slow to answer isn't replaced, and the answer still arrives", unix, async t => {
  const { project, job, address, page } = await shown(t);
  const file = join(project.sessionDir(), "server.json"), before = readFileSync(file, "utf8"), { pid } = JSON.parse(before);
  process.kill(pid, "SIGSTOP"); // as on a computer that is too busy to run it
  await sleep(6000);
  process.kill(pid, "SIGCONT");
  await until(async () => (await page.post(1, { moved: "continue", kept: ["charts"] })).status === 200, "the page to answer again");
  assert.deepEqual(answerOf(await job.done).kept.map(({ set }) => set), ["charts"]);
  assert.equal(readFileSync(file, "utf8"), before, "no second server");
  assert.equal(new URL(address).port, String(JSON.parse(before).port));
});

/* Stopping */

test("the server stops after a quiet hour, and soon after the session ends", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.ok(["open", "-", "--file"], firstSets());
  const alive = async address => browser(address).step().then(() => true, () => false);

  const quiet = await serve(project.sessionDir(), { idle: 600 });
  assert.ok(await alive(quiet.url));
  await sleep(1200);
  assert.equal(await alive(quiet.url), false);

  const ending = await serve(project.sessionDir(), { linger: 500 });
  assert.deepEqual([ending.port, ending.key], [quiet.port, quiet.key]);
  const path = join(project.sessionDir(), "session.json");
  writeFileSync(path, JSON.stringify({ ...project.session(), ended: "2026-01-01" }));
  await sleep(300);
  assert.ok(await alive(ending.url), "the last page can still be read for a moment");
  writeFileSync(path, JSON.stringify({ ...project.session(), ended: null }));
  await sleep(1200);
  assert.ok(await alive(ending.url), "they took back what ended it");
  writeFileSync(path, JSON.stringify({ ...project.session(), ended: "2026-01-01" }));
  await sleep(1200);
  assert.equal(await alive(ending.url), false);
  // The pid in this file is this test itself, so the cleanup must not find it.
  writeFileSync(join(project.sessionDir(), "server.json"), JSON.stringify({ ...project.serverOf(), pid: 2 ** 30 }));
});

test("in file mode the page has its data and no server address", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.ok(["open", "-", "--file"], firstSets());
  const html = readFileSync(join(project.sessionDir(), "page.html"), "utf8");
  assert.ok(!html.includes("__NONCE__") && !html.includes("__BOOT__") && !html.includes("127.0.0.1:"));
  assert.ok(renderPage({ mode: "file" }, "").includes('{"mode":"file"}'));
});
