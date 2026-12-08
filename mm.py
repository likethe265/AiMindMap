#!/usr/bin/env python3
"""Shared library and CLI for ai-mindmap data files."""

from __future__ import annotations

import argparse
import contextlib
import datetime as dt
import json
import locale
import os
import string
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Iterator

if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:
        pass

PLUGIN_DATA_DIR = Path(
    os.environ.get("AI_MINDMAP_PLUGIN_DATA")
    or (Path.home() / ".gemini" / "config" / "plugin-data" / "ai-mindmap")
).resolve()
MOUNT_CONFIG = PLUGIN_DATA_DIR / "mount.json"
DEFAULT_FILE = PLUGIN_DATA_DIR / "default.mindmap.json"
LOCK_TIMEOUT_SEC = 5.0
STALE_LOCK_SEC = 10.0
MAX_HISTORY = 5


def detect_lang() -> str:
    """Detect system UI language ('zh' or 'en')."""
    override = os.environ.get("AI_MINDMAP_LANG", "").strip().lower()
    if override.startswith("zh"):
        return "zh"
    if override.startswith("en"):
        return "en"
    if sys.platform == "win32":
        try:
            import ctypes

            lang_id = ctypes.windll.kernel32.GetUserDefaultUILanguage()
            if (lang_id & 0x3FF) == 0x04:
                return "zh"
            return "en"
        except Exception:
            pass
    for env_key in ("LC_ALL", "LC_MESSAGES", "LANG"):
        val = os.environ.get(env_key, "").strip().lower()
        if val:
            return "zh" if val.startswith("zh") else "en"
    try:
        loc = locale.getlocale()[0] or ""
        if loc.lower().startswith("zh") or "chinese" in loc.lower():
            return "zh"
    except Exception:
        pass
    return "en"


def tr(zh: str, en: str) -> str:
    """Return localized string based on detected system language."""
    return zh if detect_lang() == "zh" else en


def ensure_db_file(path: Path) -> Path:
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        init_doc = {
            "version": 1,
            "rev": 1,
            "root": {
                "id": "root",
                "text": tr("中心主题", "Central Topic"),
                "note": "",
                "collapsed": False,
                "children": [],
            },
        }
        path.write_text(json.dumps(init_doc, ensure_ascii=False, indent=2), encoding="utf-8")
    return path


def get_mount_info() -> dict[str, Any]:
    active = ""
    recent: list[str] = []
    if MOUNT_CONFIG.exists():
        try:
            data = json.loads(MOUNT_CONFIG.read_text(encoding="utf-8-sig"))
            active = str(data.get("active") or "").strip()
            recent = [str(x).strip() for x in (data.get("recent") or []) if str(x).strip()]
        except Exception:
            pass
    env_file = os.environ.get("MINDMAP_FILE", "").strip()
    if env_file:
        active = str(Path(env_file).resolve())
    if not active:
        active = str(DEFAULT_FILE)
    if active not in recent:
        recent.insert(0, active)
    return {"active": active, "recent": recent[:10]}


def resolve_default_file() -> Path:
    info = get_mount_info()
    target = Path(info["active"]).resolve()
    return ensure_db_file(target)


def set_mount(file_path: str | Path) -> dict[str, Any]:
    target = ensure_db_file(Path(file_path).expanduser().resolve())
    info = get_mount_info()
    active_str = str(target)
    recent = [active_str] + [r for r in info["recent"] if r != active_str]
    new_info = {"active": active_str, "recent": recent[:10]}
    MOUNT_CONFIG.parent.mkdir(parents=True, exist_ok=True)
    MOUNT_CONFIG.write_text(json.dumps(new_info, ensure_ascii=False, indent=2), encoding="utf-8")
    return new_info


def detect_project_file(workspace_dir: str | Path | None = None) -> Path | None:
    """Return `<workspace>/.mindmap.json` if workspace_dir (or cwd) looks like a project directory."""
    try:
        base = Path(workspace_dir).expanduser().resolve() if workspace_dir else Path.cwd().resolve()
    except Exception:
        return None
    if not base.exists() or not base.is_dir():
        return None
    if workspace_dir is None:
        excluded = {
            Path.home().resolve(),
            PLUGIN_DATA_DIR.resolve(),
            Path(__file__).resolve().parent,
        }
        if base in excluded or base.parent == base:
            return None
        if sys.platform == "win32" and base.name.lower() in {"system32", "syswow64", "windows"}:
            return None
    return base / ".mindmap.json"


