#!/usr/bin/env python3
"""Zero-dependency MCP App stdio server for ai-mindmap (with mountable DB)."""

from __future__ import annotations

import json
import sys
import traceback
from pathlib import Path
from typing import Any

PLUGIN_DIR = Path(__file__).resolve().parent
if str(PLUGIN_DIR) not in sys.path:
    sys.path.insert(0, str(PLUGIN_DIR))

import mm  # noqa: E402
from server import merge_doc  # noqa: E402

APP_URI = "ui://mindmap/app.html"

MCP_BRIDGE_JS = r"""
(() => {
  let nextId = 1;
  const pending = new Map();
  let hostCapabilities = {};
  let readyCallbacks = [];
  let isReady = false;
  let resolveReady;
  const ready = new Promise((res) => { resolveReady = res; });

  function post(msg) {
    window.parent.postMessage(msg, "*");
  }

  function request(method, params) {
    const id = nextId++;
    const longTools = new Set(["app_pick_file", "app_pick_project"]);
    const timeoutMs = method === "tools/call" && params && longTools.has(params.name) ? 120000 : 20000;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      post({ jsonrpc: "2.0", id, method, params: params || {} });
      setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          reject(new Error("MCP request timeout: " + method));
        }
      }, timeoutMs);
    });
  }

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") return;
    if (msg.id !== undefined && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) {
        reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      } else {
        resolve(msg.result);
      }
    }
  });

  (async () => {
    try {
      const initRes = await request("ui/initialize", {
        protocolVersion: "2026-01-26",
        appInfo: { name: "ai-mindmap", version: "1.0.0" },
        appCapabilities: {},
      });
      hostCapabilities = (initRes && initRes.hostCapabilities) || {};
      post({ jsonrpc: "2.0", method: "ui/notifications/initialized", params: {} });
    } catch (e) {
      console.warn("MCP ui/initialize fallback:", e);
    } finally {
      isReady = true;
      resolveReady();
      for (const cb of readyCallbacks) {
        try { cb(); } catch {}
      }
      readyCallbacks = [];
    }
  })();

  window.__MCP_APP__ = {
    ready,
    canSendMessage() {
      return Boolean(hostCapabilities && hostCapabilities.message);
    },
    onHostReady(cb) {
      if (isReady) cb();
      else readyCallbacks.push(cb);
    },
    async callTool(name, args) {
      const res = await request("tools/call", { name, arguments: args || {} });
      if (res && res.isError) {
        const msg = res.content?.[0]?.text || "Tool call failed";
        throw new Error(msg);
      }
      if (res && res.structuredContent !== undefined) return res.structuredContent;
      const txt = res?.content?.[0]?.text;
      return txt ? JSON.parse(txt) : {};
    },
    async sendMessage(text) {
      return await request("ui/message", {
        role: "user",
        content: [{ type: "text", text: String(text) }],
      });
    },
  };
})();
"""


def build_app_html() -> str:
    static_dir = PLUGIN_DIR / "static"
    html = (static_dir / "index.html").read_text(encoding="utf-8")
    css = (static_dir / "style.css").read_text(encoding="utf-8")
    js = (static_dir / "app.js").read_text(encoding="utf-8")

    html = html.replace(
        '<link rel="stylesheet" href="/style.css" />',
        f"<style>\n{css}\n</style>",
    )
    html = html.replace(
        '<script src="/app.js"></script>',
        f"<script>\n{MCP_BRIDGE_JS}\n</script>\n  <script>\n{js}\n</script>",
    )
    return html


def count_queue_stats(doc: dict[str, Any]) -> tuple[int, int]:
    queued = 0
    running = 0
    for node, _, _ in mm.walk(doc.get("root") or {}):
        st = (node.get("ai") or {}).get("status")
        if st == "queued":
            queued += 1
        elif st == "running":
            running += 1
    return queued, running


