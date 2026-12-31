/* The small server behind the page. It outlives the command that started it, and it only ever writes choices. */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readJson, withLock, writeJson } from "./common.mjs";
import { PROTOTYPE_POLICY, prototypeFile } from "./prototypes.mjs";
import { bootData, glance, saveChoices } from "./state.mjs";

const SCRIPT = fileURLToPath(new URL("../taste.mjs", import.meta.url));
const PAGE = fileURLToPath(new URL("../page.html", import.meta.url));
const HOST = "127.0.0.1";
const HOUR = 3_600_000;
const MINUTE = 60_000;
const LOOK_EVERY = 250;
const MAX_BODY = 1024 * 1024;
const TYPES = { ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif" };
const HEADERS = {
  "cache-control": "no-store",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};

/** The server can't run here, for example inside a sandbox. The page can still be a file. */
export class ServerBlocked extends Error {}

const serverFile = dir => join(dir, "server.json");
const addressOf = ({ port, key }) => `http://${HOST}:${port}/${key}/`;

/** page.html with this step's data in it. A picture's title or credit comes from a website, so it must never be able to end the script tag. */
export function renderPage(boot, nonce) {
  const data = JSON.stringify(boot).replace(/</g, "\\u003c");
  // The nonce goes in first, so text that looks like its placeholder can't pick it up.
  return readFileSync(PAGE, "utf8").replaceAll("__NONCE__", nonce).replace("__BOOT__", () => data);
}

/* The server itself */

/** Serves one session until it ends or nothing happens for an hour. Uses the last port and key again, so an open tab reconnects. */
export async function serve(dir, { idle = HOUR, linger = MINUTE } = {}) {
  const before = readJson(serverFile(dir), null);
  const key = before?.key ?? randomBytes(16).toString("hex");
  const tabs = new Set();
  let active = Date.now();
  let endedAt = null;
  let last = glance(dir);
  let port;

  const server = http.createServer((request, response) => {
    active = Date.now();
    answer(request, response).catch(error => {
      if (response.headersSent) response.destroy();
      else reply(response, 500, { ok: false, error: error.message });
    });
  });

  async function answer(request, response) {
    const hosts = [`${HOST}:${port}`, `localhost:${port}`];
    if (!hosts.includes(request.headers.host)) return refuse(response, 403);
    if (!URL.canParse(request.url, addressOf({ port, key }))) return refuse(response, 404);
    const { pathname, searchParams } = new URL(request.url, addressOf({ port, key }));
    const [, given, what, ...rest] = pathname.split("/");
    if (given !== key || what === undefined) return refuse(response, 404);

    if (request.method === "POST" && what === "choices" && !rest.length) {
      const { origin } = request.headers;
      if (origin !== undefined && !hosts.some(host => origin === `http://${host}`)) return refuse(response, 403);
      return takeChoices(request, response, Number(searchParams.get("n")));
    }
    if (request.method !== "GET") return refuse(response, 404);
    if (what === "img" && rest.length === 1) return sendPicture(response, rest[0]);
    if (what === "prototypes") return sendPrototype(response, rest);
    if (rest.length) return refuse(response, 404);
    if (what === "") return sendPage(response);
    if (what === "step") return sendStep(response, searchParams.get("n"));
    if (what === "events") return listen(request, response);
    if (what === "ping") return reply(response, 200, { tabs: tabs.size });
    return refuse(response, 404);
  }

  function sendPage(response) {
    const nonce = randomBytes(16).toString("base64");
    const policy = [
      "default-src 'none'", `script-src 'nonce-${nonce}'`, `style-src 'nonce-${nonce}'`, "img-src 'self'", "connect-src 'self'", "frame-src 'self'",
      "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
    ].join("; ");
    const html = renderPage(bootData(dir), nonce);
    response.writeHead(200, { ...HEADERS, "content-security-policy": policy, "content-type": "text/html; charset=utf-8" }).end(html);
  }

  function sendStep(response, n) {
    const boot = bootData(dir, n === null ? undefined : Number(n));
    return boot ? reply(response, 200, boot) : refuse(response, 404);
  }

  function sendPicture(response, name) {
    // The name is only compared, and the path comes from our own list, so no request can reach another file.
    const picture = Object.values(readJson(join(dir, "pictures.json"), {})).find(({ file }) => file === `img/${name}`);
    if (!picture) return refuse(response, 404);
    const bytes = readFileSync(join(dir, picture.file));
    response.writeHead(200, { ...HEADERS, "cache-control": "private, max-age=86400", "content-type": TYPES[extname(picture.file)] }).end(bytes);
  }

  function sendPrototype(response, path) {
    const found = prototypeFile(dir, path.map(decoded));
    if (!found) return refuse(response, 404);
    // The frame has no origin of its own, so without this it couldn't load its own typefaces.
    response.writeHead(200, { ...HEADERS, "access-control-allow-origin": "*", "content-security-policy": PROTOTYPE_POLICY, "content-type": found.type }).end(readFileSync(found.file));
  }

  async function takeChoices(request, response, n) {
    const body = await readBody(request);
    let choices;
    try {
      choices = JSON.parse(body);
    } catch {
      return reply(response, 400, { ok: false, error: "The choices aren't valid JSON." });
    }
    if (!Number.isInteger(choices?.rev) || choices.rev < 1) return reply(response, 400, { ok: false, error: "The choices need a rev, counting up from 1." });
    const rev = saveChoices(dir, n, choices);
    if (rev === null) return refuse(response, 404);
    return reply(response, 200, { ok: true, rev });
  }

  function listen(request, response) {
    response.writeHead(200, { ...HEADERS, "content-type": "text/event-stream" });
    response.write("retry: 1000\n\n");
    tabs.add(response);
    response.on("close", () => tabs.delete(response));
    // The step may have changed while this tab was away, so it always hears which one is current.
    tell([response], "step", { n: last.n, ended: Boolean(last.ended) });
    tell([response], "heard", { heard: last.heard });
    if (last.say) tell([response], "say", { text: last.say, said: last.said, since: last.since });
  }

  function look() {
    if (!existsSync(join(dir, "session.json"))) return close();
    const now = glance(dir);
    if (now.n !== last.n || now.answered !== last.answered) tell(tabs, "step", { n: now.n, ended: Boolean(now.ended) });
    if (now.heard !== last.heard) tell(tabs, "heard", { heard: now.heard });
    if (now.say && now.said.at(-1)?.at !== last.said.at(-1)?.at) tell(tabs, "say", { text: now.say, said: now.said, since: now.since });
    if (now.ended && !last.ended) tell(tabs, "end", {});
    endedAt = now.ended ? (endedAt ?? Date.now()) : null;
    last = now;
    if (Date.now() - active > idle || (endedAt && Date.now() - endedAt > linger)) close();
  }

  function close() {
    clearInterval(looking);
    server.close();
    server.closeAllConnections();
  }

  port = await bind(server, before?.port);
  writeJson(serverFile(dir), { port, key, pid: process.pid }, 0o600);
  const looking = setInterval(look, LOOK_EVERY);
  return { port, key, url: addressOf({ port, key }), close };
}

async function bind(server, wanted) {
  const listen = port =>
    new Promise((done, fail) => {
      server.once("error", fail);
      server.listen(port, HOST, () => {
        server.off("error", fail);
        done(server.address().port);
      });
    });
  if (!wanted) return listen(0);
  // Something else may have taken the old port while we were gone.
  return listen(wanted).catch(() => listen(0));
}

/** A broken escape in an address is a file that doesn't exist. */
function decoded(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return "";
  }
}
const refuse = (response, status) => void response.writeHead(status, HEADERS).end();
const reply = (response, status, data) => void response.writeHead(status, { ...HEADERS, "content-type": "application/json" }).end(JSON.stringify(data));
function tell(tabs, event, data) {
  for (const tab of tabs) tab.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error("The choices are too big to save.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/* Starting it, and finding it again */

/** Returns the session's server, and starts one if there is none: { port, url, tabs, again }. `again` means it is back where an open tab looks for it. */
export async function ensureServer(dir) {
  const running = await findServer(dir);
  if (running) return running;
  return withLock(dir, async () => {
    const started = await findServer(dir);
    if (started) return started;
    const before = readJson(serverFile(dir), null);
    await startHidden("launch", dir);
    const now = readJson(serverFile(dir));
    return { port: now.port, url: addressOf(now), tabs: 0, again: before?.port === now.port };
  });
}

async function findServer(dir) {
  const known = readJson(serverFile(dir), null);
  // On a busy computer a living server can take long to answer. Only a closed port, or a wrong answer, means that it is gone.
  for (let tries = 0; known && tries < 5; tries++) {
    const answer = await ping(known);
    if (!answer) return null;
    if (!answer.slow) return { port: known.port, url: addressOf(known), tabs: answer.tabs, again: false };
  }
  return null;
}

/** { tabs }, { slow } when nothing came back in time, or null when our server isn't the one answering there. */
export function ping({ port, key }) {
  return new Promise(done => {
    const request = http.get({ host: HOST, port, path: `/${key}/ping`, agent: false, timeout: 2000 }, response => {
      let text = "";
      response.setEncoding("utf8");
      response.on("data", chunk => (text += chunk));
      response.on("error", () => done(null));
      response.on("end", () => done(response.statusCode === 200 ? tabsIn(text) : null));
    });
    request.on("timeout", () => {
      done({ slow: true });
      request.destroy();
    });
    request.on("error", () => done(null));
  });
}

/** Another program may have our old port now, and it can answer with anything. */
function tabsIn(text) {
  try {
    const answer = JSON.parse(text);
    return Number.isInteger(answer?.tabs) ? { tabs: answer.tabs } : null;
  } catch {
    return null;
  }
}

/** Starts one of the two hidden commands, and resolves once it says that the server is up. */
function startHidden(command, dir) {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [SCRIPT, command, dir], {
      cwd: tmpdir(),
      detached: true,
      windowsHide: true,
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    const settle = error => {
      clearTimeout(slow);
      child.removeAllListeners();
      if (child.connected) child.disconnect();
      child.unref();
      if (error) fail(new ServerBlocked(error));
      else done();
    };
    const slow = setTimeout(() => settle("it took too long to start"), 10_000);
    child.once("message", ({ error }) => settle(error));
    child.once("error", error => settle(error.message));
    child.once("exit", code => settle(`it stopped at once with code ${code}`));
  });
}

/**
 * `launch` starts `serve` and ends. The server is then nobody's child, so an agent that stops `open`
 * with everything under it doesn't stop the server too.
 */
export async function runHidden(command, dir) {
  let problem = null;
  try {
    await (command === "launch" ? startHidden("serve", dir) : serve(dir));
  } catch (error) {
    problem = error.message;
  }
  // The command that asked may be gone by now, and that must not stop the server. So the callback ignores a failed send.
  process.send({ error: problem }, () => process.connected && process.disconnect());
}

/** Resolves to whether a browser seems to have opened. */
export function openBrowser(url) {
  const [command, ...args] = { darwin: ["open", url], win32: ["cmd", "/c", "start", "", url] }[process.platform] ?? ["xdg-open", url];
  return new Promise(done => {
    const child = spawn(command, args, { stdio: "ignore", windowsHide: true });
    // Some openers keep running for as long as the browser does.
    const running = setTimeout(() => settle(true), 3000);
    const settle = opened => {
      clearTimeout(running);
      child.removeAllListeners();
      child.unref();
      done(opened);
    };
    child.once("error", () => settle(false));
    child.once("exit", code => settle(code === 0));
  });
}
