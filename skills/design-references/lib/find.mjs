import { setTimeout as pause } from "node:timers/promises";
import { Refusal, listed, plain, slug, words } from "./common.mjs";
import { cleaned, download, encoded, isWebAddress, siteOf } from "./pictures.mjs";

const TIMEOUT = 15_000;
const MOST_THINGS = 6;
const EACH = 5;
const LOOK_AT = 15;
const BUSY_PAUSE = 2000;
const SMALLEST = 500;
const MOST_ON_PAGE = 40;
const MOST_SITES = 40;
const MOST_KINDS = 30;
const ask = (address, values) => `${address}?${new URLSearchParams(values)}`;
const json = async (address, timeout) => JSON.parse(await download(address, { timeout, accept: "application/json" }));

/**
 * Museums match a word anywhere in their notes, so "ledger" brings back a portrait of someone who kept one.
 * What has the words in its title comes first, and what has none of them is left out.
 */
function closest(thing, items, titleOf, most = EACH) {
  const asked = words(plain(thing)).map(word => (/^[a-z]{4,}s$/.test(word) ? word.slice(0, -1) : word)).filter(word => word.length > 2 || /[^\x00-\x7f]/.test(word));
  const shared = item => {
    const title = ` ${plain(titleOf(item) ?? "")}`;
    return asked.filter(word => title.includes(/^[a-z0-9]/.test(word) ? ` ${word}` : word)).length;
  };
  return items.map(item => ({ item, n: shared(item) })).filter(({ n }) => n > 0).sort((a, b) => b.n - a.n).slice(0, most).map(({ item }) => item);
}

/* What two museums answer, as { key, url, source, title, credit } */

const vam = records => records.map(({ systemNumber, objectType, _primaryTitle, _primaryMaker, _primaryDate, _images }) => ({
  key: systemNumber,
  url: _images._iiif_image_base_url && `${_images._iiif_image_base_url}full/!1600,1600/0/default.jpg`,
  source: `https://collections.vam.ac.uk/item/${systemNumber}/`,
  title: [_primaryTitle || objectType, _primaryDate],
  credit: [_primaryMaker?.name, "V&A"],
}));
const cleveland = data => data.map(({ accession_number, title, creation_date, url, images, creators }) => ({
  key: accession_number,
  url: images?.web?.url,
  source: url,
  title: [title, creation_date],
  credit: [creators?.[0]?.description, "Cleveland Museum of Art"],
}));

/**
 * Places that hold a lot, answer without an account, and give the address of a large picture.
 * Each turns one thing into { key, url, source, title, credit }. They are a way on when a search
 * runs dry, so none of them is worth waiting for, and one that stops answering is only left out.
 */
export const PLACES = {
  "V&A": async (thing, read) => {
    const { records } = await read(ask("https://api.vam.ac.uk/v2/objects/search", { q: thing, images_exist: 1, page_size: LOOK_AT }));
    return vam(closest(thing, records, ({ objectType, _primaryTitle }) => `${_primaryTitle} ${objectType}`));
  },
  Cleveland: async (thing, read) => {
    const { data } = await read(ask("https://openaccess-api.clevelandart.org/api/artworks/", { q: thing, has_image: 1, limit: LOOK_AT }));
    return cleveland(closest(thing, data, ({ title }) => title));
  },
  Commons: async (thing, read, busy = BUSY_PAUSE) => {
    const address = ask("https://commons.wikimedia.org/w/api.php", {
      action: "query", format: "json", generator: "search", gsrnamespace: 6, gsrlimit: LOOK_AT, gsrsearch: `${thing} filetype:bitmap`, prop: "imageinfo", iiprop: "url|size", iiurlwidth: 1600,
    });
    let { query, error } = await read(address);
    // When its search is too busy, it says so in an answer that otherwise looks like "nothing found".
    if (error) {
      await pause(busy);
      ({ query, error } = await read(address));
    }
    if (error) throw new Refusal(error.code);
    // Anyone can add a file there, icons of 32 pixels included.
    const inOrder = Object.values(query?.pages ?? {}).filter(({ imageinfo: [{ width, height }] }) => Math.max(width, height) >= SMALLEST).sort((a, b) => a.index - b.index);
    return closest(thing, inOrder, ({ title }) => title.replace(/^File:/, "")).map(({ pageid, title, imageinfo: [{ thumburl, descriptionurl }] }) => ({
      key: pageid,
      url: thumburl?.split("?")[0],
      source: descriptionurl,
      title: [title.replace(/^File:|\.\w+$/g, "")],
      credit: ["Wikimedia Commons"],
    }));
  },
  // Collections that people with an eye for it keep by hand. The words match the collection's name.
  "Are.na": async (thing, read) => {
    const { channels } = await read(ask("https://api.are.na/v2/search/channels", { q: thing, per: 12 }));
    const [best] = closest(thing, channels.filter(({ length }) => length >= 8), ({ title }) => title, 12).sort((a, b) => isNamed(b, thing) - isNamed(a, thing));
    if (!best) return [];
    const { contents } = await read(ask(`https://api.are.na/v2/channels/${best.slug}/contents`, { per: 24 }));
    return contents.filter(block => block.class === "Image").slice(0, EACH).map(({ id, title, image, source }) => ({
      key: id,
      url: image?.large?.url,
      source: source?.url || `https://www.are.na/block/${id}`,
      title: [title],
      credit: [`From "${best.title}" on Are.na`],
    }));
  },
  // Real screens. The store always answers with something, so an app stays only if its name and description have every word. The larger size is there under the same address.
  "App Store": async (thing, read) => {
    const { results } = await read(ask("https://itunes.apple.com/search", { media: "software", country: "us", limit: 10, term: thing }));
    const asked = words(plain(thing)).filter(word => word.length > 2 || /[^\x00-\x7f]/.test(word)).map(word => word.slice(0, 5));
    const about = ({ trackName, description = "" }) => ` ${plain(`${trackName} ${description}`)}`;
    const related = results.filter(app => asked.every(word => about(app).includes(/^[a-z0-9]/.test(word) ? ` ${word}` : word)));
    return related.slice(0, 3).flatMap(({ trackId, trackName, sellerName, trackViewUrl, screenshotUrls }) => screenshotUrls.slice(0, 3).map((url, i) => ({
      key: `${trackId}-${i + 1}`,
      url: url.replace(/\/\d+x\d+bb(?=\.\w+$)/, "/1200x2600bb"),
      source: trackViewUrl,
      title: [trackName, `screen ${i + 1}`],
      credit: [sellerName],
    })));
  },
};

