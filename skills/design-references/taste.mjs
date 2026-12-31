#!/usr/bin/env node
import { parseArgs } from "node:util";
import { Refusal, readInput } from "./lib/common.mjs";
import { find, findText } from "./lib/find.mjs";
import * as memory from "./lib/memory.mjs";
import { runHidden } from "./lib/server.mjs";
import * as session from "./lib/session.mjs";
import { shot, shotText } from "./lib/shot.mjs";
import { wander, wanderText } from "./lib/wander.mjs";

const HELP = `taste <command>

  start <brief.json>       Start a session. --new ends one that is still open
  find "<thing>" <page>    Look a thing up in open collections and the App Store, or list the pictures on a page
  shot <address>           Take a picture of a live website. --screens <1-4> goes further down, --phone shows it on a phone,
                           --wait <seconds> waits longer for letters and pictures (8)
  fetch <found.json>       Download or copy pictures into the session
  prototype [recipes.json] Write a brief for each first screen to build, or take pictures of the built ones
  open prototypes          Show the built screens
  lock <number>            Choose a screen, when they left that to you
  open <step.json>         Check a step, show it and wait for the person
  open finish | taste      The last questions and the result, or the person's taste
  open                     Keep waiting for the step already shown
                           --check only checks the file, --file writes a page to open by hand, --wait <seconds> (540)
  say "<text>"             Change the line the page shows while you work
  choices <file>           Read choices they pasted, or said in the chat
  enough [file]            Send owners or a fresh plan, and hear whether there is enough to build from
  draw [pairs]             Random things for the long shot (3 pairs)
  wander                   Three random old pages from collections of websites
  note <file>              Save a reaction given outside a session
  save                     Move finished sessions and notes into ~/.taste
  stats                    Everything Curate works from
  apply <changes.json>     Save Curate's changes
  undo                     Go back one version
  show [id]                The rules, or one rule and what is behind it

Every file can be - for standard input. --session <number> picks an older session.`;

const COMMANDS = {
  start: ([file], options) => session.start(readInput(file), options),
  find: async wanted => findText(await find(wanted)),
  shot: async (addresses, options) => shotText(await shot(addresses, options)),
  fetch: ([file], options) => session.fetch(readInput(file), options),
  open: ([what], options) => session.open(what, options),
  say: (text, options) => session.say(text.join(" "), options),
  choices: ([file], options) => session.choices(readInput(file), options),
  enough: ([file], options) => session.enough(file === undefined ? undefined : readInput(file), options),
  prototype: ([file], options) => session.prototype(file === undefined ? undefined : readInput(file), options),
  lock: ([number], options) => session.lock(Number(number), options),
  draw: ([pairs], options) => session.draw(pairs === undefined ? undefined : Number(pairs), options),
  wander: () => wanderText(wander()),
  note: ([file]) => memory.note(readInput(file)),
  save: () => memory.save(),
  stats: () => memory.statsText(),
  apply: ([file]) => memory.apply(readInput(file)),
  undo: () => memory.undo(),
  show: ([id]) => memory.show(id),
  help: () => HELP,
  launch: ([dir]) => runHidden("launch", dir),
  serve: ([dir]) => runHidden("serve", dir),
};

function readArguments() {
  try {
    const { positionals, values } = parseArgs({
      allowPositionals: true,
      options: {
        check: { type: "boolean" },
        file: { type: "boolean" },
        help: { type: "boolean" },
        new: { type: "boolean" },
        phone: { type: "boolean" },
        screens: { type: "string" },
        session: { type: "string" },
        wait: { type: "string" },
      },
    });
    const { new: fresh, help, ...options } = values;
    for (const name of ["screens", "session", "wait"]) {
      if (options[name] === undefined) continue;
      const number = Number(options[name]);
      if (!(number > 0)) throw new Refusal(`--${name} needs a number, such as --${name} ${{ screens: 3, session: 2, wait: 100 }[name]}.`);
      options[name] = number;
    }
    const [command = "help", ...rest] = positionals;
    return { command: help ? "help" : command, rest, options: { ...options, ...(fresh && { fresh }) } };
  } catch (error) {
    if (!error.code?.startsWith("ERR_PARSE_ARGS")) throw error;
    throw new Refusal(`${error.message.split(/\.\s/)[0].replace(/\.$/, "")}.`, "Run `help` for every command and option.");
  }
}

async function main() {
  const { command, rest, options } = readArguments();
  if (!Object.hasOwn(COMMANDS, command)) throw new Refusal(`There is no command "${command}".`, "Run `help` for every command and option.");
  const result = await COMMANDS[command](rest, options);
  if (result === undefined) return;
  const { text, exit = 0 } = typeof result?.exit === "number" ? result : { text: result };
  console.log(text);
  process.exitCode = exit;
}

main().catch(error => {
  process.exitCode = 1;
  if (!(error instanceof Refusal)) return console.error(error);
  const { problems, next } = error;
  console.error(problems.length > 1 ? `${problems.length} problems:\n${problems.map(problem => `- ${problem}`).join("\n")}` : problems[0]);
  if (next) console.error(`next: ${next}`);
});
