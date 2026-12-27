# AGENTS.md · deskmark 工程入口

> 机器可读入口。人话概览见 README.md。工程事实以现扫与闸门读数为准；检查通过不代替团长授权。

## 0. 这个项目是什么（一句话）

Windows 桌面上**圈选任意应用的任意元素 → 写批注 → 收进匣子 → 投给任意 Agent**，
让接手的 Agent 不用搜索、不用猜，**当场定位到那个东西**。

产品名：**DeskMark**（圈选匣子；团长口径「匣子」）。目录名 `deskmark` = desktop + mark，刻意不含 "box"，
避免与现役产品 Box 混淆。改目录名只需重命名＋改本文件一行，无代码耦合。

**生死线（团长 2026-12-27 拍板，压过一切功能）**：批注一旦进了匣子就与桌面无关——
**关掉原窗口、甚至换一台机器，把它拖进任何 Agent 窗口照样能用**。做不到这点，这个项目不用做。
所以：发送链路禁止扫桌面（DM-007），界面变了也只写 `livecheck`，绝不把批注判死。

## 1. 灵魂（8 条，不可协商）

1. **生产优先**：不碰运行中的生产进程（1042 的 8737）、不读写真实密钥库与 `vault/`/`KeyVaultData/`/`AppData` 运行数据。
2. **一次一条链、一次一件事**：一个提交只做一件事；重构与行为变更不混笔。
3. **绿了就提交**：`node tools/gate/check.cjs` 全绿立刻提交，不留脏树过夜。提交≠推送——**推送只认团长点头**。
4. **契约先行**：任何对外形状（`annotation.json` / 探针输出 / MCP 返回）先写进 `schema/` 与 `docs/contract/`，再写实现。契约变了同笔改测试。
5. **不叠补丁、不留死代码**：改到位；注释掉的旧代码不许入库；不允许新旧两套并存。
6. **依赖单向**：`plugins → core`、`picker → core`；`core` 不反向依赖任何适配层；跨链 import 禁止。
7. **文档要么自动生成、要么自动检查，否则不写**。需要人天天惦记的机制一律不做（凡是要谁"记得做一下"的，都该做成机器顺手做掉）。
8. **不造假**：没测过不写"已验证"，没推送不写"已上线"，没实证不写"已闭环"。每份交付自带可复算命令。

## 2. 会话纪律（每次会话）

1. 动手前跑基线：`node tools/gate/check.cjs --fast`，不绿先修基线。
2. 改代码前看影响面：`node tools/gate/impact.cjs <文件>`。
3. 认领文件：`node tools/gate/claim.cjs --claim=<文件>`——认领号＝`分支名#文件路径`，
   整行自动落进 `docs/claims/<分支名>.md`。**不排全局号**（1042 的 `C-xxxx` 号段会撞，已封存，别再造）。
4. 提交前闸门自动跑（pre-commit / commit-msg）；不许 `--no-verify`。绕闸门＝逐笔讨团长口令＋三处留字，且不动共享 `.git/hooks`。
5. 新克隆/新环境第一件事：`node tools/gate/install-hooks.cjs`（钩子不随 `.git/hooks` 入库）。
6. 约 20 次工具调用或切换任务域后重读本文件第 1、2 节——规则会随上下文变长被忘掉，重读是制度不是提醒。

## 3. 硬约束（违反 = 提交被拒）

