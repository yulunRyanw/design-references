import { createHash } from "node:crypto";
import dns from "node:dns";
import { readFile, stat } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { join, resolve } from "node:path";
import tls from "node:tls";
import { ID, Refusal, VERSION, isObject, listed, readJson, withLock, writeJson, writeText } from "./common.mjs";
import { openTunnel, proxyFor, throughProxy } from "./proxy.mjs";

const AT_ONCE = 6;
const TIMEOUT = 20_000;
const MAX_REDIRECTS = 5;
const MAX_MB = 25;
const MAX_BYTES = MAX_MB * 1024 * 1024;
const SMALL = 500;
// AVIF comes last, because many agents can't open it.
const PICTURE = "image/jpeg, image/png, image/webp, image/gif, image/avif;q=0.5, */*;q=0.1";
const MAX_LABEL = 200;
const TOO_BIG = `It is over ${MAX_MB} MB. Find a smaller version of it.`;

/** Downloads or copies pictures into a session. One picture that fails never stops the others. */
export async function fetchPictures(input, { dir, round, cwd = process.cwd(), timeout = TIMEOUT }) {
  const registry = join(dir, "pictures.json");
  const known = readJson(registry, {});
  const wanted = checkInput(input, known, cwd);
  const skipped = wanted.filter(({ id }) => Object.hasOwn(known, id)).map(({ id }) => id);
  const problems = new Map();

  // Every worker takes from the same iterator, so each picture is fetched once.
  const queue = wanted.filter(({ id }) => !skipped.includes(id)).values();
  const work = async () => {
    for (const picture of queue) {
      try {
        const bytes = picture.isLocal ? await readLocal(picture.from) : await download(picture.from, { timeout });
        await register(picture, bytes, { dir, registry, round });
      } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        problems.set(picture.id, error.message);
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));

  const pictures = readJson(registry, {});
  const present = wanted.map(({ id }) => id).filter(id => !problems.has(id));
  return {
    saved: present.filter(id => !skipped.includes(id)).map(id => ({ id, path: resolve(dir, pictures[id].file), w: pictures[id].w, h: pictures[id].h })),
    skipped,
    failed: wanted.filter(({ id }) => problems.has(id)).map(({ id }) => ({ id, why: problems.get(id) })),
    warnings: [smallPictures(pictures, present), ...samePictures(pictures, present), onePlace(pictures, round)].filter(Boolean),
  };
}

/* What the agent sent */

function checkInput(input, known, cwd) {
  if (!Array.isArray(input?.pictures) || !input.pictures.length) {
    throw new Refusal('The file needs a list of pictures: { "pictures": [ { "id": "…", "url": "…", "source": "…" } ] }.');
  }
  const problems = [];
  const seen = new Set();
  const wanted = input.pictures.map((item, index) => {
    const at = `pictures[${index}]`;
    if (!isObject(item)) {
      problems.push(`${at} must be an object with an id, and a url or a file.`);
      return null;
    }
    const { id, url, file, title = "", source = "", credit = "" } = item;
    const isLocal = url === undefined;
    const from = isLocal && typeof file === "string" ? resolve(cwd, file) : url;

    if (typeof id !== "string" || !ID.test(id)) problems.push(`${at}.id must be 1 to 61 small letters, digits and dashes, and start with a letter or digit.`);
    else if (seen.has(id)) problems.push(`${at}.id "${id}" is used twice in this file. Give each picture its own id.`);
    else if (Object.hasOwn(known, id) && known[id].from !== from) problems.push(`${at}.id ${takenId(id, known[id].from)}`);
    seen.add(id);

    if (url !== undefined && file !== undefined) problems.push(`${at} has both url and file. Give only one.`);
    else if (url === undefined && file === undefined) problems.push(`${at} needs a url (the address of the picture itself) or a file (a picture on this computer).`);
    else if (isLocal && (typeof file !== "string" || !file)) problems.push(`${at}.file must be the path of a picture on this computer.`);
    else if (!isLocal && !isWebAddress(url)) problems.push(`${at}.url must be a full http or https address, without a password in it. For a picture on this computer, use file.`);

    if (source === "" && !isLocal) problems.push(`${at}.source is missing. Give the address of the page the picture was on.`);
    else if (source !== "" && !isWebAddress(source)) problems.push(`${at}.source must be the full http or https address of the page the picture was on.`);
    for (const [name, value] of Object.entries({ title, credit })) {
      if (typeof value !== "string") problems.push(`${at}.${name} must be text.`);
    }
    return { id, isLocal, from, title: cleaned(title), source: encoded(source), credit: cleaned(credit) };
  });
  if (problems.length) throw new Refusal(problems);
  return wanted;
}