TOOLS = [
    {
        "name": "open_mindmap",
        "title": mm.tr("AI 思维导图", "AI Mind Map"),
        "description": mm.tr(
            "在 Antigravity 侧边栏打开 AI 思维导图（每个项目固定沉淀为 <workspace>/.mindmap.json，支持一键发送「刷新导图队列」）。",
            "Open AI Mind Map in the Antigravity side pane (auto-persists to <workspace>/.mindmap.json and supports one-click queue refresh).",
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "workspace": {
                    "type": "string",
                    "description": mm.tr(
                        "推荐传入当前项目根目录，自动挂载/创建 <workspace>/.mindmap.json",
                        "Recommended: current project root directory; auto-mounts/creates <workspace>/.mindmap.json",
                    ),
                },
                "file": {
                    "type": "string",
                    "description": mm.tr(
                        "可选：显式指定要挂载并打开的 .mindmap.json 路径",
                        "Optional: explicit path to a .mindmap.json file to mount and open",
                    ),
                },
            },
            "additionalProperties": False,
        },
        "_meta": {
            "ui": {"resourceUri": APP_URI},
            "com.google.antigravity/ui": {
                "entrypoints": [
                    {"type": "aux_pane", "title": mm.tr("AI 思维导图", "AI Mind Map")},
                    {"type": "global", "title": mm.tr("AI 思维导图", "AI Mind Map")},
                ]
            },
        },
    },
    {
        "name": "mount_mindmap",
        "title": mm.tr("挂载导图数据库", "Mount Mindmap Database"),
        "description": mm.tr(
            "查看当前挂载的 .mindmap.json 路径，或切换到指定项目/路径的导图数据库。",
            "Show the currently mounted .mindmap.json path, or switch to another project/path.",
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "workspace": {
                    "type": "string",
                    "description": mm.tr(
                        "可选：传入项目根目录，自动挂载 <workspace>/.mindmap.json",
                        "Optional: project root directory to auto-mount <workspace>/.mindmap.json",
                    ),
                },
                "file": {
                    "type": "string",
                    "description": mm.tr(
                        "留空则查看当前挂载；传入路径则切换挂载（不存在会自动创建）",
                        "Leave empty to inspect current mount; pass a path to switch (auto-created if missing)",
                    ),
                },
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "app_get_rev",
        "title": "Get mindmap revision",
        "description": "Internal app tool for polling mindmap revision.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
        "_meta": {"ui": {"visibility": ["app"]}},
    },
    {
        "name": "app_get_doc",
        "title": "Get mindmap document",
        "description": "Internal app tool for loading mindmap document.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
        "_meta": {"ui": {"visibility": ["app"]}},
    },
    {
        "name": "app_save_doc",
        "title": "Save mindmap document",
        "description": "Internal app tool for saving mindmap document.",
        "inputSchema": {
            "type": "object",
            "properties": {"doc": {"type": "object"}},
            "required": ["doc"],
            "additionalProperties": False,
        },
        "_meta": {"ui": {"visibility": ["app"]}},
    },
    {
        "name": "app_queue",
        "title": "Queue mindmap nodes",
        "description": "Internal app tool for queuing or unqueuing mindmap nodes.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "nodeId": {"type": "string"},
                "nodeIds": {"type": "array", "items": {"type": "string"}},
                "scope": {"type": "string"},
                "action": {"type": "string"},
            },
            "additionalProperties": False,
        },
        "_meta": {"ui": {"visibility": ["app"]}},
    },
    {
        "name": "app_mount",
        "title": "Mount mindmap database",
        "description": "Internal app tool for reading or switching mounted project/.mindmap.json database.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "workspace": {"type": "string"},
                "file": {"type": "string"},
            },
            "additionalProperties": False,
        },
        "_meta": {"ui": {"visibility": ["app"]}},
    },
    {
        "name": "app_pick_project",
        "title": "Pick project folder",
        "description": "Internal app tool for selecting a project folder and auto-mounting its .mindmap.json.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
        "_meta": {"ui": {"visibility": ["app"]}},
    },
    {
        "name": "app_pick_file",
        "title": "Pick mindmap JSON file",
        "description": "Internal app tool for opening native file picker to select or create a .mindmap.json file.",
        "inputSchema": {
            "type": "object",
            "properties": {"mode": {"type": "string", "enum": ["open", "save"]}},
            "additionalProperties": False,
        },
        "_meta": {"ui": {"visibility": ["app"]}},
    },
    {
        "name": "app_list_dir",
        "title": "List directory for mindmap files",
        "description": "Internal app tool for browsing directories and .json files.",
        "inputSchema": {
            "type": "object",
            "properties": {"dir": {"type": "string"}},
            "additionalProperties": False,
        },
        "_meta": {"ui": {"visibility": ["app"]}},
    },
]


