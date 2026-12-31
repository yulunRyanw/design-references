/* `shot` with a real browser, on websites that run on this computer. Skipped when there is no browser. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import http from "node:http";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { shot } from "../skills/design-references/lib/shot.mjs";
import { readPicture } from "../skills/design-references/lib/pictures.mjs";
import { makeProject } from "./session.helpers.mjs";

const tall = () => `${drawn}<title>Tide &amp; time</title><meta name="viewport" content="width=device-width"><body style="margin:0"><h1>Tide</h1><div style="height:1500px"></div><p>The end`;
/** Enough on the page that it doesn't look empty, which would get it a second, later picture. */
const drawn = `<style>body{background:repeating-linear-gradient(40deg,#fff 0 3px,#357 3px 5px)}</style>`;
const pages = {
  "/": [200, tall()],
  "/missing": [404, "<title>Not here</title>"],
  "/closed": [403, "<title>No</title>"],
  "/robots": [200, "<title>Just a moment...</title>"],
  "/talks": [200, `${drawn}<title>Talks</title><script>alert("hello")</script><p>After the message`],
  "/late": [200, `${drawn}<title>Late</title><script>onload = () => (document.body.style.backgroundImage = "url(/late.svg)")</script><p>Wait for it`],
  "/dark": [200, `${drawn}<style>@media(prefers-color-scheme:dark){body{display:none}}</style><title>Light</title>`],
};
let lateAt;
const server = http.createServer((req, res) => {
  if (req.url === "/slow") return res.writeHead(200, { "content-type": "text/html" }).write(`${drawn}<title>Slow</title><p>Here already<img src="/never">`), res.end();
  if (req.url === "/never") return;
  if (req.url === "/late.svg") return setTimeout(() => {
    lateAt = Date.now();
    res.writeHead(200, { "content-type": "image/svg+xml" }).end(`<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>`);
  }, 5000);
  const [status, html] = pages[req.url] ?? [404, ""];
  res.writeHead(status, { "content-type": "text/html" }).end(html);
});
let site;
before(async () => {
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  site = `http://localhost:${server.address().port}`;
});
after(async () => {
  server.closeAllConnections();
  await new Promise(done => server.close(done));
});

const noBrowser = await shot(["http://localhost:1/"]).then(() => false, error => (/There is no/.test(error.message) ? "no browser here" : false));
const options = { skip: noBrowser, timeout: 90_000 };
/** A project with its own temporary folder, so what is left behind can be counted. */
const withFolder = t => {
  const folder = join(makeProject(t).base, "tmp");
  mkdirSync(folder);
  return { folder, ...makeProject(t, { TMPDIR: folder, TEMP: folder, TMP: folder }) };
};
const picturesFrom = out => JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("] }") + 3)).pictures;

test("takes pictures of the person's own build that `fetch` can use, and leaves no browser files behind", options, async t => {
  const project = withFolder(t);
  const { code, out, err } = await project.run(["shot", site, "--screens", "3"]);
  assert.equal(code, 0, err);
  const pictures = picturesFrom(out);
  assert.deepEqual(pictures.map(({ title }) => title), ["Tide & time", "Tide & time, screen 2"], "it stops where the page ends");
  for (const { file } of pictures) assert.deepEqual([readPicture(readFileSync(file)).w, readPicture(readFileSync(file)).h], [1440, 900]);
  assert.match(out, /Open every picture/);
  assert.deepEqual(readdirSync(project.folder).filter(name => name.includes("browser")), []);
  assert.ok(pictures.every(({ file, source, credit }) => existsSync(file) && source === `${site}/` && credit === "localhost"));
});

test("shows a website the way a phone does, and always in light", options, async () => {
  const { pictures: [phone] } = await shot([site], { phone: true });
  assert.match(phone.id, /-phone$/);
  assert.deepEqual([readPicture(readFileSync(phone.file)).w, readPicture(readFileSync(phone.file)).h], [780, 1688]);
  const { pictures: [light] } = await shot([`${site}/dark`]);
  const { pictures: [plain] } = await shot([`${site}/talks`]);
  assert.ok(light && plain, "a message box on the page doesn't stop it");
});

test("waits for a picture that is only asked for after the page has loaded", options, async () => {
  const { pictures: [late] } = await shot([`${site}/late`]);
  assert.ok(lateAt && statSync(late.file).mtimeMs > lateAt);
  await assert.rejects(shot([site], { wait: 90 }), /--wait can be 1 to 40 seconds/);
});

test("says what is wrong with each website, and still brings the others", options, async () => {
  const { pictures, failed } = await shot([`${site}/slow`, `${site}/missing`, `${site}/closed`, `${site}/robots`, "http://localhost:1/"]);
  assert.deepEqual(pictures.map(({ title }) => title), ["Slow"], "a page that never finishes loading is photographed anyway");
  assert.equal(failed.length, 4);
  assert.match(failed[0], /answered 404, so there is no such page\. Use an address you saw/);
  for (const text of failed.slice(1, 3)) assert.match(text, /doesn't let programs in\. Leave it, and don't work around it/);
  assert.match(failed[3], /couldn't be reached/);
});

test("refuses private addresses, too many at once and what isn't a website", options, async () => {
  const { failed } = await shot(["http://192.168.1.1/", "http://10.0.0.8/admin"]);
  assert.equal(failed.length, 2);
  await assert.rejects(shot([]), /Give the address/);
  await assert.rejects(shot(Array.from({ length: 9 }, (_, n) => `https://example.org/${n}`)), /at most 8/);
  await assert.rejects(shot(["file:///etc/hosts"]), /isn't an address/);
  await assert.rejects(shot(["https://example.org"], { screens: 9 }), /1 to 4/);
});

test("without a browser it says to use their own tool", async t => {
  const { code, err } = await makeProject(t, { CHROME_PATH: "/nowhere/chrome" }).run(["shot", "https://example.org"]);
  assert.equal(code, 1);
  assert.match(err, /There is no browser at \/nowhere\/chrome/);
  assert.match(err, /your own browser tool/);
});