def list_dir(dir_path: str = "") -> dict[str, Any]:
    """List subdirectories and .json files for the built-in mindmap file browser."""
    raw = str(dir_path or "").strip()
    if raw == "__drives__":
        entries: list[dict[str, Any]] = []
        if sys.platform == "win32":
            for letter in string.ascii_uppercase:
                root = Path(f"{letter}:\\")
                if root.exists():
                    entries.append({"name": f"{letter}:\\", "path": str(root), "isDir": True})
        else:
            entries.append({"name": "/", "path": "/", "isDir": True})
        return {"dir": "__drives__", "parent": "", "entries": entries, "defaultDir": str(PLUGIN_DATA_DIR)}

    if not raw:
        active = Path(get_mount_info()["active"])
        target = active.parent if active.parent.exists() else Path.home()
    else:
        target = Path(raw).expanduser()
        if target.is_file():
            target = target.parent
    target = target.resolve()
    if not target.exists() or not target.is_dir():
        target = Path.home().resolve()

    dirs: list[dict[str, Any]] = []
    files: list[dict[str, Any]] = []
    skip_names = {"__pycache__", "$RECYCLE.BIN", "System Volume Information", "node_modules"}
    try:
        for item in target.iterdir():
            name = item.name
            if name in skip_names or name.startswith("."):
                continue
            try:
                if item.is_dir():
                    dirs.append({"name": name, "path": str(item), "isDir": True})
                elif item.is_file() and name.lower().endswith(".json"):
                    files.append({"name": name, "path": str(item), "isDir": False})
            except OSError:
                continue
    except OSError as exc:
        return {
            "dir": str(target),
            "parent": str(target.parent) if target.parent != target else "__drives__",
            "entries": [],
            "error": str(exc),
            "defaultDir": str(PLUGIN_DATA_DIR),
        }

    dirs.sort(key=lambda x: x["name"].lower())
    files.sort(key=lambda x: (0 if x["name"].lower().endswith(".mindmap.json") else 1, x["name"].lower()))
    parent = str(target.parent) if target.parent != target else "__drives__"
    return {
        "dir": str(target),
        "parent": parent,
        "entries": dirs + files,
        "defaultDir": str(PLUGIN_DATA_DIR),
    }


def pick_json_file(mode: str = "open", initial_dir: str = "") -> dict[str, Any]:
    """Open a native OS file dialog in a subprocess and return the selected JSON path."""
    init_dir = str(Path(initial_dir).expanduser().resolve()) if initial_dir and Path(initial_dir).exists() else str(Path.home())
    is_save = mode == "save"
    ft_json = tr("JSON 文件", "JSON Files")
    ft_all = tr("所有文件", "All Files")
    title_save = tr("新建/选择导图数据库", "New / Select Mindmap JSON")
    title_open = tr("选择导图数据库 (.mindmap.json / .json)", "Select Mindmap JSON (.mindmap.json / .json)")
    script = (
        "import sys, tkinter as tk\n"
        "from tkinter import filedialog\n"
        "if sys.platform == 'win32':\n"
        "    try: sys.stdout.reconfigure(encoding='utf-8')\n"
        "    except Exception: pass\n"
        "root = tk.Tk()\n"
        "root.withdraw()\n"
        "try: root.attributes('-topmost', True)\n"
        "except Exception: pass\n"
        f"init_dir = {init_dir!r}\n"
        f"filetypes = [('Mindmap JSON', '*.mindmap.json'), ({ft_json!r}, '*.json'), ({ft_all!r}, '*.*')]\n"
        + (
            f"path = filedialog.asksaveasfilename(parent=root, title={title_save!r}, initialdir=init_dir, initialfile='mindmap.mindmap.json', defaultextension='.mindmap.json', filetypes=filetypes)\n"
            if is_save
            else f"path = filedialog.askopenfilename(parent=root, title={title_open!r}, initialdir=init_dir, filetypes=filetypes)\n"
        )
        + "root.destroy()\n"
        "print(path or '')\n"
    )
    try:
        proc = subprocess.run(
            [sys.executable, "-c", script],
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=120,
        )
    except subprocess.TimeoutExpired:
        return {"path": "", "cancelled": True, "error": tr("文件选择超时", "File selection timed out")}
    except Exception as exc:
        return {"path": "", "cancelled": True, "error": str(exc)}

    if proc.returncode != 0:
        err = (proc.stderr or "").strip() or f"exit code {proc.returncode}"
        return {"path": "", "cancelled": True, "error": err}

    selected = (proc.stdout or "").strip()
    if not selected:
        return {"path": "", "cancelled": True}
    return {"path": str(Path(selected).resolve()), "cancelled": False}