def handle_tool_call(name: str, args: dict[str, Any]) -> dict[str, Any]:
    if name == "open_mindmap":
        target = str(args.get("file") or "").strip()
        workspace = str(args.get("workspace") or "").strip()
        if target:
            mm.set_mount(target)
        elif workspace:
            proj = mm.detect_project_file(workspace)
            if proj:
                mm.set_mount(proj)
        else:
            proj = mm.detect_project_file()
            if proj and proj.exists():
                mm.set_mount(proj)
        data_file = mm.resolve_default_file()
        doc = mm.load(data_file)
        queued, running = count_queue_stats(doc)
        summary = mm.tr(
            f"已打开 AI 思维导图（挂载：{data_file}），当前排队 {queued} 个、分析中 {running} 个。",
            f"Opened AI Mind Map (mounted: {data_file}), queued: {queued}, running: {running}.",
        )
        return {
            "content": [{"type": "text", "text": summary}],
            "structuredContent": {"rev": doc.get("rev", 1), "queued": queued, "running": running, "file": str(data_file)},
        }

    if name in ("mount_mindmap", "app_mount"):
        target = str(args.get("file") or "").strip()
        workspace = str(args.get("workspace") or "").strip()
        if target:
            info = mm.set_mount(target)
        elif workspace:
            proj = mm.detect_project_file(workspace)
            info = mm.set_mount(proj) if proj else mm.get_mount_info()
        else:
            info = mm.get_mount_info()
        return {
            "content": [{"type": "text", "text": json.dumps(info, ensure_ascii=False)}],
            "structuredContent": info,
        }

    if name == "app_pick_project":
        active_path = Path(mm.get_mount_info()["active"])
        res = mm.pick_project_dir(initial_dir=str(active_path.parent))
        return {
            "content": [{"type": "text", "text": json.dumps(res, ensure_ascii=False)}],
            "structuredContent": res,
        }

    if name == "app_pick_file":
        mode = str(args.get("mode") or "open").strip()
        active_path = Path(mm.get_mount_info()["active"])
        res = mm.pick_json_file(mode=mode, initial_dir=str(active_path.parent))
        return {
            "content": [{"type": "text", "text": json.dumps(res, ensure_ascii=False)}],
            "structuredContent": res,
        }

    if name == "app_list_dir":
        dir_path = str(args.get("dir") or "").strip()
        res = mm.list_dir(dir_path)
        return {
            "content": [{"type": "text", "text": json.dumps(res, ensure_ascii=False)}],
            "structuredContent": res,
        }

    data_file = mm.resolve_default_file()

    if name == "app_get_rev":
        doc = mm.load(data_file)
        queued, running = count_queue_stats(doc)
        payload = {
            "rev": doc.get("rev", 1),
            "file": data_file.name,
            "filePath": str(data_file),
            "queued": queued,
            "running": running,
        }
        return {"content": [{"type": "text", "text": json.dumps(payload, ensure_ascii=False)}], "structuredContent": payload}

    if name == "app_get_doc":
        doc = mm.load(data_file)
        info = mm.get_mount_info()
        payload = {
            "doc": doc,
            "fileName": data_file.name,
            "filePath": str(data_file),
            "recent": info.get("recent", []),
        }
        return {"content": [{"type": "text", "text": json.dumps(payload, ensure_ascii=False)}], "structuredContent": payload}

    if name == "app_save_doc":
        incoming = args.get("doc")
        if not isinstance(incoming, dict) or not isinstance(incoming.get("root"), dict):
            return {"isError": True, "content": [{"type": "text", "text": "Invalid document payload"}]}
        with mm.locked(data_file):
            disk_doc = mm.load(data_file)
            merged = merge_doc(incoming, disk_doc)
            saved = mm.save(data_file, merged)
        payload = {"rev": saved["rev"]}
        return {"content": [{"type": "text", "text": json.dumps(payload)}], "structuredContent": payload}

    if name == "app_queue":
        action = args.get("action", "queue")
        if action not in ("queue", "unqueue"):
            return {"isError": True, "content": [{"type": "text", "text": "Invalid action"}]}
        node_ids = args.get("nodeIds")
        node_id = args.get("nodeId")
        scope = args.get("scope", "branch")
        with mm.locked(data_file):
            doc = mm.load(data_file)
            count = 0
            if isinstance(node_ids, list) and len(node_ids) > 0:
                for nid in node_ids:
                    try:
                        count += mm.queue_node(doc, str(nid)) if action == "queue" else mm.unqueue_node(doc, str(nid))
                    except KeyError:
                        continue
            elif node_id:
                if action == "queue":
                    count = mm.queue_node(doc, str(node_id)) if scope == "node" else mm.queue_subtree(doc, str(node_id))
                else:
                    count = mm.unqueue_node(doc, str(node_id)) if scope == "node" else mm.unqueue_subtree(doc, str(node_id))
            else:
                return {"isError": True, "content": [{"type": "text", "text": "nodeId or nodeIds required"}]}
            saved = mm.save(data_file, doc)
        payload = {"rev": saved["rev"], "count": count}
        return {"content": [{"type": "text", "text": json.dumps(payload)}], "structuredContent": payload}

    return {"isError": True, "content": [{"type": "text", "text": f"Unknown tool: {name}"}]}


