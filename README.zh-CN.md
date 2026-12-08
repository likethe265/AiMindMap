[English](README.md) | **简体中文**

# AI 思维导图（ai-mindmap）

> **人机复合思考：在每个节点上标注、提问、排队、局部更新，并用个人笔记配合 AI 逐层演进。**
>
> 专为 **Antigravity IDE** 打造的零依赖 MCP App 思维导图插件：**左聊天、右导图**协同推演。每个节点都支持**标注排队、独立提问、局部重算更新（保留历史）、个人记笔记与 AI 总结融合**，并沿着父子逻辑链将你的判断与 AI 结论共同传递给下一层，按项目自动沉淀为 `.mindmap.json`。

![AI 思维导图双栏工作区演示](docs/images/demo-workspace.png)

---

## 核心特色：节点式标注、提问、排队、更新 × 个人笔记与 AI 复合思考

![传统线性聊天 vs AI 思维导图复合思考对比](docs/images/demo-advantages.png)

传统线性聊天窗口在复杂分析中很难做到“人机协同沉淀”：你无法把自己的判断批注到某一个具体结论上，改一个前提就要重开对话，多个分支混在长消息里越聊越乱。

`ai-mindmap` 把思考变成**可随时标注、排队、局部更新且融合个人笔记的逻辑图（Graph）**：

1. **随时标注、提问与批量排队（`` ` `` / 框选多选）**
   任意节点都可以作为独立问题（支持填写 `补充指令`）。单节点按 `` ` `` 键或点击 `⏳`，也可以框选多个节点或右键整条分支批量标注排队，一键交给 AI 并发查证。
2. **节点式局部更新（原地重算 + 保留历史）**
   发现某个前提变了或想换个问法？直接修改该节点的问题、笔记或指令并重新排队，**只更新这一个节点或这一支下游分支**，新结论原地覆盖并自动留存历史版本，导图其余部分稳固不动。
3. **个人记笔记 × AI 回答的复合思考闭环（核心亮点）**
   - AI 处理完节点后，会把 **100 字以内的核心精要** 写入节点的 **笔记（Notes）**，把完整推演写入 **AI 回答**；
   - **你可以随时双击节点摘要或打开详情面板，加入自己的个人笔记、取舍判断与修正结论**；
   - 当你继续向子节点追问时，AI 会沿着 `根节点 → 上层祖先 → 直接父节点 → 当前节点` 接收上下文——**你在父节点记下的个人笔记 + AI 产出的结论，会一起作为子节点的推理前提**，真正实现“人定方向/批注 + AI 查证/展开”的复合思考，完全不依赖脆弱的聊天历史。
4. **父先子后波次调度 & 省 60%–80% Token**
   同父节点下的兄弟节点共享同一份 `sharedAncestors` 并发执行；父子节点同时排队时自动先跑父节点并写回 `note` 与结论，再推进子节点继承最新结果（直接父节点传完整 `detail`，更上层祖先只传精要 `note + headline`）。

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
