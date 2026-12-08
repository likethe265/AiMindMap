**English** | [简体中文](README.zh-CN.md)

# AI Mind Map (`ai-mindmap`)

> **Move beyond linear chat walls — let AI update its thinking in a node-based, logic-chain manner.**
>
> A zero-dependency MCP App mind-mapping plugin for **Antigravity IDE**: **left chat + right mind map** collaborative reasoning, automatic per-project `.mindmap.json` persistence, graph-aware ancestor-chain inheritance, one-click queue refresh into the active conversation, and automatic/manual Chinese–English UI switching.

![AI Mind Map Split-Pane Workspace](docs/images/demo-workspace.png)

---

## Why Node-Based, Logic-Chain AI Thinking?

![Linear Chat vs AI Mind Map Advantages](docs/images/demo-advantages.png)

Traditional linear chat threads break down on complex analysis: earlier premises get buried, changing one assumption forces you to restart the conversation, and parallel lines of inquiry tangle together.

`ai-mindmap` turns AI reasoning into an **incrementally updatable logic tree (Graph)**:

1. **Node-Based Incremental Updates (Recompute Locally, Never Start Over)**
   Each node is an independent reasoning unit. Edit a node's question, adjust its notes or `Extra Instruction`, and re-queue **just that node or branch** — the result updates in place with version history preserved while the rest of the tree stays intact.
2. **Logic-Chain Layer-by-Layer Deduction (Derived from Parent, Zero Chat-History Dependency)**
   When you ask a question on a child node, the AI does not rely on fragile chat memory. It receives the structured reasoning chain along `Root -> Upper Ancestors -> Direct Parent -> Current Node` — **the parent's conclusion directly becomes the child's premise**, even across brand-new chat sessions.
3. **Shared-Parent Reuse & Parent-Before-Child Wave Scheduling**
   Sibling nodes under the same parent share a single deduplicated `sharedAncestors` context and execute in parallel. If both a parent and its children are queued together, topological wave scheduling runs the parent first, writes back its `note` and `result`, and then runs the children with the parent's fresh conclusion.

---

## Key Features

- **Left Chat + Right Mind Map Workflow**
  Open the mind map in a project conversation's side pane (`aux_pane`), mark any node or marquee-selected batch as queued, and click **🚀 Refresh** (`Ctrl + Enter`) to send a refresh command directly to the active project conversation.
- **One Project, One `.mindmap.json` (Auto-Maintained)**
  Click the top-left project badge → **📂 Select Project Folder...** to pick any project directory; the plugin automatically creates, reads, and lock-protects `<project_root>/.mindmap.json`. Asking the AI to open the mind map in chat also binds the active project automatically.
- **Tiered Graph Context (60%–80% Token Savings)**
  - **Direct Parent**: receives `text + note + headline + detail` (up to 2,000 chars) for full reasoning continuity.
  - **Upper Ancestors**: receives compressed `text + note + headline` only, omitting long `detail` text.
- **Concise Notes on Canvas, Full Answers in Panel & Chat**
  Every node stores both a **concise summary note (<= 100 chars)** displayed on the canvas card and a **structured full answer** in the right-hand Detail Panel and chat thread.
- **Bilingual UI (Auto-Detect + Manual Toggle)**
  Automatically detects system language (`zh` / `en`) and provides a `中文 / EN` toggle button in the top-right HUD (persisted in `localStorage`).
- **Global-Mode Guard**
  Opening the plugin from the global sidebar shows a clean grid backdrop with instructions to open inside a project conversation (`Overview → Plugins → AI Mind Map`), preventing disconnected edits.

---

## Screenshots & Architecture

### 1. Node Detail Panel
Press `Space` on any node (or right-click → **Open Details**) to inspect/edit **Question**, **Notes**, **AI Answer** (with status badge, sources, and duration), **History**, and **Extra Instruction**:

![Node Detail Panel](docs/images/demo-detail-panel.png)

### 2. Graph-Aware Tiered Context & Wave Execution
![Graph-Aware Tiered Context Diagram](docs/images/demo-graph-flow.png)

---

## Installation

### Requirements
- **Python 3.10+** (zero third-party dependencies — standard library only)
- **`tkinter`** support (used for the native folder picker dialog; included with standard Windows/macOS Python)
- **Antigravity IDE**

### Setup

1. **Clone or download this repository**
   ```bash
   git clone https://github.com/<your-username>/AiMindMap.git
   ```