def send_response(obj: dict[str, Any]) -> None:
    line = json.dumps(obj, ensure_ascii=False) + "\n"
    sys.stdout.buffer.write(line.encode("utf-8"))
    sys.stdout.buffer.flush()


def main() -> None:
    while True:
        raw = sys.stdin.buffer.readline()
        if not raw:
            break
        text = raw.decode("utf-8", errors="replace").strip()
        if not text:
            continue
        try:
            req = json.loads(text)
        except json.JSONDecodeError:
            continue
        req_id = req.get("id")
        method = req.get("method", "")
        params = req.get("params") or {}

        if req_id is None:
            continue

        try:
            if method == "initialize":
                proto = params.get("protocolVersion") or "2024-11-05"
                send_response(
                    {
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "result": {
                            "protocolVersion": proto,
                            "capabilities": {"tools": {}, "resources": {}},
                            "serverInfo": {"name": "ai-mindmap", "version": "1.0.0"},
                        },
                    }
                )
            elif method == "ping":
                send_response({"jsonrpc": "2.0", "id": req_id, "result": {}})
            elif method == "tools/list":
                send_response({"jsonrpc": "2.0", "id": req_id, "result": {"tools": TOOLS}})
            elif method == "tools/call":
                result = handle_tool_call(params.get("name", ""), params.get("arguments") or {})
                send_response({"jsonrpc": "2.0", "id": req_id, "result": result})
            elif method == "resources/list":
                send_response(
                    {
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "result": {
                            "resources": [
                                {
                                    "uri": APP_URI,
                                    "name": mm.tr("AI 思维导图", "AI Mind Map"),
                                    "mimeType": "text/html;profile=mcp-app",
                                }
                            ]
                        },
                    }
                )
            elif method == "resources/read":
                uri = params.get("uri", "")
                if uri != APP_URI:
                    send_response(
                        {
                            "jsonrpc": "2.0",
                            "id": req_id,
                            "error": {"code": -32602, "message": f"Unknown resource: {uri}"},
                        }
                    )
                else:
                    html = build_app_html()
                    send_response(
                        {
                            "jsonrpc": "2.0",
                            "id": req_id,
                            "result": {
                                "contents": [
                                    {
                                        "uri": APP_URI,
                                        "mimeType": "text/html;profile=mcp-app",
                                        "text": html,
                                    }
                                ]
                            },
                        }
                    )
            else:
                send_response(
                    {
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "error": {"code": -32601, "message": f"Method not found: {method}"},
                    }
                )
        except Exception as exc:
            traceback.print_exc(file=sys.stderr)
            send_response(
                {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32603, "message": str(exc)},
                }
            )


if __name__ == "__main__":
    main()
