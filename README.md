# agentnet catalog

A public list of things a person can add to agentnet: **services** (MCP servers with a web address) and **identities** (who an agent is). agentnet reads the files from this repository, so a new entry needs no new agentnet release.

```
https://raw.githubusercontent.com/umuryavuz96/agentnet-catalog/main/services.json
https://raw.githubusercontent.com/umuryavuz96/agentnet-catalog/main/identities.json
https://raw.githubusercontent.com/umuryavuz96/agentnet-catalog/main/curated.json
```

The list is no endorsement. An entry says only that the maker runs this server and that it answered on the day in `checked`. Use a service under its maker's terms.

## Services: `services.json`

Only servers with a web address that the maker of the service runs itself. Never a command to run on your computer.

| Field | Meaning |
|---|---|
| `id` | `^[a-z0-9][a-z0-9-]{0,27}$`, unique, never reused for another maker |
| `label` | name, 1-40 characters |
| `about` | one plain line, at most 90 characters, in our own words |
| `category` | an `id` from `categories` |
| `categories` | `{ "id", "label", "icon" }` at the top of the file: `icon` is a [Lucide](https://lucide.dev/icons) name, optional; a reader that does not know it draws its own |
| `maker` | the domain of the company that runs the server |
| `home` | a page of the maker that names the address |
| `url` | the MCP address: https, streamable HTTP |
| `auth` | `oauth`: you sign in, the client registers itself. `oauth-client`: you make a client ID first. `key`: an API key. `none` |
| `clientHelp` | only for `oauth-client`: where you make the client |
| `key` | only for `key`: `{ "help": page where you make a key, "header": default "Authorization", "prefix": default "Bearer " }` |
| `scopes` | only when the service needs them named: `{ "read": [...], "all": [...] }` |
| `words` | extra search words |
| `logo` | `true` when `logos/<id>.svg` exists (one colour) |
| `color` | brand colour, `#RRGGBB` |
| `checked` | the last day the live check passed |

Readers ignore fields they do not know. A bad entry is dropped and the others stay. A change that old readers cannot read gets a new `version` and a new file name.

## Identities: `identities.json` and `identities/`

Each identity is a text that becomes the instructions of an agent. agentnet shows the whole text before it is added, and refuses a text whose `sha256` does not match.

| Field | Meaning |
|---|---|
| `id`, `label`, `category`, `words` | as for services |
| `about` | one plain line, at most 120 characters, in our own words |
| `sha256` | of `identities/<id>.md` |
| `license` | the licence of the source repository |
| `source` | the file on GitHub, pinned to a commit |
| `author` | the source repository |
| `checked` | the day the text was read for bad instructions |

The texts stay as their authors wrote them. Only the YAML front matter at the top is removed. `LICENSES/` holds the licence of each source repository.

A text goes in only when it tells the agent nothing that sends data out, skips a check, downloads and runs something, or fits only one person's or one project's setup.

## Add a service

1. Find a candidate: `bun find.ts` lists servers in the [official MCP registry](https://registry.modelcontextprotocol.io) that are not here yet and look run by their own maker (`bun find.ts --grep calendar`).
2. Open the maker's page and make sure it names the address. Put that page in `home`.
3. Add the entry to `services.json`. Write `about` in your own words. Add a logo from [Simple Icons](https://simpleicons.org) as `logos/<id>.svg` when it has one, else set `"logo": false`.
4. Run `bun check.ts --live --only <id>`. It must say `PASS`. It sends one `initialize` without a sign-in and reads the sign-in metadata, to check that the server answers as MCP and that `auth` is right. It never signs in, never sends a key and never calls a tool.
5. Open a pull request. The `check` workflow runs `bun test` and `bun check.ts` on it.

A maker that serves its MCP from a second domain (for example `googleapis.com` for `google.com`) needs a line in `SIBLINGS` in `check.ts`, with a link to the maker's page that shows it.

## Add an identity

Add the text as `identities/<id>.md`, unchanged apart from the front matter, and an entry in `identities.json` with the pinned `source`, `author`, `license` and `sha256`. Add the source's licence to `LICENSES/` when it is new. Read the whole text first. Run `bun check.ts`.

## Picks, uses and sets: `curated.json`

What agentnet shows a person who does not know what to search: hand-picked entries, things to get done, starter sets and what goes well together. One part per kind (`services`, `identities`); a part or a field may be left out.

| Field | Meaning |
|---|---|
| `picks` | at most 12 of `{ "id", "why" }`: an entry we chose, and one line why. The page calls it a pick, never "popular" |
| `uses` | at most 24 of `{ "id", "label", "about", "items" }`: a thing to get done ("Answer my mail") and 1-8 entries that do it |
| `sets` | at most 24 of `{ "id", "label", "about", "items" }`: 2-8 entries that work well together, added one after the other |
| `goesWith` | `{ "<id>": ["<id>", ...] }`: 1-8 entries that go well with one entry |

Every id in a part exists in the list of that kind. `label` is at most 40 characters, `why` at most 56 (two lines of a card), `about` at most 90: one line of our own plain words, no address, no markup, and no number or "popular" that nobody measured. `bun check.ts` checks all of it. agentnet drops a bad part and keeps the rest; without the file it shows categories and the whole list.

## Ask for a removal

Open an issue in this repository with the `id` and the reason. A maker can ask to remove or change its own entry or logo, and an author can ask to remove their text. We remove it in the next change.

## Checks

```
bun test                        # unit tests of the checks
bun check.ts                    # form of every file, ids, https, domains, logos, hashes, curated.json
bun check.ts --live             # also one unsigned initialize per server, one request at a time per host
bun check.ts --live --write     # also sets checked to today on every server that passed
```

## Licence

MIT for the code and the data we wrote; see `LICENSE`. Logos are the marks of their owners (`logos/README.md`). Identity texts are under their authors' licences (`LICENSES/`).
