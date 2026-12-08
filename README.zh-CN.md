[English](README.md) | **简体中文**

# AI 思维导图（ai-mindmap）

> **告别线性聊天刷屏，让 AI 以「节点式 + 逻辑链式」增量更新思考。**
>
> 专为 **Antigravity IDE** 打造的零依赖 MCP App 思维导图插件：**左聊天、右导图**协同推演，按项目自动沉淀 `.mindmap.json`，支持沿着思维导图父子逻辑链逐层继承上下文、局部节点精准重算更新、一键向当前会话发送刷新，以及中英文界面自动/手动切换。

![AI 思维导图双栏工作区演示](docs/images/demo-workspace.png)

---

## 为什么需要「节点式、逻辑链式」AI 思考？

![传统线性聊天 vs AI 思维导图优势对比](docs/images/demo-advantages.png)

传统线性聊天窗口在复杂分析中很容易“越聊越乱”：追问几轮后前提被淹没、改一个假设就得重开对话、多个分支问题混在一起难以沉淀。

`ai-mindmap` 把 AI 的思考过程直接变成**可局部更新的逻辑树（Graph）**：
1. **节点式精准更新（局部重算，不推倒重来）**：
   每个节点都是一个独立的思考单元。你可以随时修改某个节点的问题、补充笔记或调整 `补充指令`，只对这**一个节点**或**这一条分支**重新排队刷新——结果原地覆盖更新并保留历史版本，其余分支稳固不动。
2. **逻辑链式逐层推演（由父导出子，不靠聊天记忆）**：
   在子节点发问时，AI 不是凭模糊的聊天历史瞎猜，而是沿着 `根节点 → 上层祖先 → 直接父节点 → 当前节点` 的逻辑链条接收上下文——**上一层的推导结论直接作为下一层的推理前提**，即使新开会话也能无缝续推。
3. **同层分支复用与父先子后调度**：
   同一父节点下的多个子节点共享同一份父链结论并发查证；若父节点与子节点同时排队，系统自动按拓扑波次先完成父节点并写回结论，再让子节点继承最新结论继续向下推导。

---

## 核心特性

- **左聊天 + 右导图协同工作流**
  在项目会话右侧边栏（`aux_pane`）打开导图，选中任意节点或框选多个节点标注排队思考后，点击右上角 **🚀 一键刷新**（或 `Ctrl + Enter`），自动向左侧当前项目会话发送刷新指令，AI 调用当前项目代码库与技能查证后，逐个将结果实时写回导图。
- **一个项目一个 JSON 自动沉淀**
  只需点击左上角项目名 → **📂 选择项目文件夹…**，插件即自动在 `<项目根目录>/.mindmap.json` 创建、读取并加锁维护导图数据；在项目对话中让 AI 打开导图时也会自动绑定当前项目。
- **Graph 分层思维链（不依赖聊天历史）**
  - **逐层继承**：子节点提问自动携带整条父节点链的脉络，直接父节点保留完整结论与详答（`text + note + headline + detail`），更上层祖先只传精要笔记（`text + note + headline`），大幅节省 Token。
  - **共享父节点复用**：同一父节点下的多个兄弟节点在 `sharedAncestors` 中共享同一份父链上下文并并发处理。
  - **父先子后波次执行**：父子节点同时排队时，按拓扑波次先完成父节点并写回 `note` 与结论，再推进子节点继承最新推导。
- **导图留精要、对话给详答**
  每个节点同时维护 **精要笔记（≤100 字，直接显示在画布卡片上）** 与 **结构化详答（在右侧详情面板与聊天窗口展示）**。
- **双语支持（自动检测 + 手动切换）**
  自动识别系统语言（中文 / English），并可通过右上角 `中文 / EN` 按钮随时手动切换，偏好自动持久化。
- **全局模式保护**
  从左侧全局入口打开时，由于未绑定具体项目会话，界面仅显示网格底板与引导提示，防止误操作，引导用户在项目会话右侧边栏中打开。

---

## 演示预览

### 1. 双栏协同与节点详情面板
点击节点按 `Space` 或右键 **打开详情**，即可查看/编辑 **题目**、**精要笔记**、**AI 回答（含结论徽标、来源与耗时）**、**历史版本** 与 **补充指令**：

![节点详情面板演示](docs/images/demo-detail-panel.png)

### 2. Graph 分层思维链与波次调度原理
![Graph 分层思维链架构图](docs/images/demo-graph-flow.png)

---

## 安装指南

### 前置要求
- **Python 3.10+**（零第三方依赖，仅使用 Python 标准库）
- 支持 `tkinter`（用于「选择项目文件夹」系统弹窗；Windows / macOS 官方 Python 默认自带）
- **Antigravity IDE**

### 安装步骤

1. **克隆或下载本仓库**
   ```bash
   git clone https://github.com/<your-username>/AiMindMap.git
   ```

