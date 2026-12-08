---
name: mindmap-ai
description: 处理 AI 思维导图（ai-mindmap）中状态为 queued 的 AI 节点；当用户说“刷新/处理导图队列/刷新导图/处理思维导图AI节点”时立即扫描当前挂载导图队列、写回回答与精要笔记，并给出对话回复。
---

# AI 思维导图队列处理技能

导图中的所有节点都支持 AI 思考。本技能只关心节点是否被标注为 `queued`：凡是 `queued` 的节点，逐个回答问题、记录完整回答到 `ai.result`，并提炼精要观点填充到节点 `note`（笔记）。

> **一个项目一个 JSON 沉淀规范**：每个项目固定使用项目根目录下的 `<项目根目录>/.mindmap.json` 作为导图沉淀文件。
> - 打开导图时，调用 `open_mindmap` 并传入 `workspace`（当前项目根目录），会自动创建并挂载 `<项目根目录>/.mindmap.json`。
> - 刷新队列时，优先使用触发消息中指定的路径（如 `（当前导图：<path>）`）作为 `--file` 参数；若消息未指定路径且当前项目根目录存在 `.mindmap.json`，则使用 `--file "<当前项目根目录>/.mindmap.json"` 并同步 `mm.py mount`。

## 执行步骤

1. **一步获取队列并标为分析中**
   运行以下命令获取所有 `queued` 节点（含 `path`、`siblings`、`children`、`note`、`lastResult` 完整上下文）并同时将其全部标为 `running`（若已知当前项目/指定路径，加上 `--file "<path>"`）：
   ```bash
   python "D:\Project\Github\AiMindMap\mm.py" queued --start
   ```
   若返回空列表 `[]`，直接回复“队列为空”并结束。

2. **并发获取数据（优先使用当前工作区专业技能）**
   - 把 `path`、`siblings`、`children`、`note` 作为整体导图上下文；`instruction` 为空时直接把 `text` 当作要回答的问题。
   - **优先利用当前环境可用的专业技能与工具**：若当前工作区存在专有数据或领域技能（例如金融投研项目中的 `ad_api`、`ad_fundamental_analysis`、`ad_technical_analysis`、`ad_announcement_analysis`、`ad_factor_analysis` 等），先按需读对应 `SKILL.md` 并并发调用其脚本/工具；若无专有技能或缺少凭证，再使用 `search_web` 或代码搜索工具查证。
   - 若有多个节点，**在同一个 turn 内并发查证**所有节点所需数据，不要串行等待。

3. **客观写回结论（逐个写回，及时反馈）**
   - 严格依据数据和用户设定的条件做客观判断，**禁止给出买卖建议或投资推荐**。
   - `label` 必须从以下四个值中选择：`满足`、`接近`、`未满足`、`信息`（一般性问答用 `信息`，有明确判断条件时用 `满足`/`接近`/`未满足`）。
   - `headline` 不超过 30 字，包含关键数值。
   - **同时填充 AI 回答与精简摘要笔记**：
     - `ai.result`（`--headline` + `--detail-file`）存结构化的完整 AI 回答；
     - 节点 `note`（`--note-file`）存对该 AI 回答的**极简核心摘要（严格控制在 100 字以内）**：用 1–2 句直击本质与关键数据，**不要写题目本身**，不铺陈细节。
   - `sources` 列出所用数据接口、脚本或公告来源（多个用 `;` 分隔）。
   - **逐个写回**：多个节点并发查完数据后，**不要攒到最后一起批量写**，每分析完一个节点就立即用 `result` 写回，让导图面板实时“答一个、刷新一个”：
     ```bash
     python "D:\Project\Github\AiMindMap\mm.py" result <id> --headline "简短结论" --label 接近 --detail-file "<detail_file>" --note-file "<note_file>" --sources "来源1;来源2"
     ```

4. **异常处理**
   若缺少必要环境变量、接口报错或数据缺失，标记节点失败后继续处理下一个：
   ```bash
   python "D:\Project\Github\AiMindMap\mm.py" fail <id> --msg "简明错误原因"
   ```

5. **严格约束**
   - **禁止直接手改 `.mindmap.json` 文件**，所有状态与结论写入必须通过插件 `mm.py` 完成。
   - **禁止改动**节点的 `text`、树结构或 `instruction`（`note` 仅在写入 AI 结论时同步更新精要提炼）。

6. **完成汇总与对话详答**
   - 在对话窗口中对所有本次处理的 AI 排队提问节点逐一予以完整回复，实现“导图留精要、对话给详答”。
