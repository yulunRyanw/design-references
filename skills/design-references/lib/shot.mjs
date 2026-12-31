/* Pictures of live websites, taken with the browser that is already on this computer. */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { Refusal, listed, slug } from "./common.mjs";
import { bareHost, checkByName, cleaned, encoded, isWebAddress } from "./pictures.mjs";
import { proxyFor } from "./proxy.mjs";

const MOST = 8;
const MOST_SCREENS = 4;
const AT_ONCE = 4;
const TIMEOUT = 35_000;
const DRAWN = 1000;
/** Many pages fade in, so the picture is taken a little after the page says it is ready. */
const SETTLE = 1800;
const AFTER_SCROLL = 900;
const CLOSING = 3000;
/** One flat color makes a file of about 8 KB, and a few words 20 KB. That is mostly a page that is still on its way, so it gets a second chance. */
const EMPTY = 20_000;
const EMPTY_AGAIN = 5000;
/** How long to wait for a page to load, and then for its letters and pictures. Some never finish, and are complete long before. */
const PATIENCE = 8;
const MOST_PATIENCE = 40;
/** What someone would notice was missing. A page can go on asking for other things forever. */
const SEEN = new Set(["Font", "Image", "Stylesheet"]);
const QUIET = 500;
const SIZES = { computer: { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, phone: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true } };
/** Pages that ask whether you are a person. They are never answered, only left. */
const CHECKPOINT = /just a moment|attention required|verify(ing)? (that )?you are (a )?human|are you a robot|access denied|security check/i;

/* The browser */