2. **复制到 Antigravity 插件目录**
   - **Windows (PowerShell)**：
     ```powershell
     $src = "D:\Project\Github\AiMindMap"
     $dst = "$env:USERPROFILE\.gemini\config\plugins\ai-mindmap"
     New-Item -ItemType Directory -Force -Path $dst | Out-Null
     Copy-Item -Force "$src\plugin.json", "$src\mcp_config.json", "$src\mcp_server.py", "$src\mm.py", "$src\server.py" $dst
     Copy-Item -Recurse -Force "$src\assets", "$src\static", "$src\skills" $dst
     ```
   - **macOS / Linux**：
     ```bash
     mkdir -p ~/.gemini/config/plugins/ai-mindmap
     cp -r plugin.json mcp_config.json mcp_server.py mm.py server.py assets static skills ~/.gemini/config/plugins/ai-mindmap/
     ```

3. **确认 `skills/mindmap-ai/SKILL.md` 中的脚本路径**
   将 `SKILL.md` 中的 `mm.py` 路径指向你本机插件目录中的 `mm.py`（例如 `C:\Users\<用户名>\.gemini\config\plugins\ai-mindmap\mm.py`）。

4. **在 Antigravity 中启用插件**
   打开 Antigravity 插件管理页，启用 **AI 思维导图（ai-mindmap）**（更新覆盖后关闭再重新启用一次即可清掉页面缓存）。

---

## 使用教学

### 第一步：在项目会话中打开导图
> 注意：请务必在**具体项目的对话窗口**中打开，不要从全局插件栏直接打开。

1. 打开任意项目会话（左侧为对话区）。
2. 在右侧面板菜单中依次进入 **Overview → Plugins → AI 思维导图**，或者直接在对话中对 AI 发送：**「打开思维导图」**。

### 第二步：绑定当前项目
- 如果是对话中让 AI 打开的，通常会自动绑定 `<当前项目>/.mindmap.json`。
- 如果是手动从右侧打开，点击左上角项目名称 → **📂 选择项目文件夹…**，选中你的项目根目录即可。此后该项目的所有导图都会自动沉淀在 `<项目根目录>/.mindmap.json`。

### 第三步：构建导图并标注排队思考
1. 按 `Tab` 添加子节点、按 `Enter` 添加同级节点，输入你想探究的问题。
2. 对需要 AI 思考的节点按 `` ` ``（或 `·` 键 / 点击节点右下角 `⏳` 图标 / 框选多选后右键批量标注），节点会变为 **排队中** 状态。

### 第四步：一键刷新，自动推导写回
1. 点击右上角 **🚀 一键刷新 (N)**（或按 `Ctrl + Enter`）。
2. 左侧聊天框会自动发出：`刷新导图队列（当前导图：<项目路径>/.mindmap.json）`。
3. 当前项目的 AI 会读取分层思维链上下文，结合你的项目代码、工作区技能或联网检索进行查证，**答完一个、实时刷新一个**，并在左侧聊天中给出完整详答。

---

## 快捷键与操作速查

| 快捷键 / 操作 | 功能说明 |
| :--- | :--- |
| `Tab` | 新建子节点（下一级） |
| `Enter` | 新建同级节点 |
| `F2` / 双击 / 直接打字 | 编辑节点标题（双击下方摘要可编辑笔记） |
| `方向键` | 在节点间移动选中 |
| `Ctrl / Shift + 点击` | 复选 / 取消复选 / 范围多选 |
| `左键空白拖动` | 框选多个节点 |
| `右键拖动 / 点击` | 平移画布 / 弹出画布或节点菜单 |
| `Ctrl + 滚轮` | 缩放画布 |
| `Ctrl + A` | 全选可见节点 |
| `F` | 居中并缩放选中节点 |
| `Delete` / `Backspace` | 删除选中节点 |
| `` ` `` / `·`（Esc 下方） | 标注排队思考 / 取消排队 |
| `Ctrl + Enter` | 一键发送「刷新导图队列」 |
| `Space` | 开关右侧详情面板 |
| `Ctrl + Z` / `Ctrl + Y` | 撤销 / 重做 |

---

## 项目结构与 CLI 说明

```text
AiMindMap/
├── plugin.json               # Antigravity 插件清单
├── mcp_config.json           # MCP 服务启动配置（使用 ${PLUGIN_ROOT} 与 ${PLUGIN_DATA}）
├── mcp_server.py             # 零依赖 MCP App stdio 服务端与桥接注入
├── mm.py                     # 导图数据读写、文件锁、项目自动绑定与 Graph 队列调度 CLI
├── server.py                 # 可选独立 HTTP 预览服务（python server.py）
├── assets/
│   └── logo.svg              # 插件图标
├── docs/
│   └── images/               # README 演示图片
├── skills/
│   └── mindmap-ai/SKILL.md   # AI 处理导图队列的技能指令
└── static/
    ├── index.html            # 导图前端页面结构
    ├── style.css             # 暗色网格主题与面板样式
    └── app.js                # 导图交互、布局引擎、多语言 i18n 与 MCP 通信
```

### `mm.py` 常用命令
```bash
# 查看或切换当前项目导图
python mm.py mount --project <项目目录>

# 获取当前波次待处理节点（含分层 sharedAncestors）并标为 running
python mm.py queued --start --file "<项目目录>/.mindmap.json"

# 写回单个节点结论与精要笔记
python mm.py result <node_id> --headline "简短结论" --label 信息 --detail-file detail.txt --note-file note.txt --sources "来源1;来源2"
```

---

## 开源协议

MIT License