def pick_project_dir(initial_dir: str = "") -> dict[str, Any]:
    """Open a native OS folder picker in a subprocess and return the selected project directory."""
    init_dir = str(Path(initial_dir).expanduser().resolve()) if initial_dir and Path(initial_dir).exists() else str(Path.home())
    title_dir = tr("选择项目文件夹（自动维护 .mindmap.json）", "Select Project Folder (auto-manages .mindmap.json)")
    script = (
        "import sys, tkinter as tk\n"
        "from tkinter import filedialog\n"
        "if sys.platform == 'win32':\n"
        "    try: sys.stdout.reconfigure(encoding='utf-8')\n"
        "    except Exception: pass\n"
        "root = tk.Tk()\n"
        "root.withdraw()\n"
        "try: root.attributes('-topmost', True)\n"
        "except Exception: pass\n"
        f"init_dir = {init_dir!r}\n"
        f"path = filedialog.askdirectory(parent=root, title={title_dir!r}, initialdir=init_dir, mustexist=True)\n"
        "root.destroy()\n"
        "print(path or '')\n"
    )
    try:
        proc = subprocess.run(
            [sys.executable, "-c", script],
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=120,
        )
    except subprocess.TimeoutExpired:
        return {"dir": "", "cancelled": True, "error": tr("目录选择超时", "Folder selection timed out")}
    except Exception as exc:
        return {"dir": "", "cancelled": True, "error": str(exc)}

    if proc.returncode != 0:
        err = (proc.stderr or "").strip() or f"exit code {proc.returncode}"
        return {"dir": "", "cancelled": True, "error": err}

    selected = (proc.stdout or "").strip()
    if not selected:
        return {"dir": "", "cancelled": True}
    proj_dir = Path(selected).resolve()
    return {"dir": str(proj_dir), "file": str(proj_dir / ".mindmap.json"), "cancelled": False}


def now_iso() -> str:
    return dt.datetime.now().astimezone().isoformat(timespec="seconds")