2. **Copy plugin files to Antigravity's plugins directory**
   - **Windows (PowerShell)**:
     ```powershell
     $src = "D:\Project\Github\AiMindMap"
     $dst = "$env:USERPROFILE\.gemini\config\plugins\ai-mindmap"
     New-Item -ItemType Directory -Force -Path $dst | Out-Null
     Copy-Item -Force "$src\plugin.json", "$src\mcp_config.json", "$src\mcp_server.py", "$src\mm.py", "$src\server.py" $dst
     Copy-Item -Recurse -Force "$src\assets", "$src\static", "$src\skills" $dst
     ```
   - **macOS / Linux**:
     ```bash
     mkdir -p ~/.gemini/config/plugins/ai-mindmap
     cp -r plugin.json mcp_config.json mcp_server.py mm.py server.py assets static skills ~/.gemini/config/plugins/ai-mindmap/
     ```

3. **Verify `mm.py` path in `skills/mindmap-ai/SKILL.md`**
   Ensure `SKILL.md` points to the `mm.py` inside your installed plugin directory (e.g. `~/.gemini/config/plugins/ai-mindmap/mm.py`).

4. **Enable the plugin in Antigravity**
   Enable **AI Mind Map (`ai-mindmap`)** in Antigravity's Plugins manager (if updating an existing install, toggle it off and back on to clear the cached MCP App webview).

---

## Quickstart Tutorial

1. **Open inside a Project Conversation**
   In any project conversation, open the right-side menu **Overview → Plugins → AI Mind Map** (or tell the AI `"Open mind map"`).
2. **Select Your Project Folder**
   Click the top-left project badge → **📂 Select Project Folder...** and pick your project root. All data is saved automatically to `<project_root>/.mindmap.json`.
3. **Build & Queue Nodes**
   Press `Tab` for child nodes and `Enter` for sibling nodes. Press `` ` `` (or `·`, or click `⏳`) on any node—or marquee-select multiple nodes—to queue them for AI reasoning.
4. **One-Click Refresh**
   Click **🚀 Refresh (N)** (or press `Ctrl + Enter`). The active project AI reads the tiered graph context, investigates using your project codebase/skills, writes back concise notes and full answers node by node, and replies in chat.

---

## Shortcuts & Controls

| Shortcut / Action | Description |
| :--- | :--- |
| `Tab` | Create child node |
| `Enter` | Create sibling node |
| `F2` / Double-click / Type | Edit node title (double-click summary to edit notes) |
| `Arrow keys` | Navigate selection |
| `Ctrl / Shift + Click` | Toggle / range multi-select |
| `Drag empty canvas` | Marquee multi-select |
| `Right-drag / Right-click` | Pan canvas / Open context menu |
| `Ctrl + Wheel` | Zoom canvas |
| `Ctrl + A` | Select all visible nodes |
| `F` | Center & zoom selection |
| `Delete` / `Backspace` | Delete selected node(s) |
| `` ` `` / `·` (below `Esc`) | Queue / unqueue node for AI |
| `Ctrl + Enter` | Send one-click refresh to active conversation |
| `Space` | Toggle right-side Detail Panel |
| `Ctrl + Z` / `Ctrl + Y` | Undo / Redo |

---

## Project Structure & CLI

```text
AiMindMap/
├── plugin.json               # Antigravity plugin manifest
├── mcp_config.json           # MCP server config (${PLUGIN_ROOT}, ${PLUGIN_DATA})
├── mcp_server.py             # Zero-dependency MCP App stdio server & bridge
├── mm.py                     # Mindmap store, file locking, project binding & graph queue CLI
├── server.py                 # Optional standalone HTTP server (python server.py)
├── assets/
│   └── logo.svg              # Plugin icon
├── docs/
│   └── images/               # README screenshots & architecture diagrams
├── skills/
│   └── mindmap-ai/SKILL.md   # Agent skill instructions for processing queued nodes
└── static/
    ├── index.html            # Mindmap UI markup
    ├── style.css             # Dark grid theme & panel styles
    └── app.js                # Canvas interactions, layout engine, i18n & MCP bridge client
```

### `mm.py` CLI Reference
```bash
# Mount a project's .mindmap.json
python mm.py mount --project <project_dir>

# Fetch current wave (with tiered sharedAncestors) and mark as running
python mm.py queued --start --file "<project_dir>/.mindmap.json"

# Write back result & concise summary note
python mm.py result <node_id> --headline "Short conclusion" --label Info --detail-file detail.txt --note-file note.txt --sources "Source1;Source2"
```

---

## License

MIT License
