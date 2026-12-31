/* A temporary project, the real command line, and a stand-in for the browser. Everything here is made up. */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

export const SKILL = fileURLToPath(new URL("../skills/design-references/", import.meta.url));
const SCRIPT = join(SKILL, "taste.mjs");
export const sleep = ms => new Promise(done => setTimeout(done, ms));

export async function until(check, what = "it", ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) {
    const value = await check();
    if (value) return value;
  }
  throw new Error(`Waited too long for ${what}.`);
}

export function png(w = 800, h = 600, shade = 128) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    // The checksum stays empty, because the script never looks at it and nobody looks at these pictures.
    return Buffer.concat([size, body, Buffer.alloc(4)]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 0, 0, 0, 0], 8);
  const rows = Buffer.alloc((w + 1) * h, shade);
  for (let y = 0; y < h; y++) rows[y * (w + 1)] = 0;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

/** A project in a temporary folder, removed after the test together with any server it started. */
export function makeProject(t, env = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "taste-test-")));
  const root = join(base, "tide");
  mkdirSync(root);
  const environment = { ...process.env, TASTE_HOME: join(base, "home"), TASTE_NO_BROWSER: "1", ...env };
  // This test runner's own setting would make a child process report to it.
  delete environment.NODE_TEST_CONTEXT;
  const running = new Set();

  const begin = (args, { input, group = false, env = {} } = {}) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { cwd: root, env: { ...environment, ...env }, detached: group });
    const job = { child, out: "", err: "" };
    child.stdout.on("data", data => (job.out += data));
    child.stderr.on("data", data => (job.err += data));
    child.stdin.end(input === undefined ? "" : JSON.stringify(input));
    job.done = new Promise(done => child.on("close", (code, signal) => {
      running.delete(child);
      done({ code, signal, out: job.out, err: job.err });
    }));
    job.url = () => until(() => job.out.match(/http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\//g)?.at(-1), "the address");
    running.add(child);
    return job;
  };
  const run = (args, input) => begin(args, { input }).done;
  const ok = async (args, input) => {
    const { code, out, err } = await run(args, input);
    if (code !== 0) throw new Error(`${args.join(" ")} ended with ${code}:\n${err}${out}`);
    return out;
  };

  const sessionDir = (n = 1) => join(root, ".taste", `session-${String(n).padStart(3, "0")}`);
  const read = (path, n) => JSON.parse(readFileSync(join(sessionDir(n), path), "utf8"));
  const serverOf = n => (existsSync(join(sessionDir(n), "server.json")) ? read("server.json", n) : null);
  const killServer = async n => {
    const { pid } = serverOf(n);
    stop(pid, "SIGKILL");
    await until(() => !isAlive(pid), "the server to stop");
  };

  t.after(async () => {
    const pids = [...running].map(({ pid }) => pid);
    for (const child of running) child.kill("SIGKILL");
    const store = join(root, ".taste");
    const folders = existsSync(store) ? readdirSync(store).filter(name => name.startsWith("session-")) : [];
    for (const name of folders) {
      const server = serverOf(Number(name.slice(8)));
      if (server) stop(server.pid, "SIGKILL"), pids.push(server.pid);
    }
    // Windows keeps a folder until the last program working in it is gone, and a moment longer.
    await until(() => !pids.some(pid => pid && isAlive(pid)), "everything to stop");
    for (let tries = 1; ; tries++) {
      try {
        return rmSync(base, { recursive: true, force: true });
      } catch (error) {
        if (tries === 50) throw error;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    }
  });

  const project = {
    base, root, home: environment.TASTE_HOME, begin, run, ok, sessionDir, read, serverOf, killServer,
    session: n => read("session.json", n),
    /** The number of the newest session. */
    last: () => readdirSync(join(root, ".taste")).filter(name => name.startsWith("session-")).length,
    write(name, content) {
      const path = join(root, name);
      writeFileSync(path, typeof content === "string" || Buffer.isBuffer(content) ? content : JSON.stringify(content));
      return path;
    },
    /** Starts a session and fetches these pictures from local files. */
    async ready(ids, change = {}) {
      await ok(["start", "-"], { ...brief, ...change });
      await project.fetch(ids);
    },
    async fetch(ids) {
      const pictures = ids.map((id, index) => ({ id, file: project.write(`${id}.png`, png(600 + index, 500, index)), title: id, credit: "Made for a test" }));
      return ok(["fetch", "-"], { pictures });
    },
    /** Shows a step, answers it the way the page would, and returns what `open` printed. */
    async answer(args, choices, input) {
      const job = begin(["open", ...args], { input });
      const page = browser(await job.url());
      const { n } = await page.step();
      await page.post(n, choices);
      return answerOf(await job.done);
    },
    /** What the person said in the chat, and what `choices` printed for it. */
    chat: async (input, ...args) => answerOf(await run(["choices", "-", ...args], input)),
    /** The page of a session whose server is already running. */
    page: n => browser(`http://127.0.0.1:${serverOf(n).port}/${serverOf(n).key}/`),
  };
  return project;
}

export function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
function stop(pid, signal) {
  if (isAlive(pid)) process.kill(pid, signal);
}

/** The JSON that `open` and `choices` print, after the lines about the address. */
export function answerOf({ code, out, err }) {
  const start = out.search(/^\{/m);
  if (code !== 0 || start < 0) throw new Error(`No answer, exit code ${code}:\n${out}${err}`);
  return JSON.parse(out.slice(start));
}

/* The page, as far as the server can tell */

export function browser(address) {
  const url = new URL(address);
  const ask = (path, { method = "GET", headers = {}, body } = {}) =>
    new Promise((done, fail) => {
      const request = http.request({ host: "127.0.0.1", port: url.port, path, method, headers, agent: false }, response => {
        const chunks = [];
        response.on("data", chunk => chunks.push(chunk));
        response.on("end", () => done({ status: response.statusCode, headers: response.headers, bytes: Buffer.concat(chunks), text: Buffer.concat(chunks).toString() }));
      });
      request.on("error", fail);
      request.end(body);
    });
  return {
    ask,
    path: url.pathname,
    page: async () => JSON.parse((await ask(url.pathname)).text.match(/<script id="boot"[^>]*>(.*?)<\/script>/s)[1]),
    step: async n => JSON.parse((await ask(`${url.pathname}step${n === undefined ? "" : `?n=${n}`}`)).text),
    async post(n, choices, headers = { origin: url.origin }) {
      const { status, text } = await ask(`${url.pathname}choices?n=${n}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ rev: 1, ...choices }) });
      return { status, ...(text && JSON.parse(text)) };
    },
    /** An open tab. `heard` fills up with [event, data] pairs. */
    async tab() {
      const heard = [];
      const request = http.get({ host: "127.0.0.1", port: url.port, path: `${url.pathname}events`, agent: false });
      const tab = { heard, closed: false, close: () => request.destroy(), hears: name => until(() => heard.find(([event]) => event === name), `the event ${name}`) };
      request.on("error", () => (tab.closed = true));
      await new Promise((done, fail) => {
        request.on("error", fail);
        request.on("response", response => {
          response.on("data", data => {
            for (const [, event, json] of data.toString().matchAll(/event: (\w+)\ndata: (.*)\n\n/g)) heard.push([event, JSON.parse(json)]);
          });
          response.on("close", () => (tab.closed = true));
          response.on("error", () => (tab.closed = true));
          done();
        });
      });
      return tab;
    },
  };
}

/* What an agent would send */

export const brief = {
  words: "something to check the tide before I swim. blunt, like someone who knows the water",
  title: "A blunt tide app that knows the water",
  work: "illustration",
  subject: "tide app",
  needs: [
    { id: "first", name: "What comes first", ask: "The time, the height or the water itself" },
    { id: "type", name: "Numbers", ask: "What kind of figures, because most of the screen is figures" },
    { id: "color", name: "Color", ask: "Whether the water is colored, or only the part that changes" },
    { id: "drawing", name: "How it's drawn", ask: "Flat, photographed, engraved or 3D" },
  ],
};

let made = 0;
const reasons = n => Array.from({ length: n }, () => `Mark ${++made} sits near the left edge`);
/** The same reasons, each about something else, as an agent writes them. */
const byAspect = (...aspects) => Object.fromEntries(aspects.map((aspect, index) => [aspect, reasons(aspects.length)[index]]));
export const picture = (id, more = {}) => ({
  id, shows: `A test picture called ${id}`, reasons: byAspect("amount", "light", "material"), guess: "amount", ...more,
});
export const set = (id, pictures, more = {}) => ({
  id, name: `Set ${id}`, about: `What ${id} is about`, from: "search", settles: ["first", "type", "color", "drawing"], reasons: byAspect("amount", "layout", "feeling"), guess: "feeling", pictures: pictures.map(id => picture(id)), ...more,
});
/** A first round with three sets: `charts` (c1, c2), `dials` (d1, d2) and `murals` (m1, m2). */
export const FIRST = ["c1", "c2", "d1", "d2", "m1", "m2"];
export const firstSets = (more = {}) => ({
  step: "sets", sets: [set("charts", ["c1", "c2"]), set("dials", ["d1", "d2"]), set("murals", ["m1", "m2"], { from: "longshot" })], ...more,
});
/** One reading with two lines. r1 and r2 test l1, r3 and r4 test l2. */
export const READING = ["r1", "r2", "r3", "r4"];
export const reading = (more = {}) => ({
  step: "reading",
  readings: [{
    id: "a",
    lines: [
      { id: "l1", text: "Small numbers sit straight on the water", from: "charts", picture: "c1", settles: "type" },
      { id: "l2", text: "One strong color for the thing that matters", from: "charts", picture: "c2", settles: "color" },
    ],
    pictures: [picture("r1", { tests: "l1" }), picture("r2", { tests: "l1" }), picture("r3", { tests: "l2" }), picture("r4", { tests: "l2" })],
  }],
  ...more,
});
export const gaps = (need, ids) => ({ step: "gaps", gaps: [{ need, name: `About ${need}`, shares: reasons(2), pictures: ids.map(id => picture(id)) }] });