/** Things to look for, or pages to read, in any mix. What comes back can go into `fetch` as it is. */
export async function find(wanted, { timeout = TIMEOUT, places = PLACES } = {}) {
  const all = [...new Set(wanted.map(text => text.trim()).filter(Boolean))];
  if (!all.length) throw new Refusal('Say what to find: a thing by its name, or the address of a page. find "tide table" https://example.org/almanacs');
  if (all.length > MOST_THINGS) throw new Refusal(`That is ${all.length} at once. Give at most ${MOST_THINGS}.`);
  const pages = all.filter(isWebAddress);
  const things = all.filter(text => !isWebAddress(text));

  const quiet = [], sites = [], kinds = {};
  const fromPlace = async name => {
    const found = [];
    // One thing at a time, because these places are free and some of them count.
    for (const thing of things) {
      try {
        found.push(...(await places[name](thing, address => json(address, timeout))).map(picture => tidy(picture, name)));
      } catch {
        // Whatever went wrong there, a changed answer too, the other places still have theirs.
        quiet.push(name);
        break;
      }
    }
    return found;
  };
  const fromPage = async address => {
    try {
      const html = await download(address, { timeout, accept: "text/html" });
      sites.push(...sitesOn(html, address));
      Object.assign(kinds, kindsOn(html, address));
      return picturesOn(html, address);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      quiet.push(new URL(address).hostname);
      return [];
    }
  };
  const lists = await Promise.all([...pages.map(fromPage), ...(things.length ? Object.keys(places).map(fromPlace) : [])]);
  const seen = new Set();
  const pictures = lists.flat().filter(({ url }) => url && isWebAddress(url) && !seen.has(url) && seen.add(url));
  return { pictures: withIds(pictures), quiet, sites: [...new Set(sites)], kinds };
}

export function findText({ pictures, quiet, sites = [], kinds = {} }) {
  const silent = quiet.length > 0 && `No answer from ${listed(quiet)}. Leave it, and don't work around it.`;
  const lists = Object.entries(kinds).map(([start, names]) => `${start} + ${names.join(", ")}`);
  const links = [
    sites.length > 0 && `It links to these websites. Take a picture of one with \`shot\`: ${sites.join(" ")}`,
    lists.length > 0 && `It has its own lists. Put a name after the address: ${lists.join(" | ")}`,
  ].filter(Boolean).join("\n");
  if (!pictures.length && links) return [silent, links].filter(Boolean).join("\n");
  if (!pictures.length) return { text: [silent, "Nothing found.", "next: Try the thing's proper name, its maker, or its name in the language it comes from."].filter(Boolean).join("\n"), exit: 1 };
  return [
    '{ "pictures": [',
    pictures.map(picture => `  ${JSON.stringify(picture)}`).join(",\n"),
    "] }",
    links,
    silent,
    "next: Titles are often wrong. Run `fetch` with the ones that could be right, then open each one before you use it.",
  ].filter(Boolean).join("\n");
}

const isNamed = ({ title }, thing) => plain(title) === plain(thing);
const tidy = ({ key, url, source, title, credit }, place) => ({
  id: `${place}-${key}`, url, source: encoded(source ?? ""), title: cleaned(title.filter(Boolean).join(", ")), credit: cleaned(credit.filter(Boolean).join(", ")),
});

