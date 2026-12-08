#!/usr/bin/env python3
"""Zero-dependency HTTP server for ai-mindmap."""

from __future__ import annotations

import argparse
import json
import mimetypes
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

APP_DIR = Path(__file__).resolve().parent
STATIC_DIR = APP_DIR / "static"
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

import mm  # noqa: E402


def _collect_disk_ai(doc: dict[str, Any]) -> dict[str, dict[str, Any]]:
    ai_map: dict[str, dict[str, Any]] = {}
    root = doc.get("root")
    if not root:
        return ai_map
    for node, _, _ in mm.walk(root):
        nid = node.get("id")
        ai = node.get("ai")
        if nid and isinstance(ai, dict):
            ai_map[nid] = ai
    return ai_map


def _merge_node(node: dict[str, Any], disk_ai_map: dict[str, dict[str, Any]]) -> dict[str, Any]:
    ai = node.get("ai")
    if isinstance(ai, dict):
        nid = node.get("id")
        disk_ai = disk_ai_map.get(nid) if nid else None
        if disk_ai is not None:
            merged_ai = {
                "instruction": str(ai.get("instruction") or ""),
                "status": disk_ai.get("status", "idle"),
                "result": disk_ai.get("result"),
                "error": disk_ai.get("error", ""),
                "history": list(disk_ai.get("history") or []),
            }
            if disk_ai.get("queuedAt"):
                merged_ai["queuedAt"] = disk_ai["queuedAt"]
            if disk_ai.get("startedAt"):
                merged_ai["startedAt"] = disk_ai["startedAt"]
            node["ai"] = merged_ai
        else:
            node["ai"] = {
                "instruction": str(ai.get("instruction") or ""),
                "status": "idle",
                "result": None,
                "error": "",
                "history": [],
            }
    else:
        node.pop("ai", None)

    children = node.get("children")
    if isinstance(children, list):
        node["children"] = [_merge_node(c, disk_ai_map) for c in children if isinstance(c, dict)]
    else:
        node["children"] = []
    return node


def merge_doc(incoming: dict[str, Any], disk_doc: dict[str, Any]) -> dict[str, Any]:
    """Keep UI structure/text/note/instruction while preserving disk AI execution fields."""
    disk_ai_map = _collect_disk_ai(disk_doc)
    merged = {
        "version": incoming.get("version", disk_doc.get("version", 1)),
        "rev": disk_doc.get("rev", 0),
        "updatedAt": disk_doc.get("updatedAt", ""),
        "root": _merge_node(dict(incoming["root"]), disk_ai_map),
    }
    return merged