/** Titles, credits and addresses come from web pages and end up in DIRECTION.md, which later agents read. So none of them can hide text there or start a line. */
export const cleaned = text => String(text).replace(/\p{Cf}/gu, "").replace(/<[^>]*>/g, " ").replace(/[<>\p{Cc}\s]+/gu, " ").trim().slice(0, MAX_LABEL);
export const encoded = address => String(address).trim().replace(/[<>\p{Cc}\p{Cf}\s]/gu, encodeURIComponent);

const takenId = (id, from) => `"${id}" already belongs to the picture from ${from}. Give this one a new id.`;

export function isWebAddress(text) {
  if (typeof text !== "string" || !URL.canParse(text)) return false;
  const { protocol, username, password } = new URL(text);
  return isWeb(protocol) && !username && !password;
}
const isWeb = protocol => protocol === "http:" || protocol === "https:";

/* Getting the bytes */

async function readLocal(path) {
  try {
    const info = await stat(path);
    if (!info.isFile()) throw new Refusal(`${path} isn't a file.`);
    if (info.size > MAX_BYTES) throw new Refusal(TOO_BIG);
    return await readFile(path);
  } catch (error) {
    if (error.code === "ENOENT") throw new Refusal(`There is no file at ${path}.`);
    if (error.syscall) throw new Refusal(`${path} can't be read (${error.code}). Copy it into the project and use that path.`);
    throw error;
  }
}

export async function download(address, { timeout = TIMEOUT, accept = PICTURE } = {}) {
  const signal = AbortSignal.timeout(timeout);
  let url = new URL(address);
  try {
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
      const response = await request(url, signal, accept);
      const { location } = response.headers;
      if (response.statusCode >= 300 && response.statusCode < 400 && location) {
        response.destroy();
        url = redirectTarget(location, url);
      } else {
        return await readBody(response, url.hostname);
      }
    }
  } catch (error) {
    if (error instanceof Refusal) throw error;
    if (signal.aborted) throw new Refusal(`${url.hostname} took longer than ${timeout / 1000} seconds. Try once more, or drop this picture.`);
    if (!error.code) throw error;
    throw new Refusal(`${url.hostname} couldn't be reached (${error.code}). Check the address. If every address fails, your sandbox may be blocking the network.`);
  }
  throw new Refusal(`It redirects more than ${MAX_REDIRECTS} times. Drop this picture.`);
}

function redirectTarget(location, from) {
  // Node reads headers as Latin-1, but servers send unescaped paths as UTF-8.
  const target = Buffer.from(location, "latin1").toString("utf8");
  if (!URL.canParse(target, from)) throw new Refusal(`${from.hostname} redirects to an address that isn't valid. Drop this picture.`);
  const url = new URL(target, from);
  if (!isWeb(url.protocol)) throw new Refusal(`${from.hostname} redirects to a ${url.protocol} address. Only http and https are allowed. Drop this picture.`);
  return url;
}

/** Through a proxy Node names port 80 on an https request, and some servers then say the picture doesn't exist. */
export const headersFor = (url, accept) => ({
  host: url.host,
  "user-agent": `taste/${VERSION} (personal reference tool)`,
  accept,
  "accept-encoding": "identity",
});

async function request(url, signal, accept) {
  const host = bareHost(url);
  // Node never calls lookup for an address that is already a number, so those are checked here.
  if (isIP(host)) refusePrivate(host, [host]);
  const headers = headersFor(url, accept);
  const isSecure = url.protocol === "https:";
  const proxy = proxyFor(url);
  let options = { headers, signal, lookup: checkedLookup, agent: false };
  let socket;
  if (proxy) {
    await checkByName(host);
    socket = isSecure && await openTunnel(proxy, url, signal);
    options = isSecure
      // No agent here: Node would use its own connection in place of this one.
      ? { headers, signal, createConnection: () => tls.connect({ socket, host, servername: isIP(host) ? undefined : host }) }
      : { signal, agent: false, ...throughProxy(proxy, url, headers) };
  }
  const { request: send } = isSecure || (proxy && proxy.protocol === "https:") ? https : http;
  return new Promise((done, fail) => {
    const sent = !isSecure && proxy ? send(options) : send(url, options);
    // Closing the inner connection leaves the tunnel open, and an open tunnel keeps the command from ending.
    sent.on("response", done).on("error", fail).on("close", () => socket && socket.destroy()).end();
  });
}
export const bareHost = url => url.hostname.replace(/^\[|\]$/g, "");