function browsers({ platform, env } = process) {
  if (platform === "darwin") return ["Google Chrome", "Microsoft Edge", "Brave Browser", "Chromium"].map(name => `/Applications/${name}.app/Contents/MacOS/${name}`);
  if (platform === "win32") {
    const folders = [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter(Boolean);
    return ["Google\\Chrome\\Application\\chrome.exe", "Microsoft\\Edge\\Application\\msedge.exe", "BraveSoftware\\Brave-Browser\\Application\\brave.exe"].flatMap(path => folders.map(folder => join(folder, path)));
  }
  const names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"];
  return names.flatMap(name => (env.PATH ?? "").split(delimiter).map(folder => join(folder, name)));
}

function findBrowser() {
  const path = process.env.CHROME_PATH || browsers().find(existsSync);
  if (path && existsSync(path)) return path;
  throw new Refusal(
    `${process.env.CHROME_PATH ? `There is no browser at ${path}` : "There is no Chrome, Edge, Brave or Chromium here"}, so the script can't take pictures of websites.`,
    "Take the screenshots with your own browser tool and pass them to `fetch` as file, with the page as source. Don't install a browser.",
  );
}

/** Starts the browser without a window, with an empty profile that is gone afterwards, and talks to it over a pipe, so nothing listens on the network. */
async function withBrowser(work) {
  const path = findBrowser();
  const profile = mkdtempSync(join(tmpdir(), "design-references-browser-"));
  const proxy = proxyFor(new URL("https://example.com"));
  const child = spawn(path, [
    "--headless=new", "--remote-debugging-pipe", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions",
    "--disable-background-networking", "--disable-sync", "--mute-audio", "--hide-scrollbars", ...(proxy ? [`--proxy-server=${proxy.protocol}//${proxy.host}`] : []), "about:blank",
  ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const [, , , input, output] = child.stdio;
  const waiting = new Map(), listeners = new Set();
  const gone = new Promise(done => child.on("error", done).on("exit", done));
  const stop = () => {
    for (const { fail } of waiting.values()) fail(new Refusal("The browser stopped.", "Try once more. If it stops again, your sandbox may not allow it. Take the screenshots with your own browser tool."));
    waiting.clear();
  };
  gone.then(stop);
  input.on("error", stop);
  let rest = "", last = 0;
  output.setEncoding("utf8").on("data", chunk => {
    const parts = (rest + chunk).split("\0");
    rest = parts.pop();
    for (const message of parts.map(part => JSON.parse(part))) {
      if (!message.id) listeners.forEach(listen => listen(message));
      const asked = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) asked?.fail(new Error(message.error.message));
      else asked?.done(message.result);
    }
  });
  const send = (method, params = {}, sessionId) => new Promise((done, fail) => {
    if (child.exitCode !== null || child.signalCode) return fail(new Refusal("The browser stopped."));
    waiting.set(++last, { done, fail });
    input.write(`${JSON.stringify({ id: last, method, params, sessionId })}\0`);
  });
  let before = Promise.resolve();
  /** Pages load side by side, and what only one can do at a time waits here. */
  const inTurn = act => {
    const now = before.then(act);
    before = now.catch(() => {});
    return now;
  };
  try {
    return await work({ send, inTurn, listen: listener => (listeners.add(listener), () => listeners.delete(listener)) });
  } finally {
    // Asked to close, it stops its helpers too. Killed, they go on writing to the profile for a moment.
    send("Browser.close").catch(() => {});
    await Promise.race([gone, pause(CLOSING, null, { ref: false })]);
    child.kill("SIGKILL");
    await gone;
    await emptied(profile);
  }
}

/** The pictures are taken by now, so a folder that can't be removed yet is no reason to lose them. */
async function emptied(folder) {
  for (let n = 0; n < 10; n++) {
    try {
      return rmSync(folder, { recursive: true, force: true });
    } catch {
      await pause(200);
    }
  }
}

/* One website */

async function photograph({ send, listen, inTurn }, address, { screens, phone, wait, folder, id, errors }) {
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const tab = (method, params) => send(method, params, sessionId);
  let status = 0, ready;
  const coming = new Set();
  const loaded = new Promise(done => (ready = done));
  const stop = listen(({ method, params, sessionId: from }) => {
    if (from !== sessionId) return;
    if (method === "Page.loadEventFired") ready();
    if (method === "Runtime.exceptionThrown") errors?.set(address, [...(errors.get(address) ?? []), (params.exceptionDetails.exception?.description ?? params.exceptionDetails.text).split("\n")[0]]);
    if (method === "Page.javascriptDialogOpening") tab("Page.handleJavaScriptDialog", { accept: false }).catch(() => {});
    if (method === "Network.requestWillBeSent" && SEEN.has(params.type)) coming.add(params.requestId);
    if (method === "Network.loadingFinished" || method === "Network.loadingFailed") coming.delete(params.requestId);
    if (method === "Network.responseReceived" && params.type === "Document" && params.frameId === targetId) status = params.response.status;
  });
  const read = async expression => (await tab("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
  const drawn = async () => {
    const end = Date.now() + wait * 1000;
    for (let quiet = 0; quiet < QUIET && Date.now() < end; quiet = coming.size ? 0 : quiet + 100) await pause(100);
  };
  try {
    await Promise.all([
      tab("Page.enable"),
      tab("Network.enable"),
      // Only our own prototypes are asked for their errors.
      ...(errors ? [tab("Runtime.enable")] : []),
      // Every page counts as the one in front, so none of them stops drawing while another has its picture taken.
      tab("Emulation.setFocusEmulationEnabled", { enabled: true }),
      tab("Emulation.setDeviceMetricsOverride", SIZES[phone ? "phone" : "computer"]),
      // Otherwise the same website looks different on a computer that is set to dark.
      tab("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] }),
    ]);
    if (phone) await tab("Emulation.setTouchEmulationEnabled", { enabled: true });
    const { errorText } = await tab("Page.navigate", { url: address });
    if (errorText) throw new Refusal(`couldn't be reached (${errorText.replace("net::ERR_", "").toLowerCase().replaceAll("_", " ")}).`);
    await Promise.race([loaded, pause(wait * 1000, null, { ref: false })]);
    await drawn();
    await pause(SETTLE);
    const { title, at, height, text } = await read("({ title: document.title, at: location.href, height: document.documentElement.scrollHeight, text: document.body?.innerText.trim().slice(0, 300) ?? '' })");
    if (CHECKPOINT.test(title) || CHECKPOINT.test(text) || [401, 403, 429].includes(status)) throw new Refusal("doesn't let programs in. Leave it, and don't work around it.");
    if (status >= 400) throw new Refusal(`answered ${status}, so there is no such page. Use an address you saw, not one you remember.`);
    await checkAddress(at, address);
    const shots = [];
    const { height: step } = SIZES[phone ? "phone" : "computer"];
    for (let n = 0; n < screens && (n === 0 || n * step < height - step / 4); n++) {
      if (n) {
        await read(`scrollTo({ top: ${n * step}, behavior: "instant" })`);
        await pause(AFTER_SCROLL);
        await drawn();
      }
      // The browser draws only the page in front properly. Two pictures at once, and one of them can show its page four times over.
      const take = () => inTurn(async () => {
        await tab("Page.bringToFront");
        // A page that was behind another may never draw again by itself, so this can't wait for it without a limit.
        await read(`Promise.race([new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))), new Promise(done => setTimeout(done, ${DRAWN}))])`);
        return Buffer.from((await tab("Page.captureScreenshot", { format: "jpeg", quality: 88 })).data, "base64");
      });
      let picture = await take();
      if (picture.length < EMPTY) {
        await pause(EMPTY_AGAIN);
        picture = await take();
      }
      const name = [id, phone && "phone", n && n + 1].filter(Boolean).join("-");
      const file = join(folder, `${name}.jpg`);
      writeFileSync(file, picture);
      shots.push({ id: name, file, source: encoded(at), title: cleaned([title, n && `screen ${n + 1}`].filter(Boolean).join(", ")), credit: new URL(at).hostname.replace(/^www\./, "") });
    }
    return shots;
  } finally {
    stop();
    await send("Target.closeTarget", { targetId }).catch(() => {});
  }
}

const isThisComputer = host => /^(localhost|.+\.localhost|127\.[\d.]+|::1)$/i.test(host);
/** The person's own build runs on this computer. Everything else private stays out of reach, also when a website sends the browser there. */
async function checkAddress(address, asked = address) {
  const host = bareHost(new URL(address));
  if (!(isThisComputer(host) && isThisComputer(bareHost(new URL(asked))))) await checkByName(host);
}

/** Takes a picture of the first screen of each website, or of the first few. What comes back can go into `fetch` as it is. */
export async function shot(addresses, { screens = 1, phone = false, wait = PATIENCE, errors } = {}) {
  const wanted = [...new Set(addresses.map(address => address.trim()).filter(Boolean))].map(address => (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(address) ? `https://${address}` : address));
  if (!wanted.length) throw new Refusal("Give the address of a website: shot https://example.org");
  if (wanted.length > MOST) throw new Refusal(`That is ${wanted.length} at once. Give at most ${MOST}.`);
  const wrong = wanted.filter(address => !isWebAddress(address));
  if (wrong.length) throw new Refusal(`${listed(wrong)} ${wrong.length === 1 ? "isn't an address" : "aren't addresses"} of a website. They start with https://.`);
  if (!Number.isInteger(screens) || screens < 1 || screens > MOST_SCREENS) throw new Refusal(`--screens can be 1 to ${MOST_SCREENS}.`);
  if (!(wait >= 1 && wait <= MOST_PATIENCE)) throw new Refusal(`--wait can be 1 to ${MOST_PATIENCE} seconds.`);

  const folder = mkdtempSync(join(tmpdir(), "design-references-"));
  const used = new Set();
  const jobs = wanted.map(address => {
    const { hostname, pathname } = new URL(address);
    const base = slug(`${hostname.replace(/^www\./, "")} ${pathname}`) || "site";
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return { address, id };
  });
  const results = new Map();
  await withBrowser(async browser => {
    const queue = jobs.values();
    const worker = async () => {
      for (const { address, id } of queue) {
        const late = new AbortController();
        const limit = TIMEOUT + 2 * (wait - PATIENCE) * 1000 + (screens - 1) * (wait * 1000 + AFTER_SCROLL);
        try {
          await checkAddress(address);
          results.set(address, await Promise.race([
            photograph(browser, address, { screens, phone, wait, folder, id, errors }),
            pause(limit, null, { signal: late.signal }).then(() => Promise.reject(new Refusal(`took longer than ${Math.round(limit / 1000)} seconds.`))),
          ]));
        } catch (error) {
          if (!(error instanceof Refusal)) throw error;
          results.set(address, error.message);
        } finally {
          late.abort();
        }
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
  });
  const all = wanted.map(address => ({ address, result: results.get(address) }));
  return { pictures: all.flatMap(({ result }) => (Array.isArray(result) ? result : [])), failed: all.filter(({ result }) => !Array.isArray(result)).map(({ address, result }) => (result.startsWith(bareHost(new URL(address))) ? result : `${new URL(address).hostname} ${result}`)) };
}

export function shotText({ pictures, failed }) {
  if (!pictures.length) return { text: [...failed, "next: Take another website."].join("\n"), exit: 1 };
  return [
    '{ "pictures": [',
    pictures.map(picture => `  ${JSON.stringify(picture)}`).join(",\n"),
    "] }",
    ...failed,
    "next: Open every picture. If one is still loading, take it again by itself with `--wait 25`. Drop one with a cookie notice over what you wanted. Then run `fetch` with the rest.",
  ].join("\n");
}