@contextlib.contextmanager
def locked(path: str | Path) -> Iterator[None]:
    """Acquire an inter-process lock file `<file>.lock` around read-modify-write."""
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    lock_path = Path(f"{target}.lock")
    deadline = time.monotonic() + LOCK_TIMEOUT_SEC
    fd: int | None = None

    while True:
        try:
            fd = os.open(str(lock_path), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.write(fd, f"{os.getpid()}\n".encode("ascii"))
            os.close(fd)
            fd = None
            break
        except FileExistsError:
            try:
                mtime = lock_path.stat().st_mtime
                if time.time() - mtime > STALE_LOCK_SEC:
                    lock_path.unlink(missing_ok=True)
                    continue
            except FileNotFoundError:
                continue
            if time.monotonic() >= deadline:
                raise TimeoutError(f"Timed out waiting for lock: {lock_path}")
            time.sleep(0.05)

    try:
        yield
    finally:
        if fd is not None:
            try:
                os.close(fd)
            except OSError:
                pass
        try:
            lock_path.unlink(missing_ok=True)
        except OSError:
            pass


def load(path: str | Path) -> dict[str, Any]:
    """Load mindmap JSON document from disk."""
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def _atomic_write(target: Path, payload: str) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = target.with_name(f"{target.name}.{os.getpid()}.tmp")
    with open(tmp_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(payload)
        f.flush()
        os.fsync(f.fileno())

    # Retry briefly on Windows if antivirus or another reader briefly holds the target.
    for attempt in range(10):
        try:
            os.replace(tmp_path, target)
            return
        except PermissionError:
            if attempt == 9:
                tmp_path.unlink(missing_ok=True)
                raise
            time.sleep(0.05)


def write_js_mirror(json_path: str | Path, doc: dict[str, Any]) -> Path:
    """Write companion `.js` file so `file://` HTML can load latest data without a server."""
    target = Path(json_path)
    js_path = target.with_suffix(".js") if target.suffix == ".json" else Path(f"{target}.js")
    payload = "window.MINDMAP_FILE_DATA = " + json.dumps(doc, ensure_ascii=False, indent=2) + ";\n"
    _atomic_write(js_path, payload)
    return js_path


def save(path: str | Path, doc: dict[str, Any]) -> dict[str, Any]:
    """Increment rev, update updatedAt, and atomically write `.json` and companion `.js`."""
    target = Path(path)
    doc["rev"] = int(doc.get("rev", 0)) + 1
    doc["updatedAt"] = now_iso()
    payload = json.dumps(doc, ensure_ascii=False, indent=2) + "\n"
    _atomic_write(target, payload)
    write_js_mirror(target, doc)
    return doc


def walk(
    node: dict[str, Any],
    path: list[dict[str, Any]] | None = None,
    parent: dict[str, Any] | None = None,
) -> Iterator[tuple[dict[str, Any], list[dict[str, Any]], dict[str, Any] | None]]:
    """Yield (node, ancestor_nodes, parent_node) in pre-order traversal."""
    ancestors = path or []
    yield node, ancestors, parent
    next_ancestors = ancestors + [node]
    for child in node.get("children", []) or []:
        yield from walk(child, next_ancestors, node)


def find(doc: dict[str, Any], node_id: str) -> tuple[dict[str, Any], list[dict[str, Any]], dict[str, Any] | None] | None:
    """Find node by id, returning (node, ancestor_nodes, parent_node) or None."""
    root = doc.get("root")
    if not root:
        return None
    for node, ancestors, parent in walk(root):
        if node.get("id") == node_id:
            return node, ancestors, parent
    return None


def _ensure_ai(node: dict[str, Any]) -> dict[str, Any]:
    ai = node.get("ai")
    if not isinstance(ai, dict):
        ai = {
            "instruction": "",
            "status": "idle",
            "result": None,
            "error": "",
            "history": [],
        }
        node["ai"] = ai
    return ai


def queue_node(doc: dict[str, Any], node_id: str) -> int:
    """Ensure `ai` exists on node and set status='queued'."""
    found = find(doc, node_id)
    if not found:
        raise KeyError(f"Node not found: {node_id}")
    target, _, _ = found
    ai = _ensure_ai(target)
    ai["status"] = "queued"
    ai["error"] = ""
    ai["queuedAt"] = now_iso()
    ai.pop("startedAt", None)
    return 1


def _unqueue_ai(ai: dict[str, Any]) -> int:
    if ai.get("status") != "queued":
        return 0
    res = ai.get("result")
    ai["status"] = "done" if isinstance(res, dict) and res.get("headline") else "idle"
    ai.pop("queuedAt", None)
    ai.pop("startedAt", None)
    return 1


def unqueue_node(doc: dict[str, Any], node_id: str) -> int:
    """Revert a single queued node back to done/idle."""
    found = find(doc, node_id)
    if not found:
        raise KeyError(f"Node not found: {node_id}")
    target, _, _ = found
    ai = target.get("ai")
    if not isinstance(ai, dict):
        return 0
    return _unqueue_ai(ai)


def unqueue_subtree(doc: dict[str, Any], node_id: str) -> int:
    """Revert all queued AI nodes in the subtree rooted at node_id back to done/idle."""
    found = find(doc, node_id)
    if not found:
        raise KeyError(f"Node not found: {node_id}")
    target, _, _ = found
    count = 0
    for node, _, _ in walk(target):
        ai = node.get("ai")
        if isinstance(ai, dict):
            count += _unqueue_ai(ai)
    return count


def queue_subtree(doc: dict[str, Any], node_id: str) -> int:
    """Set status='queued' on all nodes in the subtree rooted at node_id."""
    found = find(doc, node_id)
    if not found:
        raise KeyError(f"Node not found: {node_id}")
    target, _, _ = found
    count = 0
    now = now_iso()
    for node, _, _ in walk(target):
        ai = _ensure_ai(node)
        ai["status"] = "queued"
        ai["error"] = ""
        ai["queuedAt"] = now
        ai.pop("startedAt", None)
        count += 1
    return count


def _node_summary(node: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": node.get("id"),
        "text": node.get("text", ""),
        "note": node.get("note", ""),
    }


def _ancestor_payload(node: dict[str, Any], include_detail: bool = True) -> dict[str, Any]:
    ai = node.get("ai") if isinstance(node.get("ai"), dict) else {}
    res = ai.get("result") if isinstance(ai.get("result"), dict) else {}
    payload: dict[str, Any] = {
        "id": node.get("id"),
        "text": node.get("text", ""),
        "note": node.get("note", ""),
        "headline": str(res.get("headline") or ""),
        "label": str(res.get("label") or ""),
    }
    if include_detail:
        detail = str(res.get("detail") or "")
        if len(detail) > 2000:
            detail = detail[:2000] + tr("…(已截断)", "...(truncated)")
        payload["detail"] = detail
    return payload


def list_queued(doc: dict[str, Any]) -> dict[str, Any]:
    """Return graph-aware queued wave with deduplicated, tiered sharedAncestors."""
    root = doc.get("root")
    if not root:
        return {"sharedAncestors": {}, "wave": [], "pendingDownstreamCount": 0}

    queued_ids: set[str] = set()
    candidates: list[tuple[dict[str, Any], list[dict[str, Any]], dict[str, Any] | None]] = []
    for node, ancestors, parent in walk(root):
        ai = node.get("ai")
        if isinstance(ai, dict) and ai.get("status") == "queued":
            nid = str(node.get("id") or "")
            if nid:
                queued_ids.add(nid)
            candidates.append((node, ancestors, parent))

    wave_items: list[tuple[dict[str, Any], list[dict[str, Any]], dict[str, Any] | None]] = []
    direct_parent_ids: set[str] = set()
    downstream_count = 0

    for node, ancestors, parent in candidates:
        has_queued_ancestor = any(str(a.get("id") or "") in queued_ids for a in ancestors)
        if has_queued_ancestor:
            downstream_count += 1
            continue
        wave_items.append((node, ancestors, parent))
        if ancestors:
            pid = str(ancestors[-1].get("id") or "")
            if pid:
                direct_parent_ids.add(pid)

    shared_ancestors: dict[str, dict[str, Any]] = {}
    wave: list[dict[str, Any]] = []

    for node, ancestors, parent in wave_items:
        ancestor_ids: list[str] = []
        for a in ancestors:
            aid = str(a.get("id") or "")
            if not aid:
                continue
            ancestor_ids.append(aid)
            if aid not in shared_ancestors:
                shared_ancestors[aid] = _ancestor_payload(a, include_detail=(aid in direct_parent_ids))

        siblings = []
        if parent:
            for sib in parent.get("children", []) or []:
                if sib.get("id") != node.get("id"):
                    siblings.append(sib.get("text", ""))
        children = [_node_summary(c) for c in (node.get("children") or [])]
        ai = node.get("ai") or {}
        wave.append(
            {
                "id": node.get("id"),
                "text": node.get("text", ""),
                "ancestorIds": ancestor_ids,
                "path": [a.get("text", "") for a in ancestors],
                "instruction": ai.get("instruction", ""),
                "note": node.get("note", ""),
                "children": children,
                "siblings": siblings,
                "lastResult": ai.get("result"),
            }
        )

    return {
        "sharedAncestors": shared_ancestors,
        "wave": wave,
        "pendingDownstreamCount": downstream_count,
    }


def cmd_queued(path: Path, args: argparse.Namespace) -> None:
    if args.start:
        with locked(path):
            doc = load(path)
            payload = list_queued(doc)
            wave = payload["wave"]
            if wave:
                now = now_iso()
                for item in wave:
                    found = find(doc, item["id"])
                    if found:
                        ai = _ensure_ai(found[0])
                        ai["status"] = "running"
                        ai["error"] = ""
                        ai["startedAt"] = now
                save(path, doc)
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        return
    doc = load(path)
    print(json.dumps(list_queued(doc), ensure_ascii=False, indent=2))


def cmd_queue(path: Path, args: argparse.Namespace) -> None:
    with locked(path):
        doc = load(path)
        count = queue_node(doc, args.id) if args.node else queue_subtree(doc, args.id)
        save(path, doc)
    print(json.dumps({"rev": doc["rev"], "count": count}, ensure_ascii=False))


def cmd_unqueue(path: Path, args: argparse.Namespace) -> None:
    with locked(path):
        doc = load(path)
        count = unqueue_subtree(doc, args.id) if args.branch else unqueue_node(doc, args.id)
        save(path, doc)
    print(json.dumps({"rev": doc["rev"], "count": count}, ensure_ascii=False))


def cmd_start(path: Path, args: argparse.Namespace) -> None:
    with locked(path):
        doc = load(path)
        found = find(doc, args.id)
        if not found:
            raise SystemExit(f"Node not found: {args.id}")
        node, _, _ = found
        ai = node.get("ai")
        if not isinstance(ai, dict):
            raise SystemExit(f"Node is not an AI node: {args.id}")
        ai["status"] = "running"
        ai["error"] = ""
        ai["startedAt"] = now_iso()
        save(path, doc)
    print(json.dumps({"id": args.id, "status": "running", "rev": doc["rev"]}, ensure_ascii=False))


def _apply_result(
    node: dict[str, Any],
    headline: str,
    label: str,
    detail: str,
    sources: list[str],
    note_val: str | None = None,
) -> None:
    ai = node.get("ai")
    if not isinstance(ai, dict):
        raise SystemExit(f"Node is not an AI node: {node.get('id')}")
    now = now_iso()
    new_result: dict[str, Any] = {
        "headline": headline.strip(),
        "label": label.strip(),
        "detail": detail.strip(),
        "sources": sources,
        "runAt": now,
    }
    history = list(ai.get("history") or [])
    prev = ai.get("result")
    if isinstance(prev, dict) and prev.get("headline"):
        history.insert(0, prev)
        history = history[:MAX_HISTORY]
    start_ref = ai.get("startedAt") or ai.get("queuedAt")
    if start_ref:
        try:
            t0 = dt.datetime.fromisoformat(start_ref)
            t1 = dt.datetime.fromisoformat(now)
            new_result["durationSec"] = max(0.1, round((t1 - t0).total_seconds(), 1))
        except Exception:
            pass
    ai["history"] = history
    ai["result"] = new_result
    ai["status"] = "done"
    ai["error"] = ""
    ai.pop("queuedAt", None)
    ai.pop("startedAt", None)
    if note_val is not None:
        node["note"] = note_val.strip()


def cmd_result(path: Path, args: argparse.Namespace) -> None:
    if args.detail_file:
        with open(args.detail_file, "r", encoding="utf-8") as f:
            detail = f.read().strip()
    else:
        detail = (args.detail or "").strip()

    note_val = None
    if args.note_file:
        with open(args.note_file, "r", encoding="utf-8") as f:
            note_val = f.read().strip()
    elif args.note is not None:
        note_val = args.note.strip()

    sources = [s.strip() for s in (args.sources or "").split(";") if s.strip()]

    with locked(path):
        doc = load(path)
        found = find(doc, args.id)
        if not found:
            raise SystemExit(f"Node not found: {args.id}")
        node, _, _ = found
        _apply_result(node, args.headline, args.label, detail, sources, note_val)
        save(path, doc)
    print(json.dumps({"id": args.id, "status": "done", "rev": doc["rev"]}, ensure_ascii=False))


def cmd_batch_result(path: Path, args: argparse.Namespace) -> None:
    if args.json_file == "-":
        raw = sys.stdin.read()
    else:
        with open(args.json_file, "r", encoding="utf-8") as f:
            raw = f.read()
    entries = json.loads(raw)
    if not isinstance(entries, list):
        raise SystemExit("batch-result expects a JSON array")

    updated = []
    with locked(path):
        doc = load(path)
        for item in entries:
            nid = item.get("id")
            found = find(doc, str(nid)) if nid else None
            if not found:
                continue
            srcs = item.get("sources") or []
            if isinstance(srcs, str):
                srcs = [s.strip() for s in srcs.split(";") if s.strip()]
            _apply_result(
                found[0],
                str(item.get("headline") or ""),
                str(item.get("label") or "信息"),
                str(item.get("detail") or ""),
                srcs,
                item.get("note"),
            )
            updated.append(nid)
        save(path, doc)
    print(json.dumps({"rev": doc["rev"], "count": len(updated), "ids": updated}, ensure_ascii=False))


def cmd_fail(path: Path, args: argparse.Namespace) -> None:
    with locked(path):
        doc = load(path)
        found = find(doc, args.id)
        if not found:
            raise SystemExit(f"Node not found: {args.id}")
        node, _, _ = found
        ai = node.get("ai")
        if not isinstance(ai, dict):
            raise SystemExit(f"Node is not an AI node: {args.id}")
        ai["status"] = "error"
        ai["error"] = args.msg
        save(path, doc)
    print(json.dumps({"id": args.id, "status": "error", "rev": doc["rev"]}, ensure_ascii=False))


def cmd_show(path: Path, args: argparse.Namespace) -> None:
    doc = load(path)
    found = find(doc, args.id)
    if not found:
        raise SystemExit(f"Node not found: {args.id}")
    node, ancestors, _ = found
    out = {
        "path": [a.get("text", "") for a in ancestors],
        "node": node,
    }
    print(json.dumps(out, ensure_ascii=False, indent=2))


def cmd_mount(_path: Path, args: argparse.Namespace) -> None:
    if getattr(args, "project", False):
        proj = detect_project_file(getattr(args, "target", "") or None)
        if not proj:
            raise SystemExit(tr("无法确定项目目录，请显式传入路径或项目目录", "Cannot determine project directory; please pass an explicit path."))
        info = set_mount(proj)
    elif getattr(args, "target", ""):
        info = set_mount(args.target)
    else:
        info = get_mount_info()
    print(json.dumps(info, ensure_ascii=False, indent=2))


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="ai-mindmap CLI")
    p.add_argument("--file", default="", help="Path to .mindmap.json (defaults to mounted DB)")
    sub = p.add_subparsers(dest="cmd", required=True)

    p_qd = sub.add_parser("queued", help="List queued AI nodes with context")
    p_qd.add_argument("--start", action="store_true", help="Immediately mark all listed queued nodes as running")

    p_q = sub.add_parser("queue", help="Queue AI nodes in subtree or single node")
    p_q.add_argument("id")
    p_q.add_argument("--node", action="store_true", help="Queue only this node (auto-convert to AI)")

    p_uq = sub.add_parser("unqueue", help="Unqueue a single node or subtree")
    p_uq.add_argument("id")
    p_uq.add_argument("--branch", action="store_true", help="Unqueue all queued nodes in subtree")

    p_s = sub.add_parser("start", help="Mark AI node as running")
    p_s.add_argument("id")

    p_r = sub.add_parser("result", help="Write AI result to node")
    p_r.add_argument("id")
    p_r.add_argument("--headline", required=True)
    p_r.add_argument("--label", required=True, choices=["满足", "接近", "未满足", "信息"])
    p_r.add_argument("--detail", default="")
    p_r.add_argument("--detail-file", default="")
    p_r.add_argument("--note", default=None)
    p_r.add_argument("--note-file", default="")
    p_r.add_argument("--sources", default="")

    p_br = sub.add_parser("batch-result", help="Write multiple AI results from JSON array file or '-' stdin")
    p_br.add_argument("json_file")

    p_f = sub.add_parser("fail", help="Mark AI node as error")
    p_f.add_argument("id")
    p_f.add_argument("--msg", required=True)

    p_show = sub.add_parser("show", help="Show node and its ancestor path")
    p_show.add_argument("id")

    p_mount = sub.add_parser("mount", help="Show or switch mounted .mindmap.json database")
    p_mount.add_argument("target", nargs="?", default="", help="Path to .mindmap.json (or workspace dir with --project)")
    p_mount.add_argument("--project", action="store_true", help="Mount <workspace>/.mindmap.json (defaults to cwd)")

    return p


def main() -> None:
    parser = build_parser()
    args = parser.parse_args()
    path = Path(args.file).resolve() if args.file else resolve_default_file()
    dispatch = {
        "queued": cmd_queued,
        "queue": cmd_queue,
        "unqueue": cmd_unqueue,
        "start": cmd_start,
        "result": cmd_result,
        "batch-result": cmd_batch_result,
        "fail": cmd_fail,
        "show": cmd_show,
        "mount": cmd_mount,
    }
    dispatch[args.cmd](path, args)


if __name__ == "__main__":
    main()
