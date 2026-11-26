# Code Diff & Merge

A lightweight, local-first web application for comparing two versions of source code (**MAIN** vs **PRODUCTION**), reviewing aligned line-level and word-level differences, selectively merging individual change blocks, and exporting the final merged result.

Designed for ERP developers comparing SQL stored procedures alongside TypeScript, Angular, HTML, CSS/SCSS, C#, JSON, XML, and plain text — with **zero backend**, **zero external dependencies**, and **zero cloud uploads**.

## Quick Start

Requires **Node.js 18+** (no `npm install` required).

```bash
# 1. Start the local server (serves at http://127.0.0.1:4173)
npm start

# 2. Run the automated test suite (21 tests)
npm test

# 3. Run the 10,000-line SQL stored procedure benchmark
npm run benchmark
```

You can also customize the port:

```bash
PORT=3000 npm start
```

## Key Features

- **Side-by-Side Source Editors**: Independent `MAIN` and `PRODUCTION` editors with synchronized scrolling after comparison, line numbers, syntax highlighting for 12 languages, Copy, Clear, and Swap controls.
- **Line & Word-Level Diff Engine**: Custom Myers `O(ND)` diff algorithm with non-destructive whitespace options (*Ignore indentation*, *Ignore trailing whitespace*, *Ignore blank lines*) that never mutate your original source code.
- **Selective Per-Block Merge**: Choose `Take Main` or `Take Production` on every change block independently, navigate with `Prev` / `Next` / jump dropdown, or use `Select All Main`, `Select All Production`, and `Reset Decisions`.
- **Full Merge History**: Multi-step `Undo` and `Redo` across individual and bulk merge decisions.
- **Independent Editable Merged Output**: Edit the merged result directly with syntax highlighting, manual-edit protection, `Copy Merged`, and `Download` with language-matched file extensions (`.sql`, `.ts`, `.js`, `.html`, `.css`, `.scss`, `.cs`, `.json`, `.xml`, `.txt`).
- **Privacy First**: All diffing, merging, and exporting stay in browser memory. Nothing is sent over the network or written to `localStorage`/`sessionStorage`.

## Project Structure

```text
code-diff-merge/
├── index.html
├── package.json
├── server.js
├── src/
│   ├── app.js
│   ├── components/
│   │   ├── codeEditor.js
│   │   └── diffViewer.js
│   ├── config/
│   │   ├── languages.js
│   │   └── samples.js
│   ├── engine/
│   │   ├── diffEngine.js
│   │   ├── mergeEngine.js
│   │   └── syntaxHighlighter.js
│   └── styles/
│       └── main.css
└── tests/
    ├── diffMerge.test.js
    └── benchmark.js
```