function withIds(pictures) {
  const used = new Map();
  return pictures.map(picture => {
    const id = slug(picture.id) || "picture";
    const times = (used.get(id) ?? 0) + 1;
    used.set(id, times);
    return { ...picture, id: times > 1 ? `${id}-${times}` : id };
  });
}

/* Pictures on a page */

const NOT_ONE = /(^|[/_.-])(logo|icon|avatar|sprite|favicon|pixel|spacer|badge)s?([/_.-]|\d|$)|\.svg($|\?)/i;
const ENTITIES = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " " };
const decoded = text =>
  text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (whole, ten, hex, name) => {
    const code = ten ? Number(ten) : hex ? parseInt(hex, 16) : undefined;
    return code === undefined ? (ENTITIES[name.toLowerCase()] ?? whole) : code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
const attributes = tag => Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)].map(([, name, a, b, c]) => [name.toLowerCase(), decoded(a ?? b ?? c)]));

/** The last one in a srcset is usually, but not always, the largest. */
function largest(srcset) {
  const sizes = srcset.split(/,\s+/).map(part => part.trim().split(/\s+/)).filter(([url]) => url);
  return sizes.sort(([, a = "1x"], [, b = "1x"]) => parseFloat(b) - parseFloat(a))[0]?.[0];
}

function readPage(bytes, address) {
  const html = Buffer.from(bytes).toString("utf8").replace(/<!--[\s\S]*?-->/g, "");
  const base = attributes(html.match(/<base\b[^>]*>/i)?.[0] ?? "").href;
  return { html, from: base && URL.canParse(base, address) ? new URL(base, address).href : address };
}

const SOCIAL = /(^|\.)(twitter|x|instagram|facebook|linkedin|youtube|youtu|tiktok|pinterest|threads|bsky|discord|google|apple|wikipedia|w3|creativecommons|mailchi|substack|patreon|producthunt)\.\w+$/i;

/** The other websites a page links to, one address for each. On a page that collects websites, those are the websites. */
export function sitesOn(bytes, address) {
  const { html, from } = readPage(bytes, address);
  const found = new Map();
  for (const [tag] of html.matchAll(/<a\b[^>]*>/gi)) {
    const { href } = attributes(tag);
    if (!href || !URL.canParse(href, from)) continue;
    const url = new URL(href, from);
    if (!isWebAddress(url.href) || siteOf(url.hostname) === siteOf(new URL(from).hostname) || SOCIAL.test(url.hostname) || found.has(url.hostname)) continue;
    // What comes after the question mark only says where the visitor came from.
    found.set(url.hostname, encoded(`${url.origin}${url.pathname}`));
  }
  return [...found.values()].slice(0, MOST_SITES);
}

const KINDS = /^(style|type|tag|categor(y|ie)|font|typeface|colou?r|industry|subject)s?$/i;

/** The page's own lists by style or kind, as "https://gallery.example/style/": ["dark", "print"]. Collections of websites have them, and few people look past the front page. */
export function kindsOn(bytes, address) {
  const { html, from } = readPage(bytes, address);
  const found = {};
  for (const [tag] of html.matchAll(/<a\b[^>]*>/gi)) {
    const { href } = attributes(tag);
    if (!href || !URL.canParse(href, from)) continue;
    const { origin, hostname, pathname } = new URL(href, from);
    const parts = pathname.split("/").filter(Boolean);
    if (siteOf(hostname) !== siteOf(new URL(from).hostname) || parts.length < 2 || !KINDS.test(parts.at(-2)) || !/^[a-z0-9-]+$/i.test(parts.at(-1))) continue;
    const list = (found[`${origin}/${parts.slice(0, -1).join("/")}/`] ??= []);
    if (!list.includes(parts.at(-1)) && list.length < MOST_KINDS) list.push(parts.at(-1));
  }
  return found;
}

export function picturesOn(bytes, address) {
  const { html, from } = readPage(bytes, address);
  const name = cleaned(decoded(html.match(/<title[^>]*>([^<]*)/i)?.[1] ?? ""));
  const host = new URL(address).hostname.replace(/^www\./, "");

  const found = [];
  const add = (url, title) => {
    if (!url || url.startsWith("data:") || !URL.canParse(url, from)) return;
    const full = new URL(url, from).href;
    if (!NOT_ONE.test(new URL(full).pathname)) found.push({ id: host, url: full, source: encoded(address), title: cleaned(title || name), credit: host });
  };
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const { property, name: called, content } = attributes(tag);
    if (/^(og|twitter):image(:url)?$/.test(property ?? called)) add(content);
  }
  for (const [tag] of html.matchAll(/<img\b[^>]*>/gi)) {
    const it = attributes(tag);
    // One pixel is there to count visitors.
    if (Number(it.width) === 1 || Number(it.height) === 1) continue;
    const set = it.srcset || it["data-srcset"];
    add((set && largest(set)) || it["data-src"] || it["data-lazy-src"] || it["data-original"] || it.src, it.alt);
  }
  return found.slice(0, MOST_ON_PAGE);
}
