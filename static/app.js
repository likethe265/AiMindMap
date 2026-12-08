(() => {
  const H_GAP = 56;
  const V_GAP = 14;
  const MAX_UNDO = 50;

  let doc = null;
  let selectedId = null;
  const selectedIds = new Set();
  let selectionAnchorId = null;
  let editingId = null;
  let editingField = "text";
  let editingIsNew = false;
  let editingOrigText = "";
  let editingInitChar = null;
  let panelOpen = false;
  let panX = 64;
  let panY = 300;
  let scale = 1;
  let initialCentered = false;

  const undoStack = [];
  const redoStack = [];
  const knownRevs = new Set();
  const lastRunAt = new Map();
  const flashIds = new Set();

  let saveTimer = null;
  let pendingRemoteDoc = null;
  let confirmDeleteId = null;
  let panelUndoPushed = false;
  let isPanelTyping = false;
  let isPanning = false;
  let panStart = { x: 0, y: 0 };
  let toastTimer = null;

  const $ = (id) => document.getElementById(id);
  const viewportEl = $("viewport");
  const canvasEl = $("canvas");
  const edgesSvg = $("edges-svg");
  const nodesLayer = $("nodes-layer");
  const fileNameEl = $("file-name");
  const mountPopover = $("mount-popover");
  const mountCurrentEl = $("mount-current");
  const mountRecentList = $("mount-recent-list");
  const btnMountProject = $("btn-mount-project");
  let currentFilePath = "";
  let recentMounts = [];
  const saveStatusEl = $("save-status");
  const detailPanel = $("detail-panel");
  const panelTitle = $("panel-title");
  const panelQuestion = $("panel-question");
  const panelNote = $("panel-note");
  const panelAiStatus = $("panel-ai-status");
  const panelAnswerSection = $("panel-answer-section");
  const panelErrorBox = $("panel-error-box");
  const panelResultBox = $("panel-result-box");
  const resultLabelBadge = $("result-label-badge");
  const resultHeadline = $("result-headline");
  const resultDetail = $("result-detail");
  const resultMeta = $("result-meta");
  const panelHistoryBox = $("panel-history-box");
  const historyCount = $("history-count");
  const historyList = $("history-list");
  const panelInstruction = $("panel-instruction");
  const helpPopover = $("help-popover");
  const ctxMenu = $("ctx-menu");
  const btnRefreshAi = $("btn-refresh-ai");
  const toastEl = $("toast");
  const marqueeBox = $("marquee-box");
  let suppressNextContextMenu = false;

  function uid() {
    return "n_" + Math.random().toString(36).slice(2, 10);
  }

  function ensureAi(node) {
    if (!node.ai || typeof node.ai !== "object") {
      node.ai = { instruction: "", status: "idle", result: null, error: "", history: [] };
    }
    return node.ai;
  }

  function makeNode(text = "") {
    return {
      id: uid(),
      text,
      note: "",
      collapsed: false,
      children: [],
      ai: { instruction: "", status: "idle", result: null, error: "", history: [] },
    };
  }

  function normalizeDoc(d) {
    if (d?.root) walkTree(d.root, (n) => ensureAi(n));
    return d;
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2400);
  }

  function findNode(id, node = doc?.root, parent = null) {
    if (!node) return null;
    if (node.id === id) return { node, parent };
    for (const child of node.children || []) {
      const res = findNode(id, child, node);
      if (res) return res;
    }
    return null;
  }

  function walkTree(node, fn) {
    if (!node) return;
    fn(node);
    for (const c of node.children || []) walkTree(c, fn);
  }

  function recordRunAts(root) {
    walkTree(root, (n) => {
      const runAt = n.ai?.result?.runAt;
      if (runAt) lastRunAt.set(n.id, runAt);
    });
  }

  function detectUpdatedNodes(root) {
    walkTree(root, (n) => {
      const runAt = n.ai?.result?.runAt;
      if (runAt && lastRunAt.get(n.id) !== runAt) {
        lastRunAt.set(n.id, runAt);
        flashIds.add(n.id);
        setTimeout(() => flashIds.delete(n.id), 1600);
      }
    });
  }

  function setSingleSelection(id) {
    selectedIds.clear();
    selectedId = id || null;
    if (selectedId) selectedIds.add(selectedId);
    selectionAnchorId = selectedId;
  }

  function toggleNodeSelection(id) {
    if (selectedIds.has(id)) {
      selectedIds.delete(id);
      if (selectedId === id) {
        const arr = Array.from(selectedIds);
        selectedId = arr.length ? arr[arr.length - 1] : null;
      }
    } else {
      selectedIds.add(id);
      selectedId = id;
    }
    selectionAnchorId = selectedId;
  }

  function getVisibleNodeIds() {
    const ids = [];
    if (!doc?.root) return ids;
    (function visit(n) {
      ids.push(n.id);
      if (!n.collapsed && Array.isArray(n.children)) {
        for (const c of n.children) visit(c);
      }
    })(doc.root);
    return ids;
  }

  function rangeSelectTo(targetId, additive) {
    const visible = getVisibleNodeIds();
    const anchor =
      selectionAnchorId && visible.includes(selectionAnchorId)
        ? selectionAnchorId
        : selectedId && visible.includes(selectedId)
          ? selectedId
          : targetId;
    const i1 = visible.indexOf(anchor);
    const i2 = visible.indexOf(targetId);
    if (!additive) selectedIds.clear();
    if (i1 >= 0 && i2 >= 0) {
      const [lo, hi] = i1 <= i2 ? [i1, i2] : [i2, i1];
      for (let i = lo; i <= hi; i++) selectedIds.add(visible[i]);
    } else {
      selectedIds.add(targetId);
    }
    selectedId = targetId;
    if (!selectionAnchorId) selectionAnchorId = anchor;
  }

  function selectAllVisible() {
    const visible = getVisibleNodeIds();
    if (!visible.length) return;
    selectedIds.clear();
    for (const id of visible) selectedIds.add(id);
    if (!selectedId || !selectedIds.has(selectedId)) {
      selectedId = visible[0];
    }
    selectionAnchorId = selectedId;
    renderSelectionOnly();
    syncPanel();
    showToast(`已全选 ${selectedIds.size} 个可见节点`);
  }

  function pruneSelection() {
    if (!doc?.root) return;
    for (const id of Array.from(selectedIds)) {
      if (!findNode(id)) selectedIds.delete(id);
    }
    if (selectedId && !findNode(selectedId)) {
      const arr = Array.from(selectedIds);
      selectedId = arr.length ? arr[arr.length - 1] : doc.root.id;
      if (selectedId) selectedIds.add(selectedId);
    } else if (!selectedId && selectedIds.size === 0) {
      // Preserve explicit empty selection when user Ctrl+clicked to deselect all
    }
    if (selectionAnchorId && !findNode(selectionAnchorId)) {
      selectionAnchorId = selectedId;
    }
  }

  function pushUndo() {
    if (!doc) return;
    undoStack.push({ root: clone(doc.root), selectedId });
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    redoStack.length = 0;
  }

  function undo() {
    if (!undoStack.length || !doc) return;
    redoStack.push({ root: clone(doc.root), selectedId });
    const snap = undoStack.pop();
    doc.root = snap.root;
    setSingleSelection(findNode(snap.selectedId) ? snap.selectedId : doc.root.id);
    render();
    scheduleSave();
  }

  function redo() {
    if (!redoStack.length || !doc) return;
    undoStack.push({ root: clone(doc.root), selectedId });
    const snap = redoStack.pop();
    doc.root = snap.root;
    setSingleSelection(findNode(snap.selectedId) ? snap.selectedId : doc.root.id);
    render();
    scheduleSave();
  }

  function setStatus(text, synced = true) {
    saveStatusEl.textContent = text;
    saveStatusEl.classList.toggle("synced", synced);
  }

  function scheduleSave() {
    setStatus("保存中…", false);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 350);
  }

  function isMcpApp() {
    return Boolean(window.__MCP_APP__);
  }

  async function apiMount(target, isWorkspace = false) {
    const payload = target ? (isWorkspace ? { workspace: target } : { file: target }) : {};
    if (isMcpApp()) {
      await window.__MCP_APP__.ready;
      return await window.__MCP_APP__.callTool("app_mount", payload);
    }
    const res = await fetch("/api/mount", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "切换失败");
    return data;
  }

  async function apiPickProject() {
    if (isMcpApp()) {
      await window.__MCP_APP__.ready;
      return await window.__MCP_APP__.callTool("app_pick_project", {});
    }
    const res = await fetch("/api/pick-project", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "选择项目失败");
    return data;
  }

  async function pickProjectAndMount() {
    try {
      const res = await apiPickProject();
      if (res?.error) {
        showToast("选择项目失败: " + res.error);
        return;
      }
      if (res?.file && !res.cancelled) {
        await switchMount(res.file);
      }
    } catch (err) {
      showToast("选择项目失败: " + (err?.message || err));
    }
  }

  function renderMountPopover() {
    mountCurrentEl.textContent = currentFilePath
      ? `当前项目：${formatMountLabel(currentFilePath)}`
      : "当前项目：未选择（默认）";
    mountCurrentEl.title = currentFilePath || "";
    mountRecentList.innerHTML = "";
    for (const p of recentMounts) {
      const btn = document.createElement("button");
      btn.className = "mount-recent-item" + (p === currentFilePath ? " active" : "");
      btn.textContent = formatMountLabel(p);
      btn.title = p;
      btn.addEventListener("click", () => switchMount(p));
      mountRecentList.appendChild(btn);
    }
  }

  async function switchMount(targetPath) {
    const p = (targetPath || "").trim();
    if (!p) return;
    const isJson = p.toLowerCase().endsWith(".json");
    try {
      clearTimeout(saveTimer);
      await saveNow();
      const info = await apiMount(p, !isJson);
      currentFilePath = info.active || p;
      recentMounts = info.recent || recentMounts;
      mountPopover.classList.add("hidden");
      initialCentered = false;
      await reloadDoc(true);
      showToast(`已切换到项目导图：${fileNameEl.textContent}`);
    } catch (err) {
      showToast("切换失败: " + (err?.message || err));
    }
  }

  async function apiGetRev() {
    if (isMcpApp()) {
      await window.__MCP_APP__.ready;
      return await window.__MCP_APP__.callTool("app_get_rev", {});
    }
    const res = await fetch("/api/rev");
    if (!res.ok) throw new Error("rev failed");
    return await res.json();
  }

  async function apiGetDoc() {
    if (isMcpApp()) {
      await window.__MCP_APP__.ready;
      return await window.__MCP_APP__.callTool("app_get_doc", {});
    }
    const res = await fetch("/api/doc");
    if (!res.ok) throw new Error("doc failed");
    const fname = res.headers.get("X-Mindmap-File");
    const remote = await res.json();
    return { doc: remote, fileName: fname || "" };
  }

  async function apiSaveDoc(payloadDoc) {
    if (isMcpApp()) {
      await window.__MCP_APP__.ready;
      return await window.__MCP_APP__.callTool("app_save_doc", { doc: payloadDoc });
    }
    const res = await fetch("/api/doc", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ doc: payloadDoc }),
    });
    if (!res.ok) throw new Error("save failed");
    return await res.json();
  }

  async function apiQueue(payload) {
    if (isMcpApp()) {
      await window.__MCP_APP__.ready;
      return await window.__MCP_APP__.callTool("app_queue", payload);
    }
    const res = await fetch("/api/queue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "请求失败");
    return data;
  }

  async function saveNow() {
    if (!doc) return;
    try {
      const data = await apiSaveDoc(doc);
      doc.rev = data.rev;
      knownRevs.add(data.rev);
      setStatus("已保存", true);
    } catch {
      setStatus("⚠ 服务未连接", false);
    }
  }

  function applyTransform() {
    canvasEl.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`;
    const gridSize = 28 * scale;
    viewportEl.style.backgroundSize = `${gridSize}px ${gridSize}px`;
    viewportEl.style.backgroundPosition = `${panX}px ${panY}px`;
  }

  function focusSelectedNode() {
    const item = currentLayoutMap.get(selectedId || doc?.root?.id);
    if (!item) return;
    const viewW = Math.max(240, viewportEl.clientWidth);
    const viewH = Math.max(200, viewportEl.clientHeight);
    const fitW = (viewW * 0.45) / Math.max(item.w, 140);
    const fitH = (viewH * 0.45) / Math.max(item.h, 80);
    scale = Math.min(1.25, Math.max(0.85, Math.min(fitW, fitH)));
    panX = viewW / 2 - (item.x + item.w / 2) * scale;
    panY = viewH / 2 - (item.y + item.h / 2) * scale;
    applyTransform();
  }

  function formatElapsedSec(isoStr) {
    const t = isoStr ? Date.parse(isoStr) : NaN;
    if (!Number.isFinite(t)) return "0s";
    return Math.max(0, Math.floor((Date.now() - t) / 1000)) + "s";
  }

  function updateLiveTimers() {
    nodesLayer.querySelectorAll(".live-elapsed[data-since]").forEach((el) => {
      el.textContent = formatElapsedSec(el.dataset.since);
    });
  }

  function labelDotClass(label, status) {
    if (status === "error") return "dot-error";
    if (label === "满足") return "dot-satisfy";
    if (label === "接近") return "dot-close";
    if (label === "未满足") return "dot-unsatisfy";
    return "dot-info";
  }

  function labelBadgeClass(label) {
    if (label === "满足") return "badge-satisfy";
    if (label === "接近") return "badge-close";
    if (label === "未满足") return "badge-unsatisfy";
    return "badge-info";
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function inlineMd(text) {
    return text.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  }

  function renderLightMarkdown(md) {
    return escapeHtml(md)
      .split(/\r?\n/)
      .map((line) => {
        if (line.startsWith("### ")) return `<h3>${inlineMd(line.slice(4))}</h3>`;
        if (line.startsWith("## ")) return `<h2>${inlineMd(line.slice(3))}</h2>`;
        if (line.startsWith("# ")) return `<h1>${inlineMd(line.slice(2))}</h1>`;
        if (line.startsWith("- ")) return `• ${inlineMd(line.slice(2))}`;
        return inlineMd(line);
      })
      .join("\n");
  }

  let currentLayoutMap = new Map();

  function relayout() {
    if (!doc?.root || !currentLayoutMap.size) return;
    edgesSvg.innerHTML = "";
    for (const item of currentLayoutMap.values()) {
      item.w = item.el.offsetWidth;
      item.h = item.el.offsetHeight;
    }

    function calcSubtreeHeight(node) {
      const item = currentLayoutMap.get(node.id);
      if (!item) return 0;
      const children = node.collapsed ? [] : node.children || [];
      if (!children.length) {
        item.sh = item.h;
        return item.sh;
      }
      let sum = 0;
      children.forEach((c, idx) => {
        sum += calcSubtreeHeight(c);
        if (idx > 0) sum += V_GAP;
      });
      item.sh = Math.max(item.h, sum);
      return item.sh;
    }

    calcSubtreeHeight(doc.root);

    function positionNode(node, x, topY) {
      const item = currentLayoutMap.get(node.id);
      if (!item) return;
      item.x = x;
      item.y = topY + (item.sh - item.h) / 2;
      item.el.style.left = `${item.x}px`;
      item.el.style.top = `${item.y}px`;

      const children = node.collapsed ? [] : node.children || [];
      if (!children.length) return;
      let childrenTotal = 0;
      children.forEach((c, idx) => {
        childrenTotal += currentLayoutMap.get(c.id).sh;
        if (idx > 0) childrenTotal += V_GAP;
      });
      let curY = topY + (item.sh - childrenTotal) / 2;
      const childX = x + item.w + H_GAP;
      for (const c of children) {
        positionNode(c, childX, curY);
        curY += currentLayoutMap.get(c.id).sh + V_GAP;
      }
    }

    positionNode(doc.root, 0, 0);

    if (!initialCentered) {
      initialCentered = true;
      const rootItem = currentLayoutMap.get(doc.root.id);
      panX = 64;
      panY = Math.max(60, viewportEl.clientHeight / 2 - rootItem.y - rootItem.h / 2);
      applyTransform();
    }

    const svgNS = "http://www.w3.org/2000/svg";
    function drawEdges(node) {
      if (node.collapsed) return;
      const pItem = currentLayoutMap.get(node.id);
      for (const c of node.children || []) {
        const cItem = currentLayoutMap.get(c.id);
        if (!cItem) continue;
        const x1 = pItem.x + pItem.w;
        const y1 = pItem.y + pItem.h / 2;
        const x2 = cItem.x;
        const y2 = cItem.y + cItem.h / 2;
        const dx = (x2 - x1) * 0.5;
        const path = document.createElementNS(svgNS, "path");
        path.setAttribute("class", "edge-path");
        path.setAttribute("d", `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`);
        edgesSvg.appendChild(path);
        drawEdges(c);
      }
    }
    drawEdges(doc.root);
  }

  function render() {
    if (!doc?.root) return;
    nodesLayer.innerHTML = "";
    edgesSvg.innerHTML = "";

    const layoutMap = new Map();
    currentLayoutMap = layoutMap;

    function createNodeDom(node, isRoot) {
      const ai = ensureAi(node);
      const card = document.createElement("div");
      card.className = "node-card";
      if (isRoot) card.classList.add("root");
      if (selectedIds.has(node.id)) card.classList.add("selected");
      if (node.id === selectedId) card.classList.add("primary-selected");
      if (editingId === node.id) card.classList.add("editing");
      if (ai.status === "queued") card.classList.add("ai-queued");
      else if (ai.status === "running") card.classList.add("ai-running");
      if (flashIds.has(node.id)) card.classList.add("flash-updated");
      card.dataset.id = node.id;

      const main = document.createElement("div");
      main.className = "node-main";

      if (editingId === node.id && editingField === "text") {
        const wrap = document.createElement("div");
        wrap.className = "node-input-wrap";
        const input = document.createElement("textarea");
        input.className = "node-input";
        input.rows = 1;
        input.cols = 1;
        const hadInitChar = editingInitChar !== null;
        input.value = hadInitChar ? editingInitChar : node.text || "";
        editingInitChar = null;
        wrap.dataset.value = input.value;
        input.addEventListener("input", () => {
          wrap.dataset.value = input.value;
          relayout();
        });
        attachInputHandlers(input, node.id);
        wrap.appendChild(input);
        main.appendChild(wrap);
        requestAnimationFrame(() => {
          relayout();
          input.focus();
          if (hadInitChar) {
            const len = input.value.length;
            input.setSelectionRange(len, len);
          } else {
            input.select();
          }
        });
      } else {
        const title = document.createElement("span");
        title.className = "node-title";
        title.textContent = node.text || (node.id === doc.root.id ? "中心主题" : "未命名");
        main.appendChild(title);
      }

      if (ai.status === "queued") {
        const pill = document.createElement("span");
        pill.className = "status-pill-queued";
        pill.textContent = "⏳ 排队中";
        main.appendChild(pill);
      } else if (ai.status === "running") {
        const since = ai.startedAt || ai.queuedAt || new Date().toISOString();
        const b = document.createElement("span");
        b.className = "node-status-badge";
        const sp = document.createElement("span");
        sp.className = "spinner";
        const lbl = document.createElement("span");
        lbl.innerHTML = ` 分析中 <span class="live-elapsed" data-since="${escapeHtml(since)}">${formatElapsedSec(since)}</span>`;
        b.appendChild(sp);
        b.appendChild(lbl);
        main.appendChild(b);
      } else if (ai.status === "done" && ai.result?.durationSec != null) {
        const pill = document.createElement("span");
        pill.className = "status-pill-done";
        pill.textContent = `✓ ${ai.result.durationSec}s`;
        pill.title = `刷新用时 ${ai.result.durationSec} 秒`;
        main.appendChild(pill);
      }

      card.appendChild(main);

      const noteText = (node.note || "").trim();
      const hasError = ai.status === "error" && ai.error;
      const isEditingNote = editingId === node.id && editingField === "note";
      if (isEditingNote || noteText || ai.status === "queued" || ai.status === "running" || hasError) {
        const hl = document.createElement("div");
        hl.className = (isEditingNote || noteText) ? "node-headline" : "node-headline pending";
        if (isEditingNote) {
          const wrap = document.createElement("div");
          wrap.className = "node-input-wrap note-edit";
          const input = document.createElement("textarea");
          input.className = "node-input";
          input.rows = 1;
          input.cols = 1;
          input.value = node.note || "";
          wrap.dataset.value = input.value;
          input.addEventListener("input", () => {
            wrap.dataset.value = input.value;
            relayout();
          });
          attachInputHandlers(input, node.id);
          wrap.appendChild(input);
          hl.appendChild(wrap);
          requestAnimationFrame(() => {
            relayout();
            input.focus();
            input.select();
          });
        } else if (noteText) {
          const txt = document.createElement("span");
          txt.style.whiteSpace = "pre-wrap";
          txt.textContent = noteText;
          hl.appendChild(txt);
          hl.addEventListener("dblclick", (e) => {
            e.stopPropagation();
            if (editingId && editingId !== node.id) commitEdit();
            setSingleSelection(node.id);
            startEdit(node.id, false, null, "note");
          });
        } else if (hasError) {
          const dot = document.createElement("span");
          dot.className = "label-dot dot-error";
          const txt = document.createElement("span");
          txt.textContent = ai.error;
          hl.appendChild(dot);
          hl.appendChild(txt);
        } else {
          const dot = document.createElement("span");
          dot.className = "label-dot dot-pending";
          const txt = document.createElement("span");
          txt.textContent =
            ai.status === "queued"
              ? "已排队 · 在 Antigravity 说「处理导图队列」"
              : "AI 分析中…";
          hl.appendChild(dot);
          hl.appendChild(txt);
        }
        card.appendChild(hl);
      }

      const children = node.children || [];
      const hasCollapse = children.length > 0 && !isRoot;
      if (hasCollapse) {
        const cbtn = document.createElement("button");
        cbtn.className = "collapse-btn";
        cbtn.textContent = node.collapsed ? String(children.length) : "−";
        cbtn.title = node.collapsed ? "展开" : "折叠";
        cbtn.addEventListener("click", (e) => {
          e.stopPropagation();
          pushUndo();
          node.collapsed = !node.collapsed;
          render();
          scheduleSave();
        });
        card.appendChild(cbtn);
      }

      const addChildBtn = document.createElement("button");
      addChildBtn.className = "add-btn add-child" + (hasCollapse ? " has-collapse" : "");
      addChildBtn.textContent = "+";
      addChildBtn.title = "新增子节点 (Tab)";
      addChildBtn.addEventListener("mousedown", (e) => e.stopPropagation());
      addChildBtn.addEventListener("dblclick", (e) => e.stopPropagation());
      addChildBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (editingId && editingId !== node.id) commitEdit();
        setSingleSelection(node.id);
        addChild(node.id);
      });
      card.appendChild(addChildBtn);

      if (!isRoot) {
        const addSibBtn = document.createElement("button");
        addSibBtn.className = "add-btn add-sibling";
        addSibBtn.textContent = "+";
        addSibBtn.title = "新增同级节点 (Enter)";
        addSibBtn.addEventListener("mousedown", (e) => e.stopPropagation());
        addSibBtn.addEventListener("dblclick", (e) => e.stopPropagation());
        addSibBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          if (editingId && editingId !== node.id) commitEdit();
          setSingleSelection(node.id);
          addSibling(node.id);
        });
        card.appendChild(addSibBtn);
      }

      if (ai.status !== "running") {
        const isQueued = ai.status === "queued";
        const markBtn = document.createElement("button");
        markBtn.className = "add-btn mark-btn" + (isQueued ? " is-queued" : "");
        markBtn.textContent = isQueued ? "✕" : "⏳";
        markBtn.title = isQueued ? "取消排队 (` / ·)" : "标注排队思考 (` / ·)";
        markBtn.addEventListener("mousedown", (e) => e.stopPropagation());
        markBtn.addEventListener("dblclick", (e) => e.stopPropagation());
        markBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          if (editingId && editingId !== node.id) commitEdit();
          if (selectedIds.has(node.id) && selectedIds.size > 1) {
            toggleMarkSelected(node.id);
          } else {
            setSingleSelection(node.id);
            renderSelectionOnly();
            toggleMark(node.id);
          }
        });
        card.appendChild(markBtn);
      }

      if (!isRoot) {
        const isConfirm = confirmDeleteId === node.id;
        const delBtn = document.createElement("button");
        delBtn.className = "add-btn del-btn" + (isConfirm ? " confirm-del" : "");
        delBtn.textContent = "×";
        delBtn.title = isConfirm ? "再次点击确认删除节点" : "删除节点 (Del)";
        delBtn.addEventListener("mousedown", (e) => e.stopPropagation());
        delBtn.addEventListener("dblclick", (e) => e.stopPropagation());
        delBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          if (editingId && editingId !== node.id) commitEdit();
          if (confirmDeleteId === node.id) {
            confirmDeleteId = null;
            deleteNode(node.id);
          } else {
            confirmDeleteId = node.id;
            setSingleSelection(node.id);
            render();
            showToast("再次点击红色 × 确认删除");
          }
        });
        card.appendChild(delBtn);
      }

      card.addEventListener("mousedown", (e) => {
        if ((e.ctrlKey || e.metaKey || e.shiftKey) && editingId !== node.id) {
          e.preventDefault();
        }
      });

      card.addEventListener("click", (e) => {
        e.stopPropagation();
        if (editingId === node.id) return;
        if (editingId && editingId !== node.id) commitEdit();
        const mod = e.ctrlKey || e.metaKey;
        if (confirmDeleteId && confirmDeleteId !== node.id) {
          confirmDeleteId = null;
          setSingleSelection(node.id);
          render();
          return;
        }
        if (mod && e.shiftKey) {
          rangeSelectTo(node.id, true);
        } else if (e.shiftKey) {
          rangeSelectTo(node.id, false);
        } else if (mod) {
          toggleNodeSelection(node.id);
        } else {
          setSingleSelection(node.id);
        }
        renderSelectionOnly();
        syncPanel();
      });

      card.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        if (editingId === node.id) return;
        if (editingId && editingId !== node.id) commitEdit();
        setSingleSelection(node.id);
        startEdit(node.id, false);
      });

      card.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (suppressNextContextMenu) {
          suppressNextContextMenu = false;
          return;
        }
        if (editingId && editingId !== node.id) commitEdit();
        showContextMenu(node.id, e.clientX, e.clientY);
      });

      nodesLayer.appendChild(card);
      layoutMap.set(node.id, { node, el: card, w: 0, h: 0, sh: 0, x: 0, y: 0 });

      if (!node.collapsed) {
        for (const c of children) createNodeDom(c, false);
      }
    }

    createNodeDom(doc.root, true);
    relayout();

    syncPanel();
    updateRefreshBtn();
  }

  function renderSelectionOnly() {
    nodesLayer.querySelectorAll(".node-card").forEach((el) => {
      el.classList.toggle("selected", selectedIds.has(el.dataset.id));
      el.classList.toggle("primary-selected", el.dataset.id === selectedId);
    });
    updateRefreshBtn();
  }

  function countGlobalQueue() {
    let queued = 0;
    let running = 0;
    if (doc?.root) {
      walkTree(doc.root, (n) => {
        if (n.ai?.status === "queued") queued += 1;
        else if (n.ai?.status === "running") running += 1;
      });
    }
    return { queued, running };
  }

  function updateRefreshBtn() {
    if (!doc?.root) return;
    const { queued, running } = countGlobalQueue();
    const canSend = Boolean(window.__MCP_APP__?.canSendMessage?.());
    btnRefreshAi.title = canSend
      ? "一键向当前会话发送「刷新」 (Ctrl+Enter)"
      : "待 AI 处理节点数（在 Antigravity 发送「刷新」处理）";
    if (queued > 0) {
      const prefix = canSend ? `🚀 一键刷新 (${queued})` : `⏳ 待AI处理 ${queued}`;
      btnRefreshAi.textContent = prefix + (running > 0 ? ` · 分析中 ${running}` : "");
    } else if (running > 0) {
      btnRefreshAi.textContent = `🔄 分析中 ${running}`;
    } else {
      btnRefreshAi.textContent = "⏳ 无待处理";
    }
    btnRefreshAi.classList.toggle("disabled-look", queued === 0 && running === 0);
  }

  let sendingMcpRefresh = false;
  async function triggerMcpRefresh() {
    if (sendingMcpRefresh || !window.__MCP_APP__?.canSendMessage?.()) return;
    const { queued } = countGlobalQueue();
    if (queued === 0) {
      showToast("请先按 ` / · 或框选标注至少一个排队节点");
      return;
    }
    sendingMcpRefresh = true;
    btnRefreshAi.textContent = `🚀 发送刷新 (${queued})…`;
    try {
      clearTimeout(saveTimer);
      await saveNow();
      const targetLabel = currentFilePath || fileNameEl.textContent || ".mindmap.json";
      await window.__MCP_APP__.sendMessage(`刷新导图队列（当前导图：${targetLabel}）`);
      showToast(`已向当前会话发送「刷新导图队列」，正在处理 ${queued} 个节点`);
    } catch (err) {
      showToast("发送刷新失败: " + (err?.message || err));
    } finally {
      sendingMcpRefresh = false;
      updateRefreshBtn();
    }
  }

  function getSubtreeQueueCounts(node) {
    let qCount = 0;
    let mCount = 0;
    walkTree(node, (n) => {
      const ai = ensureAi(n);
      if (ai.status === "queued") mCount += 1;
      else if (ai.status !== "running") qCount += 1;
    });
    return { qCount, mCount };
  }

  async function postQueue(nodeId, scope, action) {
    if (!nodeId) return null;
    clearTimeout(saveTimer);
    await saveNow();
    const data = await apiQueue({ nodeId, scope, action });
    knownRevs.add(data.rev);
    await reloadDoc(false);
    return data;
  }

  async function postQueueBatch(nodeIds, action) {
    if (!nodeIds || !nodeIds.length) return null;
    clearTimeout(saveTimer);
    await saveNow();
    const data = await apiQueue({ nodeIds, action });
    knownRevs.add(data.rev);
    await reloadDoc(false);
    return data;
  }

  async function applyQueueSelected(action) {
    const ids = Array.from(selectedIds).filter((id) => {
      const f = findNode(id);
      return f && ensureAi(f.node).status !== "running";
    });
    if (!ids.length) {
      showToast("AI 正在分析，无法变更状态");
      return;
    }
    try {
      const data = await postQueueBatch(ids, action);
      if (action === "unqueue") {
        showToast(`已取消 ${data?.count ?? ids.length} 个选中节点排队`);
      } else {
        const { queued } = countGlobalQueue();
        showToast(`已标注 ${data?.count ?? ids.length} 个选中节点排队（共 ${queued} 个待处理）`);
      }
    } catch (err) {
      showToast("操作失败: " + err.message);
    }
  }

  async function toggleMarkSelected(preferredNodeId = null) {
    const rawIds = selectedIds.size > 0 ? Array.from(selectedIds) : selectedId ? [selectedId] : [];
    const targetNodes = rawIds
      .map((id) => ({ id, found: findNode(id) }))
      .filter((x) => x.found && ensureAi(x.found.node).status !== "running");

    if (!targetNodes.length) {
      if (rawIds.length) showToast("AI 正在分析，无法取消");
      return;
    }

    if (targetNodes.length === 1) {
      await toggleMark(targetNodes[0].id);
      return;
    }

    let action;
    if (preferredNodeId) {
      const pref = findNode(preferredNodeId);
      action = pref && ensureAi(pref.node).status === "queued" ? "unqueue" : "queue";
    } else {
      const allQueued = targetNodes.every((x) => ensureAi(x.found.node).status === "queued");
      action = allQueued ? "unqueue" : "queue";
    }

    const ids = targetNodes.map((x) => x.id);
    try {
      const data = await postQueueBatch(ids, action);
      if (action === "unqueue") {
        showToast(`已取消 ${data?.count ?? ids.length} 个选中节点排队`);
      } else {
        const { queued } = countGlobalQueue();
        showToast(`已标注 ${data?.count ?? ids.length} 个选中节点排队（共 ${queued} 个待处理）`);
      }
    } catch (err) {
      showToast("操作失败: " + err.message);
    }
  }

  async function toggleMark(nodeId) {
    const found = findNode(nodeId);
    if (!found) return;
    const ai = ensureAi(found.node);
    if (ai.status === "running") {
      showToast("AI 正在分析，无法取消");
      return;
    }
    const isQueued = ai.status === "queued";
    try {
      await postQueue(nodeId, "node", isQueued ? "unqueue" : "queue");
      if (isQueued) {
        showToast("已取消当前节点排队");
      } else {
        const { queued } = countGlobalQueue();
        showToast(`已标注排队思考（共 ${queued} 个待处理）`);
      }
    } catch (err) {
      showToast("操作失败: " + err.message);
    }
  }

  function hideContextMenu() {
    ctxMenu.classList.add("hidden");
  }

  function renderContextMenuItems(items, clientX, clientY) {
    ctxMenu.innerHTML = "";
    for (const it of items) {
      if (it.sep) {
        const sep = document.createElement("div");
        sep.className = "ctx-sep";
        ctxMenu.appendChild(sep);
        continue;
      }
      const row = document.createElement("div");
      row.className = "ctx-item";
      if (it.disabled) row.classList.add("disabled");
      if (it.danger) row.classList.add("danger");
      const lbl = document.createElement("span");
      lbl.textContent = it.label;
      const key = document.createElement("span");
      key.className = "ctx-key";
      key.textContent = it.key || "";
      row.appendChild(lbl);
      row.appendChild(key);
      if (!it.disabled) {
        row.addEventListener("click", (e) => {
          e.stopPropagation();
          hideContextMenu();
          it.action();
        });
      }
      ctxMenu.appendChild(row);
    }
    ctxMenu.classList.remove("hidden");
    const mw = ctxMenu.offsetWidth;
    const mh = ctxMenu.offsetHeight;
    const left = Math.min(clientX, window.innerWidth - mw - 12);
    const top = Math.min(clientY, window.innerHeight - mh - 12);
    ctxMenu.style.left = Math.max(8, left) + "px";
    ctxMenu.style.top = Math.max(8, top) + "px";
  }

  function showCanvasContextMenu(clientX, clientY) {
    if (!doc?.root) return;
    const { qCount, mCount } = getSubtreeQueueCounts(doc.root);
    let hasCollapsed = false;
    let hasCollapsible = false;
    walkTree(doc.root, (n) => {
      if (n !== doc.root && Array.isArray(n.children) && n.children.length > 0) {
        if (n.collapsed) hasCollapsed = true;
        else hasCollapsible = true;
      }
    });

    const items = [
      {
        label: "🎯 居中定位视图",
        key: "F",
        action: () => {
          if (!selectedId && doc?.root) setSingleSelection(doc.root.id);
          focusSelectedNode();
        },
      },
      {
        label: "🔍 重置缩放 (100%)",
        key: "",
        action: () => {
          scale = 1;
          centerRoot();
          applyTransform();
        },
      },
      { sep: true },
      { label: "☑ 全选可见节点", key: "Ctrl+A", action: () => selectAllVisible() },
      {
        label: "📂 全部展开节点",
        key: "",
        disabled: !hasCollapsed && !doc.root.collapsed,
        action: () => {
          walkTree(doc.root, (n) => {
            n.collapsed = false;
          });
          render();
          scheduleSave();
        },
      },
      {
        label: "📁 折叠二级以下节点",
        key: "",
        disabled: !hasCollapsible,
        action: () => {
          walkTree(doc.root, (n) => {
            if (n !== doc.root && Array.isArray(n.children) && n.children.length > 0) {
              n.collapsed = true;
            }
          });
          pruneSelection();
          render();
          scheduleSave();
        },
      },
    ];

    if (qCount > 0 || mCount > 0) items.push({ sep: true });
    if (qCount > 0) {
      items.push({
        label: `⏳ 排队思考全部节点（${qCount}）`,
        key: "",
        action: async () => {
          const data = await postQueue(doc.root.id, "branch", "queue");
          const { queued } = countGlobalQueue();
          showToast(`已标注 ${data?.count || qCount} 个节点排队（共 ${queued} 个）`);
        },
      });
    }
    if (mCount > 0) {
      items.push({
        label: `✕ 取消全部排队（${mCount}）`,
        key: "",
        action: async () => {
          const data = await postQueue(doc.root.id, "branch", "unqueue");
          showToast(`已取消 ${data?.count || mCount} 个排队标记`);
        },
      });
    }

    renderContextMenuItems(items, clientX, clientY);
  }

  function showContextMenu(nodeId, clientX, clientY) {
    const found = findNode(nodeId);
    if (!found) return;
    const isMulti = selectedIds.has(nodeId) && selectedIds.size > 1;
    if (isMulti) {
      selectedId = nodeId;
    } else {
      setSingleSelection(nodeId);
    }
    renderSelectionOnly();
    syncPanel();

    const isRoot = !found.parent;
    const ai = ensureAi(found.node);
    const status = ai.status;
    const { qCount, mCount } = getSubtreeQueueCounts(found.node);

    const items = [
      { label: "新增子节点", key: "Tab", action: () => addChild(nodeId) },
      { label: "新增同级节点", key: "Enter", disabled: isRoot, action: () => addSibling(nodeId) },
      { label: "编辑文字", key: "F2", action: () => startEdit(nodeId, false) },
      { sep: true },
    ];

    if (isMulti) {
      let selQueueable = 0;
      let selUnqueueable = 0;
      let selDeletable = 0;
      for (const id of selectedIds) {
        const f = findNode(id);
        if (!f) continue;
        if (f.parent) selDeletable += 1;
        const st = ensureAi(f.node).status;
        if (st === "queued") selUnqueueable += 1;
        else if (st !== "running") selQueueable += 1;
      }
      if (selQueueable > 0) {
        items.push({
          label: `⏳ 标注选中节点排队（${selQueueable}）`,
          key: "` / ·",
          action: () => applyQueueSelected("queue"),
        });
      }
      if (selUnqueueable > 0) {
        items.push({
          label: `✕ 取消选中节点排队（${selUnqueueable}）`,
          key: "` / ·",
          action: () => applyQueueSelected("unqueue"),
        });
      }
      items.push(
        { sep: true },
        {
          label: `删除选中节点（${selDeletable}）`,
          key: "Del",
          danger: true,
          disabled: selDeletable === 0,
          action: () => deleteSelectedNodes(),
        }
      );
      renderContextMenuItems(items, clientX, clientY);
      return;
    }

    if (status === "queued") {
      items.push({ label: "✕ 取消当前节点排队", key: "` / ·", action: () => toggleMark(nodeId) });
    } else if (status === "running") {
      items.push({ label: "AI 分析中…", key: "` / ·", disabled: true, action: () => {} });
    } else {
      items.push({ label: "⏳ 标注排队思考", key: "` / ·", action: () => toggleMark(nodeId) });
    }

    const showBranchQueue = qCount > (status !== "queued" && status !== "running" ? 1 : 0);
    const showBranchUnqueue = mCount > (status === "queued" ? 1 : 0);

    if (showBranchQueue) {
      items.push({
        label: isRoot ? `⟳ 排队思考全部节点（${qCount}）` : `⟳ 排队思考本分支（${qCount}）`,
        key: "",
        action: async () => {
          const data = await postQueue(nodeId, "branch", "queue");
          const { queued } = countGlobalQueue();
          showToast(`已标注 ${data?.count || qCount} 个节点排队（共 ${queued} 个）`);
        },
      });
    }
    if (showBranchUnqueue) {
      items.push({
        label: isRoot ? `✕ 取消全部排队（${mCount}）` : `✕ 取消本分支排队（${mCount}）`,
        key: "",
        action: async () => {
          const data = await postQueue(nodeId, "branch", "unqueue");
          showToast(`已取消 ${data?.count || mCount} 个排队标记`);
        },
      });
    }

    items.push(
      {
        label: "打开详情",
        key: "Space",
        action: () => {
          panelOpen = true;
          syncPanel();
        },
      },
      { sep: true },
      { label: "删除", key: "Del", danger: true, disabled: isRoot, action: () => deleteNode(nodeId) }
    );

    ctxMenu.innerHTML = "";
    for (const it of items) {
      if (it.sep) {
        const sep = document.createElement("div");
        sep.className = "ctx-sep";
        ctxMenu.appendChild(sep);
        continue;
      }
      const row = document.createElement("div");
      row.className = "ctx-item";
      if (it.disabled) row.classList.add("disabled");
      if (it.danger) row.classList.add("danger");
      const lbl = document.createElement("span");
      lbl.textContent = it.label;
      const key = document.createElement("span");
      key.className = "ctx-key";
      key.textContent = it.key;
      row.appendChild(lbl);
      row.appendChild(key);
      row.addEventListener("click", (e) => {
        e.stopPropagation();
        hideContextMenu();
        if (!it.disabled) it.action();
      });
      ctxMenu.appendChild(row);
    }

    ctxMenu.classList.remove("hidden");
    const mw = ctxMenu.offsetWidth;
    const mh = ctxMenu.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = clientX + mw > vw - 8 ? Math.max(8, clientX - mw) : clientX;
    const top = clientY + mh > vh - 8 ? Math.max(8, clientY - mh) : clientY;
    ctxMenu.style.left = `${left}px`;
    ctxMenu.style.top = `${top}px`;
  }

  function startEdit(id, isNew, initChar = null, field = "text") {
    const found = findNode(id);
    if (!found) return;
    editingId = id;
    editingField = field;
    editingIsNew = isNew;
    editingOrigText = field === "note" ? (found.node.note || "") : (found.node.text || "");
    editingInitChar = initChar;
    render();
  }

  function attachInputHandlers(input, id) {
    let finished = false;
    let isDraggingText = false;
    let dragAnchor = null;

    input.addEventListener("click", (e) => e.stopPropagation());
    input.addEventListener("dblclick", (e) => e.stopPropagation());

    input.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      isDraggingText = true;
      dragAnchor = null;
      requestAnimationFrame(() => {
        if (isDraggingText) {
          dragAnchor = input.selectionDirection === "backward" ? input.selectionEnd : input.selectionStart;
        }
      });
    });

    const onWinMove = (e) => {
      if (!isDraggingText || dragAnchor === null) return;
      const r = input.getBoundingClientRect();
      if (e.clientX < r.left - 2 && e.clientY <= r.bottom + 8) {
        input.setSelectionRange(0, dragAnchor, "backward");
      } else if (e.clientX > r.right + 2 && e.clientY >= r.top - 8) {
        input.setSelectionRange(dragAnchor, input.value.length, "forward");
      }
    };

    const onWinUp = () => {
      isDraggingText = false;
      dragAnchor = null;
    };

    window.addEventListener("mousemove", onWinMove);
    window.addEventListener("mouseup", onWinUp);

    const cleanupDrag = () => {
      window.removeEventListener("mousemove", onWinMove);
      window.removeEventListener("mouseup", onWinUp);
    };

    input.addEventListener("keydown", (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Enter" && !(editingField === "note" && e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
        finished = true;
        cleanupDrag();
        commitEditValue(id, input.value);
      } else if (e.key === "Tab") {
        e.preventDefault();
        e.stopPropagation();
        finished = true;
        cleanupDrag();
        const field = editingField;
        const ok = commitEditValue(id, input.value);
        if (field === "text" && ok && findNode(id)) addChild(id);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finished = true;
        cleanupDrag();
        cancelEdit();
      }
    });
    input.addEventListener("blur", () => {
      cleanupDrag();
      if (!finished && editingId === id) {
        finished = true;
        commitEditValue(id, input.value);
      }
    });
  }

  function commitEdit() {
    if (!editingId) return;
    const input = nodesLayer.querySelector(`.node-card[data-id="${editingId}"] .node-input`);
    commitEditValue(editingId, input ? input.value : editingOrigText);
  }

  function commitEditValue(id, rawVal) {
    if (!editingId || editingId !== id) return false;
    const wasNew = editingIsNew;
    const field = editingField;
    editingId = null;
    editingField = "text";
    editingIsNew = false;
    const text = (rawVal || "").trim();
    const found = findNode(id);
    if (!found) {
      render();
      applyPendingRemote();
      return false;
    }
    if (field === "note") {
      if ((found.node.note || "") !== text) {
        pushUndo();
        found.node.note = text;
        scheduleSave();
      }
      render();
      applyPendingRemote();
      return true;
    }
    if (!text && wasNew) {
      if (found.parent) {
        const idx = found.parent.children.findIndex((c) => c.id === id);
        if (idx >= 0) found.parent.children.splice(idx, 1);
        setSingleSelection(found.parent.id);
      }
      render();
      applyPendingRemote();
      return false;
    }
    if (text && found.node.text !== text) {
      if (!wasNew) pushUndo();
      found.node.text = text;
      scheduleSave();
    } else if (wasNew && text) {
      scheduleSave();
    }
    render();
    applyPendingRemote();
    return true;
  }

  function cancelEdit() {
    const id = editingId;
    const field = editingField;
    const wasNew = editingIsNew;
    editingId = null;
    editingField = "text";
    editingIsNew = false;
    const found = id ? findNode(id) : null;
    if (found && wasNew) {
      if (found.parent) {
        const idx = found.parent.children.findIndex((c) => c.id === id);
        if (idx >= 0) found.parent.children.splice(idx, 1);
        setSingleSelection(found.parent.id);
      }
    } else if (found) {
      if (field === "note") found.node.note = editingOrigText;
      else found.node.text = editingOrigText;
    }
    render();
    applyPendingRemote();
  }

  function addChild(parentId) {
    const found = findNode(parentId);
    if (!found) return;
    pushUndo();
    found.node.collapsed = false;
    const child = makeNode("");
    found.node.children = found.node.children || [];
    found.node.children.push(child);
    setSingleSelection(child.id);
    startEdit(child.id, true);
  }

  function addSibling(nodeId) {
    const found = findNode(nodeId);
    if (!found) return;
    if (!found.parent) {
      addChild(nodeId);
      return;
    }
    pushUndo();
    const sib = makeNode("");
    const list = found.parent.children;
    const idx = list.findIndex((c) => c.id === nodeId);
    list.splice(idx + 1, 0, sib);
    setSingleSelection(sib.id);
    startEdit(sib.id, true);
  }

  function deleteNode(nodeId) {
    const found = findNode(nodeId);
    if (!found || !found.parent) return;
    pushUndo();
    const list = found.parent.children;
    const idx = list.findIndex((c) => c.id === nodeId);
    list.splice(idx, 1);
    setSingleSelection(list.length > 0 ? list[Math.min(idx, list.length - 1)].id : found.parent.id);
    render();
    scheduleSave();
  }

  function deleteSelectedNodes() {
    const toDelete = Array.from(selectedIds).filter((id) => {
      const f = findNode(id);
      return f && f.parent;
    });
    if (!toDelete.length) return;
    if (toDelete.length === 1) {
      deleteNode(toDelete[0]);
      return;
    }
    pushUndo();
    const delSet = new Set(toDelete);
    (function prune(node) {
      if (!Array.isArray(node.children)) return;
      node.children = node.children.filter((c) => !delSet.has(c.id));
      for (const c of node.children) prune(c);
    })(doc.root);
    setSingleSelection(doc.root.id);
    render();
    scheduleSave();
  }

  function syncPanel() {
    detailPanel.classList.toggle("hidden", !panelOpen);
    if (!panelOpen || !selectedId) return;
    const found = findNode(selectedId);
    if (!found) return;
    const node = found.node;
    const ai = ensureAi(node);

    panelTitle.textContent = node.text || "未命名";
    if (document.activeElement !== panelQuestion) {
      panelQuestion.value = node.text || "";
    }
    panelQuestion.style.height = "auto";
    panelQuestion.style.height = Math.max(68, panelQuestion.scrollHeight) + "px";

    if (document.activeElement !== panelNote) {
      panelNote.value = node.note || "";
    }
    if (document.activeElement !== panelInstruction) {
      panelInstruction.value = ai.instruction || "";
    }

    const stMap = {
      idle: "待命",
      queued: "⏳ 排队中",
      running: "分析中…",
      done: "已完成",
      error: "出错",
    };
    panelAiStatus.textContent = stMap[ai.status] || ai.status;

    const hasError = Boolean(ai.status === "error" && ai.error);
    const r = ai.result;
    const hasResult = Boolean(r && r.headline);
    const hist = ai.history || [];
    const hasAnyAnswer = hasError || hasResult || hist.length > 0;

    panelAnswerSection.classList.toggle("hidden", !hasAnyAnswer);

    if (hasError) {
      panelErrorBox.textContent = ai.error;
      panelErrorBox.classList.remove("hidden");
    } else {
      panelErrorBox.classList.add("hidden");
    }

    if (hasResult) {
      panelResultBox.classList.remove("hidden");
      resultLabelBadge.textContent = r.label || "信息";
      resultLabelBadge.className = "label-badge " + labelBadgeClass(r.label);
      resultHeadline.textContent = r.headline;
      resultDetail.innerHTML = renderLightMarkdown(r.detail || "");
      const srcTxt = (r.sources || []).length ? `来源：${r.sources.join("、")}` : "";
      const timeTxt = r.runAt ? `时间：${r.runAt.replace("T", " ").slice(0, 19)}` : "";
      const durTxt = r.durationSec != null ? `用时：${r.durationSec}s` : "";
      resultMeta.textContent = [srcTxt, timeTxt, durTxt].filter(Boolean).join(" · ");
    } else {
      panelResultBox.classList.add("hidden");
    }

    if (hist.length > 0) {
      panelHistoryBox.classList.remove("hidden");
      historyCount.textContent = String(hist.length);
      historyList.innerHTML = hist
        .map(
          (h) =>
            `<div class="history-item"><strong>[${escapeHtml(h.label)}] ${escapeHtml(
              h.headline
            )}</strong><div style="color:#6b7280;font-size:11px;margin-top:2px;">${escapeHtml(
              (h.runAt || "").replace("T", " ").slice(0, 19)
            )}</div></div>`
        )
        .join("");
    } else {
      panelHistoryBox.classList.add("hidden");
    }
  }

  panelQuestion.addEventListener("focus", () => { isPanelTyping = true; panelUndoPushed = false; });
  panelQuestion.addEventListener("blur", () => { isPanelTyping = false; panelUndoPushed = false; render(); applyPendingRemote(); });
  panelQuestion.addEventListener("input", () => {
    const found = findNode(selectedId);
    if (!found) return;
    if (!panelUndoPushed) { pushUndo(); panelUndoPushed = true; }
    panelQuestion.style.height = "auto";
    panelQuestion.style.height = Math.max(68, panelQuestion.scrollHeight) + "px";
    found.node.text = panelQuestion.value;
    panelTitle.textContent = found.node.text || "未命名";
    const titleEl = nodesLayer.querySelector(`.node-card[data-id="${selectedId}"] .node-title`);
    if (titleEl) titleEl.textContent = found.node.text || (selectedId === doc.root.id ? "中心主题" : "未命名");
    scheduleSave();
  });

  panelNote.addEventListener("focus", () => { isPanelTyping = true; panelUndoPushed = false; });
  panelNote.addEventListener("blur", () => { isPanelTyping = false; panelUndoPushed = false; render(); applyPendingRemote(); });
  panelNote.addEventListener("input", () => {
    const found = findNode(selectedId);
    if (!found) return;
    if (!panelUndoPushed) { pushUndo(); panelUndoPushed = true; }
    found.node.note = panelNote.value;
    scheduleSave();
  });

  panelInstruction.addEventListener("focus", () => { isPanelTyping = true; panelUndoPushed = false; });
  panelInstruction.addEventListener("blur", () => { isPanelTyping = false; panelUndoPushed = false; applyPendingRemote(); });
  panelInstruction.addEventListener("input", () => {
    const found = findNode(selectedId);
    if (!found) return;
    if (!panelUndoPushed) { pushUndo(); panelUndoPushed = true; }
    ensureAi(found.node).instruction = panelInstruction.value;
    scheduleSave();
  });

  $("btn-close-panel").addEventListener("click", () => {
    panelOpen = false;
    syncPanel();
  });

  btnRefreshAi.addEventListener("click", () => {
    if (window.__MCP_APP__?.canSendMessage?.()) {
      triggerMcpRefresh();
      return;
    }
    const { queued, running } = countGlobalQueue();
    if (queued > 0) {
      showToast(`已标注 ${queued} 个节点排队，请在 Antigravity 中发送「刷新」`);
    } else if (running > 0) {
      showToast(`AI 正在分析 ${running} 个节点，结果将自动刷新`);
    } else {
      showToast("请先按 ` / · 或点击 ⏳ 标注至少一个排队节点");
    }
  });

  btnRefreshAi.addEventListener("mouseenter", () => {
    if (!doc?.root) return;
    walkTree(doc.root, (n) => {
      if (n.ai && (n.ai.status === "queued" || n.ai.status === "running")) {
        const card = nodesLayer.querySelector(`.node-card[data-id="${n.id}"]`);
        if (card) card.classList.add("scope-hint");
      }
    });
  });

  btnRefreshAi.addEventListener("mouseleave", () => {
    nodesLayer.querySelectorAll(".node-card.scope-hint").forEach((el) => el.classList.remove("scope-hint"));
  });

  document.addEventListener("mousedown", (e) => {
    if (!e.target.closest("#ctx-menu")) hideContextMenu();
  });
  window.addEventListener("blur", hideContextMenu);

  viewportEl.addEventListener("contextmenu", (e) => {
    if (e.target.closest(".node-card")) return;
    e.preventDefault();
    if (suppressNextContextMenu) {
      suppressNextContextMenu = false;
      return;
    }
    if (editingId) commitEdit();
    showCanvasContextMenu(e.clientX, e.clientY);
  });

  $("btn-help").addEventListener("click", (e) => {
    e.stopPropagation();
    mountPopover.classList.add("hidden");
    helpPopover.classList.toggle("hidden");
  });

  fileNameEl.addEventListener("click", async (e) => {
    e.stopPropagation();
    helpPopover.classList.add("hidden");
    const willOpen = mountPopover.classList.contains("hidden");
    if (willOpen) {
      try {
        const info = await apiMount("");
        if (info?.active) currentFilePath = info.active;
        if (Array.isArray(info?.recent)) recentMounts = info.recent;
      } catch {}
      renderMountPopover();
      mountPopover.classList.remove("hidden");
    } else {
      mountPopover.classList.add("hidden");
    }
  });

  mountPopover.addEventListener("click", (e) => e.stopPropagation());
  btnMountProject.addEventListener("click", () => pickProjectAndMount());

  document.addEventListener("click", () => {
    helpPopover.classList.add("hidden");
    mountPopover.classList.add("hidden");
  });

  let isRightDown = false;
  let rightPointerStart = { x: 0, y: 0 };
  let isMarquee = false;
  let marqueeStarted = false;
  let marqueeStart = { x: 0, y: 0 };
  let marqueeMod = false;
  let marqueeShift = false;
  let marqueeBaseIds = new Set();

  viewportEl.addEventListener("mousedown", (e) => {
    if (e.button === 2) {
      if (e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT") return;
      isRightDown = true;
      isPanning = false;
      rightPointerStart = { x: e.clientX, y: e.clientY };
      panStart = { x: e.clientX - panX, y: e.clientY - panY };
      return;
    }
    if (e.button !== 0) return;
    if (e.target.closest(".node-card")) return;
    e.preventDefault();
    if (editingId) commitEdit();
    if (confirmDeleteId) {
      confirmDeleteId = null;
      render();
    }
    isMarquee = true;
    marqueeStarted = false;
    marqueeStart = { x: e.clientX, y: e.clientY };
    marqueeMod = e.ctrlKey || e.metaKey;
    marqueeShift = e.shiftKey;
    marqueeBaseIds = new Set(selectedIds);
  });

  window.addEventListener("mousemove", (e) => {
    if (isRightDown) {
      const moved = Math.hypot(e.clientX - rightPointerStart.x, e.clientY - rightPointerStart.y);
      if (!isPanning && moved >= 4) {
        isPanning = true;
        viewportEl.classList.add("panning");
        hideContextMenu();
      }
      if (isPanning) {
        panX = e.clientX - panStart.x;
        panY = e.clientY - panStart.y;
        applyTransform();
      }
      return;
    }

    if (!isMarquee) return;
    const moved = Math.hypot(e.clientX - marqueeStart.x, e.clientY - marqueeStart.y);
    if (!marqueeStarted && moved >= 4) {
      marqueeStarted = true;
      marqueeBox.classList.remove("hidden");
    }
    if (!marqueeStarted) return;

    const vRect = viewportEl.getBoundingClientRect();
    const x1 = Math.min(marqueeStart.x, e.clientX);
    const y1 = Math.min(marqueeStart.y, e.clientY);
    const x2 = Math.max(marqueeStart.x, e.clientX);
    const y2 = Math.max(marqueeStart.y, e.clientY);

    marqueeBox.style.left = x1 - vRect.left + "px";
    marqueeBox.style.top = y1 - vRect.top + "px";
    marqueeBox.style.width = x2 - x1 + "px";
    marqueeBox.style.height = y2 - y1 + "px";

    const hitIds = new Set();
    let lastHitId = null;
    nodesLayer.querySelectorAll(".node-card").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.right >= x1 && r.left <= x2 && r.bottom >= y1 && r.top <= y2) {
        hitIds.add(el.dataset.id);
        lastHitId = el.dataset.id;
      }
    });

    selectedIds.clear();
    if (marqueeMod) {
      for (const id of marqueeBaseIds) {
        if (!hitIds.has(id)) selectedIds.add(id);
      }
      for (const id of hitIds) {
        if (!marqueeBaseIds.has(id)) selectedIds.add(id);
      }
    } else if (marqueeShift) {
      for (const id of marqueeBaseIds) selectedIds.add(id);
      for (const id of hitIds) selectedIds.add(id);
    } else {
      for (const id of hitIds) selectedIds.add(id);
    }

    if (lastHitId && selectedIds.has(lastHitId)) {
      selectedId = lastHitId;
    } else if (selectedIds.size > 0) {
      const arr = Array.from(selectedIds);
      selectedId = arr[arr.length - 1];
    } else {
      selectedId = null;
    }
    selectionAnchorId = selectedId;
    renderSelectionOnly();
  });

  window.addEventListener("mouseup", (e) => {
    if (e.button === 2 && isRightDown) {
      isRightDown = false;
      if (isPanning) {
        isPanning = false;
        viewportEl.classList.remove("panning");
        suppressNextContextMenu = true;
        setTimeout(() => {
          suppressNextContextMenu = false;
        }, 100);
      }
      return;
    }

    if (e.button === 0 && isMarquee) {
      isMarquee = false;
      marqueeBox.classList.add("hidden");
      if (marqueeStarted) {
        syncPanel();
      } else {
        if (panelOpen && !e.target.closest("#detail-panel")) {
          panelOpen = false;
          syncPanel();
        }
        if (!marqueeMod && !marqueeShift && selectedIds.size > 1) {
          setSingleSelection(selectedId);
          renderSelectionOnly();
        }
      }
    }
  });

  viewportEl.addEventListener(
    "wheel",
    (e) => {
      hideContextMenu();
      e.preventDefault();
      const rect = viewportEl.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      const nextScale = Math.min(2, Math.max(0.4, scale * factor));
      panX = mx - ((mx - panX) / scale) * nextScale;
      panY = my - ((my - panY) / scale) * nextScale;
      scale = nextScale;
      applyTransform();
    },
    { passive: false }
  );

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !ctxMenu.classList.contains("hidden")) {
      hideContextMenu();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !editingId && window.__MCP_APP__?.canSendMessage?.()) {
      const a = document.activeElement;
      if (a && (a.tagName === "TEXTAREA" || a.tagName === "INPUT")) a.blur();
      e.preventDefault();
      triggerMcpRefresh();
      return;
    }
    if (editingId) return;
    const active = document.activeElement;
    if (active && (active.tagName === "TEXTAREA" || active.tagName === "INPUT")) {
      if (e.key === "Escape") {
        active.blur();
        panelOpen = false;
        syncPanel();
      }
      return;
    }

    const mod = e.ctrlKey || e.metaKey;
    if (mod && (e.key.toLowerCase() === "z" || e.code === "KeyZ")) {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && (e.key.toLowerCase() === "y" || e.code === "KeyY")) {
      e.preventDefault();
      redo();
      return;
    }

    if (mod && (e.key.toLowerCase() === "a" || e.code === "KeyA")) {
      e.preventDefault();
      selectAllVisible();
      return;
    }

    if (e.code === "Backquote" || e.key === "`" || e.key === "·") {
      if (!mod && !e.altKey) {
        e.preventDefault();
        toggleMarkSelected();
        return;
      }
    }
    if ((e.key === "f" || e.key === "F" || e.code === "KeyF") && !mod && !e.altKey) {
      e.preventDefault();
      focusSelectedNode();
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      if (selectedId) addChild(selectedId);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (selectedId) addSibling(selectedId);
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      if (selectedIds.size > 1) deleteSelectedNodes();
      else if (selectedId) deleteNode(selectedId);
    } else if (e.key === "F2") {
      e.preventDefault();
      if (selectedId) startEdit(selectedId, false);
    } else if (e.key === " ") {
      e.preventDefault();
      panelOpen = !panelOpen;
      syncPanel();
    } else if (e.key === "Escape") {
      if (confirmDeleteId) {
        confirmDeleteId = null;
        render();
      } else if (!helpPopover.classList.contains("hidden")) {
        helpPopover.classList.add("hidden");
      } else if (panelOpen) {
        panelOpen = false;
        syncPanel();
      } else if (selectedIds.size > 1) {
        setSingleSelection(selectedId || doc.root.id);
        renderSelectionOnly();
      }
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const found = findNode(selectedId);
      if (found?.parent) {
        setSingleSelection(found.parent.id);
        renderSelectionOnly();
        syncPanel();
      }
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      const found = findNode(selectedId);
      if (found?.node.children?.length) {
        if (found.node.collapsed) {
          found.node.collapsed = false;
          setSingleSelection(found.node.children[0].id);
          render();
          scheduleSave();
        } else {
          setSingleSelection(found.node.children[0].id);
          renderSelectionOnly();
          syncPanel();
        }
      }
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const found = findNode(selectedId);
      if (!found?.parent) return;
      const list = found.parent.children;
      const idx = list.findIndex((c) => c.id === selectedId);
      const next = e.key === "ArrowUp" ? idx - 1 : idx + 1;
      if (next >= 0 && next < list.length) {
        setSingleSelection(list[next].id);
        renderSelectionOnly();
        syncPanel();
      }
    } else if (!mod && !e.altKey && e.key.length === 1) {
      e.preventDefault();
      if (selectedId) startEdit(selectedId, false, e.key);
    }
  });

  function applyPendingRemote() {
    if (!pendingRemoteDoc || editingId || isPanelTyping) return;
    const remote = pendingRemoteDoc;
    pendingRemoteDoc = null;
    normalizeDoc(remote);
    detectUpdatedNodes(remote.root);
    doc = remote;
    pruneSelection();
    render();
  }

  function formatMountLabel(filePath, fallbackName) {
    if (!filePath) return fallbackName || "默认导图";
    const parts = String(filePath).split(/[\\/]+/).filter(Boolean);
    if (parts.length >= 2) {
      const folder = parts[parts.length - 2];
      const fname = parts[parts.length - 1];
      return fname === ".mindmap.json" ? `📁 ${folder}` : `${folder}/${fname}`;
    }
    return parts[0] || fallbackName || "默认导图";
  }

  async function reloadDoc(isInit) {
    const payload = await apiGetDoc();
    if (payload.filePath) currentFilePath = payload.filePath;
    if (payload.fileName || payload.filePath) {
      fileNameEl.textContent = formatMountLabel(currentFilePath, payload.fileName);
      fileNameEl.title = currentFilePath ? `当前项目导图：${currentFilePath}（点击切换项目）` : "点击切换项目";
    }
    if (Array.isArray(payload.recent)) recentMounts = payload.recent;
    const remote = payload.doc;
    normalizeDoc(remote);
    if (isInit) {
      doc = remote;
      setSingleSelection(doc.root.id);
      recordRunAts(doc.root);
      render();
    } else if (editingId || isPanelTyping) {
      pendingRemoteDoc = remote;
    } else {
      detectUpdatedNodes(remote.root);
      doc = remote;
      pruneSelection();
      render();
    }
  }

  async function pollRev() {
    try {
      const data = await apiGetRev();
      setStatus("已保存", true);
      if (data.filePath) currentFilePath = data.filePath;
      if (data.file || data.filePath) {
        fileNameEl.textContent = formatMountLabel(currentFilePath, data.file);
        fileNameEl.title = currentFilePath ? `当前项目导图：${currentFilePath}（点击切换项目）` : "点击切换项目";
      }
      if (doc && data.rev > doc.rev && !knownRevs.has(data.rev)) {
        await reloadDoc(false);
      }
    } catch {
      setStatus("⚠ 服务未连接", false);
    }
  }

  const globalGuardEl = $("global-guard");
  const appEl = $("app");

  function startMindmapRuntime() {
    reloadDoc(true).then(() => {
      setInterval(pollRev, 1000);
      setInterval(updateLiveTimers, 1000);
    });
  }

  if (isMcpApp() && window.__MCP_APP__?.onHostReady) {
    window.__MCP_APP__.onHostReady(() => {
      if (!window.__MCP_APP__.canSendMessage()) {
        if (appEl) appEl.classList.add("hidden");
        if (globalGuardEl) globalGuardEl.classList.remove("hidden");
        return;
      }
      updateRefreshBtn();
      startMindmapRuntime();
    });
  } else {
    startMindmapRuntime();
  }
})();
