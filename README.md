# Rust Blocks

A faster, animated redesign of the Roblox website for Firefox and Firefox-based browsers such as Zen.

Unofficial. Not made by, or connected to, Roblox Corporation.

## What it does

- **Fast pages.** Charts, single charts and game search are drawn by a Rust engine compiled to WebAssembly. Roblox's own page is stopped before its scripts load.
- **New look everywhere else.** Game pages, the Marketplace, profiles and the rest keep working as they are, with a new dark design.
- **Animation throughout.** Cards, buttons and lists run on a spring simulation in Rust. It can follow your system setting, stay on, or be switched off.
- **Your own bookmarks.** Saved in your browser, separate from Roblox favorites.
- **A home you can arrange.** Reorder or hide sections, move the menu to the left, top or right, and swap the sides of the top five.
- **Themes.** Pick four colors and a corner style; the engine works out the rest and checks that text stays readable. Themes can be shared as a short code.
- **Fewer trackers.** Analytics requests made by roblox.com are dropped. Sign-in and bot checks are left alone.

Every feature has its own switch, behind the toolbar button.

## Download

Get `rust-blocks.xpi` from the [releases page](https://github.com/TrapNouz/Rust-Blocks/releases). GitHub's **Code → Download ZIP** is source code only and cannot be installed.

## Build

You need [Rust](https://rustup.rs) and Node.js 22.2 or newer. There are no other dependencies.

```sh
rustup target add wasm32-unknown-unknown
node tools/build.mjs
```

This writes `extension/engine.wasm.js` and `dist/rust-blocks.xpi`.

## Try it

1. Open `about:debugging#/runtime/this-firefox`.
2. Choose **Load Temporary Add-on** and pick `extension/manifest.json`.

A temporary add-on is removed when the browser closes. To keep it installed, the `.xpi` has to be signed by Mozilla through [addons.mozilla.org](https://addons.mozilla.org/developers/).

## Where things are

| Path | Contents |
| --- | --- |
| `engine/src/render.rs` | Draws the pages |
| `engine/src/motion.rs` | Spring physics |
| `engine/src/json.rs` | Reads Roblox's replies |
| `engine/src/theme.rs` | Checks themes and works out their colors |
| `engine/src/filter.rs` | Which requests count as trackers |
| `engine/src/lib.rs` | State, bookmarks, layout and the functions JavaScript calls |
| `extension/` | The extension: a JavaScript layer that connects the engine to the browser, plus the styles |

Browsers do not let WebAssembly touch a page directly, so that JavaScript layer is required.

The support panel sells the game passes listed in `SUPPORT_PASSES` in `extension/core.js`, and is hidden while that list is empty. It always shows the price and asks for a second click before anything is bought.

## Themes

A theme is a small JSON file with colors only, never code:

```json
{ "name": "Example", "author": "you", "bg": "#101216", "panel": "#1a1d23", "text": "#f3f4f6", "accent": "#ff7140", "round": 100 }
```

Community themes live in `themes/`, one file each. **Publish** in the theme maker opens GitHub with the file filled in, and the theme arrives as a pull request. Once accepted, everyone sees it under **Community themes**.

Forks can point this at their own repository with `THEME_REPO` in `extension/core.js`.

## With RoValra

Rust Blocks is designed to run next to [RoValra](https://github.com/NotValra/RoValra). Its cards carry the class names RoValra looks for, the two bookmark buttons sit in opposite corners, and the new look steps aside when RoValra's 2016 theme is on.

## Privacy

Nothing is collected. Bookmarks, themes and settings stay in the browser's extension storage. The only servers contacted are Roblox's own, plus GitHub if you open the community themes.

## License

[MIT](LICENSE)