async function readBody(response, host) {
  const status = response.statusCode;
  if (status !== 200) {
    response.destroy();
    throw new Refusal(statusProblem(status, host));
  }
  if (Number(response.headers["content-length"]) > MAX_BYTES) {
    response.destroy();
    throw new Refusal(TOO_BIG);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Refusal(TOO_BIG);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function statusProblem(status, host) {
  if (status === 404 || status === 410) return `${host} has no picture there (${status}). Use an address you saw on a page, not one you remember.`;
  if (status >= 500) return `${host} has a problem of its own (${status}). Try once more later, or drop this picture.`;
  if (status >= 400) return `${host} refused it (${status}). Drop this picture, and don't work around it.`;
  return `${host} answered ${status} and sent no picture. Drop this picture.`;
}

/* Private addresses. The check sits inside the lookup, so the address that was checked is the one that is used. */

function checkedLookup(host, options, done) {
  dns.lookup(host, { ...options, all: true }, (error, found) => {
    if (error) return done(error);
    try {
      refusePrivate(host, found.map(({ address }) => address));
    } catch (refusal) {
      return done(refusal);
    }
    if (options.all) done(null, found);
    else done(null, found[0].address, found[0].family);
  });
}

function refusePrivate(host, addresses) {
  if (process.env.TASTE_ALLOW_LOCAL === "1" || addresses.every(isPublicAddress)) return;
  throw new Refusal(`${host} is a private address, which is never fetched. If the picture is on this computer, use file.`);
}

/**
 * A proxy or a browser looks names up by itself, so what this computer finds is the only thing left to check.
 * It may find nothing, or a stand-in from 198.18.0.0/15, because the proxy is what knows the way.
 */
export async function checkByName(host) {
  if (isIP(host)) return refusePrivate(host, [host]);
  if (!host.includes(".") || /\.(local|localhost|internal|lan|home\.arpa)$/i.test(host)) refusePrivate(host, ["127.0.0.1"]);
  const found = await new Promise(done => dns.lookup(host, { all: true }, (error, all) => done(error ? [] : all)));
  refusePrivate(host, found.map(({ address }) => address).filter(address => !/^198\.1[89]\./.test(address)));
}

const SPECIAL = new BlockList();
for (const [address, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
]) SPECIAL.addSubnet(address, bits, "ipv4");
for (const [address, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]]) SPECIAL.addSubnet(address, bits, "ipv6");
const GLOBAL_IPV6 = new BlockList();
GLOBAL_IPV6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(address) {
  if (isIP(address) === 4) return !SPECIAL.check(address, "ipv4");
  const [bare] = address.split("%");
  // On IPv6-only networks every IPv4 site is reached through 64:ff9b::, with its real address in the last 32 bits.
  const nat64 = new URL(`http://[${bare}]`).hostname.match(/^\[64:ff9b::([0-9a-f]+):([0-9a-f]+)\]$/);
  if (nat64) return isPublicAddress(nat64.slice(1).map(part => parseInt(part, 16)).flatMap(part => [part >> 8, part & 255]).join("."));
  return GLOBAL_IPV6.check(bare, "ipv6") && !SPECIAL.check(bare, "ipv6");
}

/* Saving */

async function register({ id, from, title, source, credit }, bytes, { dir, registry, round }) {
  const info = readPicture(bytes);
  if (!info) throw new Refusal(notAPicture(bytes));
  const file = `img/${id}.${info.ext}`;
  const hash = createHash("sha256").update(bytes).digest("hex");
  // Two fetches can run at once, so the list is read again under a lock.
  await withLock(join(dir, "img"), () => {
    const pictures = readJson(registry, {});
    if (Object.hasOwn(pictures, id)) {
      if (pictures[id].from !== from) throw new Refusal(takenId(id, pictures[id].from));
      return;
    }
    writeText(join(dir, file), bytes);
    pictures[id] = { file, w: info.w, h: info.h, title, source, credit, hash, from, round };
    writeJson(registry, pictures);
  });
}

function notAPicture(bytes) {
  const start = bytes.toString("utf8", 0, 1024).replace(/^\uFEFF/, "").trimStart().toLowerCase();
  const instead = "take a screenshot of it instead and pass that as file";
  if (/^<(!doctype html|html|head|body)/.test(start)) return `It is a web page, not a picture. Use the address of the picture itself, or ${instead}.`;
  if (start.startsWith("<") && start.includes("<svg")) return `It is an SVG, which isn't supported. If you want it, ${instead}.`;
  return `It isn't a JPEG, PNG, WebP, GIF or AVIF, or it is damaged. If you can see it, ${instead}.`;
}

/* Warnings */

function smallPictures(pictures, ids) {
  const small = ids.filter(id => Math.max(pictures[id].w, pictures[id].h) < SMALL).map(id => `${id} (${pictures[id].w} x ${pictures[id].h})`);
  if (!small.length) return null;
  return `Under ${SMALL}px on the long side: ${listed(small)}. Look for a larger version and fetch it under a new id. If it is too small to judge, leave it out.`;
}

function samePictures(pictures, ids) {
  return [...new Set(ids.map(id => pictures[id].hash))]
    .map(hash => Object.keys(pictures).filter(id => pictures[id].hash === hash))
    .filter(same => same.length > 1)
    .map(same => `${listed(same)} are the same picture. Use only one of them.`);
}

function onePlace(pictures, round) {
  const all = Object.values(pictures).filter(picture => picture.round === round);
  const sites = all.filter(({ from }) => isWebAddress(from)).map(({ source }) => siteOf(new URL(source).hostname));
  const counts = new Map();
  for (const site of sites) {
    // collections.museum.ac.uk counts as museum.ac.uk when that is here too.
    const place = sites.filter(other => site === other || site.endsWith(`.${other}`)).sort((a, b) => a.length - b.length)[0];
    counts.set(place, (counts.get(place) ?? 0) + 1);
  }
  const [place, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (!(count > 1 && count > all.length / 2)) return null;
  return `${count} of the ${all.length} pictures in this round came from ${place}. Search somewhere different before you sort them into sets.`;
}

/** Only these endings always leave the site in the last two parts. In bbc.co.uk or someone.github.io they don't. */
export function siteOf(host) {
  const parts = host.replace(/^www\./, "").split(".");
  return ["com", "org", "net", "edu", "gov"].includes(parts.at(-1)) ? parts.slice(-2).join(".") : parts.join(".");
}

/* Reading a picture's type and size from its first bytes */

/** What a picture is, from its bytes alone: { type, ext, w, h }, or null if it isn't one we can show. */
export function readPicture(buffer) {
  const format = FORMATS.find(({ matches }) => matches(buffer));
  if (!format) return null;
  try {
    const size = format.size(buffer);
    return size?.w > 0 && size?.h > 0 ? { type: format.type, ext: format.ext, w: size.w, h: size.h } : null;
  } catch (error) {
    // Reading past the end means the file was cut off before its size.
    if (error instanceof RangeError) return null;
    throw error;
  }
}

const ascii = (buffer, start, end) => buffer.toString("latin1", start, end);

const FORMATS = [
  { type: "image/jpeg", ext: "jpg", matches: b => ascii(b, 0, 3) === "\xff\xd8\xff", size: jpegSize },
  { type: "image/png", ext: "png", matches: b => ascii(b, 0, 8) === "\x89PNG\r\n\x1a\n", size: pngSize },
  { type: "image/gif", ext: "gif", matches: b => /^GIF8[79]a$/.test(ascii(b, 0, 6)), size: b => ({ w: b.readUInt16LE(6), h: b.readUInt16LE(8) }) },
  { type: "image/webp", ext: "webp", matches: b => ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP", size: webpSize },
  { type: "image/avif", ext: "avif", matches: isAvif, size: avifSize },
];

function pngSize(b) {
  return ascii(b, 12, 16) === "IHDR" ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20) } : null;
}

function webpSize(b) {
  const kind = ascii(b, 12, 16);
  if (kind === "VP8X") return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
  if (kind === "VP8 " && ascii(b, 23, 26) === "\x9d\x01\x2a") return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  if (kind === "VP8L" && b[20] === 0x2f) {
    const bits = b.readUInt32LE(21);
    return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
  }
  return null;
}

const FRAME_MARKERS = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function jpegSize(b) {
  let turned = false;
  let at = 2;
  while (b.readUInt8(at) === 0xff) {
    const marker = b.readUInt8(at + 1);
    if (marker === 0xff) {
      at += 1; // Padding before a marker.
      continue;
    }
    const length = b.readUInt16BE(at + 2);
    if (length < 2) return null;
    if (FRAME_MARKERS.has(marker)) {
      const h = b.readUInt16BE(at + 5);
      const w = b.readUInt16BE(at + 7);
      return turned ? { w: h, h: w } : { w, h };
    }
    if (marker === 0xe1 && ascii(b, at + 4, at + 9) === "Exif\0") turned = exifOrientation(b.subarray(at + 10, at + 2 + length)) >= 5;
    at += 2 + length;
  }
  return null;
}

/** 5 to 8 mean the camera was held sideways. A broken tag counts as upright, because browsers show the picture anyway. */
function exifOrientation(tiff) {
  const little = ascii(tiff, 0, 2) === "II";
  if (tiff.length < 8 || (!little && ascii(tiff, 0, 2) !== "MM")) return 1;
  const u16 = at => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const first = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
  if (first + 2 > tiff.length) return 1;
  const count = u16(first);
  for (let n = 0, at = first + 2; n < count && at + 12 <= tiff.length; n++, at += 12) {
    if (u16(at) === 0x0112) return u16(at + 2) === 3 ? u16(at + 8) : 1;
  }
  return 1;
}

/* AVIF is a tree of boxes: a length, a four-letter name, then the content. */
function* boxes(b, start, end) {
  for (let at = start; at + 8 <= end; ) {
    let length = b.readUInt32BE(at);
    let head = 8;
    if (length === 1) {
      length = Number(b.readBigUInt64BE(at + 8));
      head = 16;
    } else if (length === 0) length = end - at;
    if (length < head || at + length > end) return;
    yield { name: ascii(b, at + 4, at + 8), start: at + head, end: at + length };
    at += length;
  }
}
const findBox = (b, name, start, end) => [...boxes(b, start, end)].find(box => box.name === name);

function isAvif(b) {
  if (ascii(b, 4, 8) !== "ftyp") return false;
  const brands = ascii(b, 8, Math.min(b.length, b.readUInt32BE(0), 256));
  return /^(.{4})*(avif|avis)/s.test(brands);
}

function avifSize(b) {
  const meta = findBox(b, "meta", 0, b.length);
  if (!meta) return null;
  const inside = [...boxes(b, meta.start + 4, meta.end)];
  const main = inside.find(({ name }) => name === "pitm");
  const properties = inside.find(({ name }) => name === "iprp");
  if (!main || !properties) return null;
  const store = findBox(b, "ipco", properties.start, properties.end);
  const links = findBox(b, "ipma", properties.start, properties.end);
  if (!store || !links) return null;

  const mainId = b.readUInt8(main.start) === 0 ? b.readUInt16BE(main.start + 4) : b.readUInt32BE(main.start + 4);
  const all = [...boxes(b, store.start, store.end)];
  const own = linkedProperties(b, links, mainId).map(index => all[index - 1]).filter(Boolean);
  const size = own.find(({ name }) => name === "ispe");
  if (!size) return null;
  const w = b.readUInt32BE(size.start + 4);
  const h = b.readUInt32BE(size.start + 8);
  const turn = own.find(({ name }) => name === "irot");
  return turn && b.readUInt8(turn.start) & 1 ? { w: h, h: w } : { w, h };
}

/** Which properties belong to the main picture. An AVIF can also hold a thumbnail and a transparency layer with sizes of their own. */
function linkedProperties(b, { start }, mainId) {
  const longIds = b.readUInt8(start) > 0;
  const longIndexes = b.readUInt8(start + 3) & 1;
  const count = b.readUInt32BE(start + 4);
  let at = start + 8;
  for (let n = 0; n < count; n++) {
    const id = longIds ? b.readUInt32BE(at) : b.readUInt16BE(at);
    at += longIds ? 4 : 2;
    const indexes = Array.from({ length: b.readUInt8(at++) }, (_, i) => (longIndexes ? b.readUInt16BE(at + i * 2) & 0x7fff : b.readUInt8(at + i) & 0x7f));
    if (id === mainId) return indexes;
    at += indexes.length * (longIndexes ? 2 : 1);
  }
  return [];
}
