/* Random old pages of website collections, which nobody would have thought of opening. */
import { randomInt } from "node:crypto";
import { takeRandom } from "./common.mjs";

const PAGES = 3;
/** Where each collection keeps its old pages, and how far back to go. Further back, many of the websites are gone. */
const COLLECTIONS = [
  ["https://httpster.net/page/N/", 80],
  ["https://minimal.gallery/websites/page/N/", 60],
  ["https://onepagelove.com/inspiration/page/N", 150],
  ["https://saaslandingpage.com/page/N/", 30],
];

export function wander() {
  const left = [...COLLECTIONS];
  return Array.from({ length: PAGES }, () => takeRandom(left)).map(([address, most]) => address.replace("N", String(randomInt(2, most + 1))));
}

export const wanderText = pages => `${pages.join("\n")}\nnext: \`find <page>\` prints the websites on a page, and \`shot <page> --screens 3\` shows them.`;