def make_handler(fixed_file: Path | None = None):
    def get_data_file() -> Path:
        return fixed_file if fixed_file is not None else mm.resolve_default_file()

    class MindmapHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args: Any) -> None:
            # Keep logs concise: omit noisy 200 rev polling
            msg = format % args
            if "/api/rev" in msg and " 200 " in msg:
                return
            sys.stderr.write(f"[{self.log_date_time_string()}] {msg}\n")

        def _send_json(self, status: int, payload: Any) -> None:
            data_file = get_data_file()
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Mindmap-File", data_file.name)
            self.end_headers()
            self.wfile.write(body)

        def _read_json_body(self) -> Any:
            length = int(self.headers.get("Content-Length", "0") or 0)
            if length <= 0:
                return {}
            raw = self.rfile.read(length)
            return json.loads(raw.decode("utf-8"))

        def _serve_static(self, rel_path: str) -> None:
            clean = rel_path.lstrip("/") or "index.html"
            if clean.startswith("static/"):
                clean = clean[len("static/"):]
            target = (STATIC_DIR / clean).resolve()
            if not str(target).startswith(str(STATIC_DIR.resolve())) or not target.is_file():
                self.send_error(HTTPStatus.NOT_FOUND, "Not Found")
                return
            ctype, _ = mimetypes.guess_type(str(target))
            if not ctype:
                ctype = "application/octet-stream"
            if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
                ctype = f"{ctype}; charset=utf-8"
            data = target.read_bytes()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path
            data_file = get_data_file()
            try:
                if path == "/api/rev":
                    doc = mm.load(data_file)
                    self._send_json(HTTPStatus.OK, {"rev": doc.get("rev", 0), "file": data_file.name, "filePath": str(data_file)})
                elif path == "/api/doc":
                    doc = mm.load(data_file)
                    self._send_json(HTTPStatus.OK, doc)
                elif path == "/api/mount":
                    self._send_json(HTTPStatus.OK, mm.get_mount_info())
                else:
                    self._serve_static(path)
            except FileNotFoundError:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Data file not found: {data_file}"})
            except Exception as exc:
                self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(exc)})

        def do_PUT(self) -> None:
            parsed = urlparse(self.path)
            if parsed.path != "/api/doc":
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not Found"})
                return
            data_file = get_data_file()
            try:
                body = self._read_json_body()
                incoming = body.get("doc") if isinstance(body, dict) and "doc" in body else body
                if not isinstance(incoming, dict) or not isinstance(incoming.get("root"), dict):
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid document payload"})
                    return
                with mm.locked(data_file):
                    disk_doc = mm.load(data_file)
                    merged = merge_doc(incoming, disk_doc)
                    saved = mm.save(data_file, merged)
                self._send_json(HTTPStatus.OK, {"rev": saved["rev"]})
            except Exception as exc:
                self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(exc)})

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            if parsed.path == "/api/mount":
                try:
                    body = self._read_json_body()
                    target = str(body.get("file") or "").strip() if isinstance(body, dict) else ""
                    workspace = str(body.get("workspace") or "").strip() if isinstance(body, dict) else ""
                    if target:
                        info = mm.set_mount(target)
                    elif workspace:
                        proj = mm.detect_project_file(workspace)
                        info = mm.set_mount(proj) if proj else mm.get_mount_info()
                    else:
                        info = mm.get_mount_info()
                    self._send_json(HTTPStatus.OK, info)
                except Exception as exc:
                    self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(exc)})
                return
            if parsed.path == "/api/pick-project":
                try:
                    active_path = Path(mm.get_mount_info()["active"])
                    res = mm.pick_project_dir(initial_dir=str(active_path.parent))
                    self._send_json(HTTPStatus.OK, res)
                except Exception as exc:
                    self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(exc)})
                return
            if parsed.path == "/api/pick-file":
                try:
                    body = self._read_json_body()
                    mode = str(body.get("mode") or "open").strip() if isinstance(body, dict) else "open"
                    active_path = Path(mm.get_mount_info()["active"])
                    res = mm.pick_json_file(mode=mode, initial_dir=str(active_path.parent))
                    self._send_json(HTTPStatus.OK, res)
                except Exception as exc:
                    self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(exc)})
                return
            if parsed.path == "/api/list-dir":
                try:
                    body = self._read_json_body()
                    dir_path = str(body.get("dir") or "").strip() if isinstance(body, dict) else ""
                    res = mm.list_dir(dir_path)
                    self._send_json(HTTPStatus.OK, res)
                except Exception as exc:
                    self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(exc)})
                return
            if parsed.path != "/api/queue":
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not Found"})
                return
            data_file = get_data_file()
            try:
                body = self._read_json_body()
                node_ids = body.get("nodeIds") if isinstance(body, dict) else None
                node_id = body.get("nodeId") if isinstance(body, dict) else None
                action = body.get("action", "queue") if isinstance(body, dict) else "queue"
                if action not in ("queue", "unqueue"):
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid action"})
                    return
                if isinstance(node_ids, list) and len(node_ids) > 0:
                    with mm.locked(data_file):
                        doc = mm.load(data_file)
                        count = 0
                        for nid in node_ids:
                            try:
                                if action == "queue":
                                    count += mm.queue_node(doc, str(nid))
                                else:
                                    count += mm.unqueue_node(doc, str(nid))
                            except KeyError:
                                continue
                        saved = mm.save(data_file, doc)
                    self._send_json(HTTPStatus.OK, {"rev": saved["rev"], "count": count})
                    return
                if not node_id:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": "nodeId is required"})
                    return
                scope = body.get("scope", "branch")
                if scope not in ("node", "branch"):
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid scope"})
                    return
                with mm.locked(data_file):
                    doc = mm.load(data_file)
                    if action == "queue":
                        count = mm.queue_node(doc, str(node_id)) if scope == "node" else mm.queue_subtree(doc, str(node_id))
                    else:
                        count = mm.unqueue_node(doc, str(node_id)) if scope == "node" else mm.unqueue_subtree(doc, str(node_id))
                    saved = mm.save(data_file, doc)
                self._send_json(HTTPStatus.OK, {"rev": saved["rev"], "count": count})
            except KeyError as exc:
                self._send_json(HTTPStatus.NOT_FOUND, {"error": str(exc)})
            except Exception as exc:
                self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(exc)})

    return MindmapHandler


def main() -> None:
    parser = argparse.ArgumentParser(description="ai-mindmap HTTP server")
    parser.add_argument("--file", default="", help="Optional fixed .mindmap.json path (defaults to mounted DB)")
    parser.add_argument("--port", type=int, default=8765, help="Port to listen on (127.0.0.1)")
    args = parser.parse_args()

    fixed_file = Path(args.file).resolve() if args.file else None
    if fixed_file and not fixed_file.exists():
        raise SystemExit(f"Data file does not exist: {fixed_file}")

    active_file = fixed_file or mm.resolve_default_file()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), make_handler(fixed_file))
    print(f"ai-mindmap running at http://127.0.0.1:{args.port} (file: {active_file})", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