| 编号 | 约束 | 谁在拦 |
|---|---|---|
| DM-001 | 不读写真实密钥值；密钥扫描零容忍 | `secret-scan` |
| DM-002 | 新文件 ≤400 行（理想），硬红线 800 行；有一丝拆分可能就必须拆 | `size-caps` |
| DM-003 | 顶层目录必须在 `docs/ownership.json` 登记职责，未登记即红 | `ownership` |
| DM-004 | 契约：`schema/*.schema.json` 必须被 `core/` 校验器实际消费，孤儿 schema 判红 | `schema-live` |
| DM-005 | 每条对外链有契约测试且登记进 `tools/gate/test-manifest.json`；空清单不得 PASS | `tests` |
| DM-006 | 运行数据落 `var/`，**永不**写进 `core/`/`picker/`/`plugins/`；源码与数据分离 | `paths` |
| DM-007 | **卷宗自包含**（见 ADR-0004）：发送链路禁碰探针/子进程；回执三态与现场五态分家；无通道回执不得宣称已送达 | `relocate` |
| DM-008 | 例外必须在 `docs/adr/` 留 ADR：背景/选项/结论/代价/复查日期 | `adr` |
| DM-009 | 提交信息格式固定：`<域>: 做了什么（影响范围）` + 尾部 `claim:`/`tests:`/`rollback:` | `commit-msg` |
| DM-010 | 已付代价的坑必须写进 `docs/lessons/`，新会话先扫一遍 | `ai-review` |

> 本表只列前 10 条人最常撞的；**全量真源＝`tools/gate/rules.json`（现 18 条，DM-011 起为 PS 编码、规则账本作假、
> 依赖方向、闸门反演、目录名 ASCII 等）**。闸门每次跑会印「判据 N 条登记」，那个数字才是权威读数。

## 4. 目录归属速查（真源＝`docs/ownership.json`，本表是人读镜像）

| 要放什么 | 放哪里 |
|---|---|
| 契约真源（JSON Schema） | `schema/` |
| 匣子内核：标注对象/卷宗归一/存储/迁移/渲染/现场核对 | `core/`（`args.cjs` 是唯一共用的命令行解析，入口层之间不许互相 import） |
| 桌面取元素（UIA 探针、圈选） | `picker/` |
| 把「取元素 → 存 → 发 → 回执」串成一条动作的入口 | `cli/`（`send.cjs` 出卷宗，**永不**扫桌面；`locate.cjs` 是显式核对的唯一入口） |
| 各 Agent 适配（MCP / harness 插件 / 剪贴板） | `plugins/<适配器>/` |
| 闸门与工程脚本 | `tools/gate/` |
| 契约测试 | 与被测代码同目录（`core/*.contract.test.cjs`）+ 跨链进 `tests/` |
| 运行数据（匣子落盘、日志、构建产物） | `var/`（**不入 git**） |
| 决策记录 / 契约说明 / 翻车记录 | `docs/` |

## 5. 命令速查

```bash
node tools/gate/check.cjs --fast   # 快检（开发期，跳过全量测试）
node tools/gate/check.cjs          # 全检（含契约测试）
node tools/gate/size-audit.cjs     # 规模体检（谁超线/谁黄灯）
node tools/gate/impact.cjs <文件>  # 查影响面
node tools/gate/claim.cjs --claim=<文件>   # 认领一行自动落账
node picker/pick.cjs --point=1200,600      # 现取鼠标点元素的 UIA 指纹
node picker/pick.cjs --note=... --save     # 取点并落一条卷宗进 var/box
node cli/send.cjs                          # 列匣子里的批注
node cli/send.cjs --id=dm-xxx --channel=file   # 读卷宗→出正文→落包→记回执（不扫桌面、不碰外设）
node cli/locate.cjs --id=dm-xxx            # 显式现场核对（唯一会扫桌面的一条腿，结论写 livecheck）
node tools/gate/install-hooks.cjs  # 装钩子
```

拿不准放哪、该不该改时：停下来问团长，不猜。

## 6. 与 1042 仓库的关系

- 本仓库**独立**，不 import 1042 代码，1042 也不 import 本仓库代码。
- 词汇对齐 1042 现役标注箱（`console/src/routes/nativeai/annotation-store.cjs`）：
  `route` / `region{label,selector,tag,text}` / `note` / `source` / `status` 保留同名同义，
  本仓库在其上加桌面侧字段（`target`/`anchors`）。映射表见 `docs/contract/标注数据格式-v2.md`（v1 留档）。
- 1042 的规范是地板不是天花板：本仓库把它做得更严的地方——目录职责漂移自动拦、
  契约必须真被消费、钩子安装幂等不留 `.bak` 垃圾、认领不排号。
