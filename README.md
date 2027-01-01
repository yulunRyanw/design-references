[简体中文](README.zh-CN.md)

# Design References

**Start with a feeling. Your agent finds references, you keep what feels right, and it builds from that.**

![Four references on a white page, each with one part cut out and set beside it: one horse from a sheet of photographs, the lightning from a Hokusai print, the sunlight from a painting of a room, and the lettering from a book cover.](docs/pictures/references.png)

```sh
npx skills add yulunRyanw/design-references -g
```

No account and no API key. You need Node 20 or later, and a coding agent that can search the web and look at pictures. So far it is tested with Claude Code on a Mac.

Then type `/design-references`, or just say what you're making and how it should feel:

> Find me directions for a recipe app. Slow, handwritten, a little messy.

No idea at all is fine too:

> I don't know what I want. Find me something good.

## How it goes

**1. You keep the sets that feel right.** Your agent searches the web and sorts real pictures and websites into sets, on a page on your own computer. You can like or dislike single pictures. Giving a reason is always optional.

![The page the agent opens. The set "Aquarium halls" is kept, with a dark outline around it. "Rain on a garden pond" is below it.](docs/pictures/keep.jpg)

**2. It says what it thinks you mean.** Take out what is wrong. Then it asks only about what is still open.

**3. You choose between real first screens.** For a website or an app, separate agents each build a working one from what you kept. The words are the same, and a different reference leads each time. Keep one, or like the parts you want and it mixes them.

![Four first screens for a plant watering app, all like an old plant book: one big plant, a sheet of three plants, a checklist, and an index.](docs/pictures/prototypes.jpg)

**4. It builds from the one you chose.** Your agent gets a `DIRECTION.md` with the screen, its colors and sizes, the references and your reasons. Afterwards you can ask it to check the result against them.

At every step you can say it in your own words, ask for new ones, or let your agent choose. If nothing feels right, a fresh agent starts over without seeing the first search.

## It learns your taste

A choice in one project is only a guess. It becomes a rule when it holds in another project, or when you say it outright: "I never want anything to play by itself." Rules leave again when you change your mind.

Over time it asks you less, and shows you things you might like from fields you haven't seen. This takes several projects.

Ask "what do you know about my taste?" to see everything it has learned, and correct it.

## Good to know

- **It uses your agent's allowance.** The first screens cost the most, because one agent builds each. Say "just build one" to skip them.
- **Your files stay plain files on your computer.** Your agent reads them, so they reach its AI provider like anything else it reads.
- **The pictures it finds belong to the people who made them.** Study them, but don't publish them.
- **For confidential work, say so at the start.** Nothing from that project is remembered.

## What has been tested

This is an early version. It works from start to finish in Claude Code on a Mac, in Chromium. The examples above come from test runs. One person has used it from start to finish on a real project, including choosing between first screens. It hasn't been tried in Codex, Cursor or Gemini CLI, on Windows, on a real phone, or in Safari or Firefox. If you try one, [say what broke](https://github.com/yulunRyanw/design-references/issues).

[How it works](docs/how-it-works.md) has every step in detail.

## License

[MIT](LICENSE). The pictures at the top are by Katsushika Hokusai, Eadweard Muybridge, Vilhelm Hammershøi and William Nicholson, all in the public domain. The photos further down are by Simon Infanger, Declan Sun and Polina Kuzovkova on Unsplash, and Cihan Yüce, Arun Photospot and Mitch Oram on Pexels.
