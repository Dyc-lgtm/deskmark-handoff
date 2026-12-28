# 研发层目录规范（外部 v1.0 的本机裁决版）

目的：把外部送来的《实验性研发项目：目录架构与背景文档规范 v1.0》落到本仓库，同时**不制造第二个真源**。
范围：目录映射、编号优先级、哪些照做、哪些改写、哪些不进。
状态：映射与核心文档已建立；`04-data` 与 `06-state` 明确**不建**（数据只落 `var/`，状态只现扫），不新建顶层目录。
待补：统一登记在 `docs/research/open-questions.md`（含影响面与拟处理人）。

## 1. 一句话裁决

规范里**"背景先行 + 链路六问 + 传阅封顶 + 中性角色"这四件事照做**；
**"十个顶层编号目录 + 五份 YAML 配置 + 状态快照文件 + 只准发 MD"这四件事不改写就不能进**，理由是它们分别撞
DM-003（顶层目录须登记）、DM-006（运行数据只能落 `var/`）、ADR-0003（不做保鲜）、以及生死线验收口径。

## 2. 编号 → 本机真源映射（00 最高优先级，弱执行单元按此顺序读）

「新增文件」列写**不建**的，是明确裁决不做，不是漏写。维护人只指角色，不指人名。

| 编号 | 职责 | 现有真源路径 | 新增文件 | 维护人 |
|---|---|---|---|---|
| 00-background | 项目是什么、给谁用、架构分层、术语 | `README.md`、`AGENTS.md`、`docs/adr/`、`docs/contract/`、`docs/research/implementation-status.md` | 无（已建） | 执行单元 |
| 01-governance | 硬约束、提交/合流/推送门、翻车账 | `AGENTS.md` §1–§4、`docs/ownership.json`、`tools/gate/rules.json`、`docs/lessons/`、`docs/research/packet-protocol.md` | 无 | 团长定规矩，执行单元维护镜像 |
| 02-direction | 假设、实验设计、判定标准、已排除清单 | `docs/handoff/20-hypotheses.md` | `docs/research/hypotheses/H-*.md`（收到对方假设才建，不预先占空目录） | 方向单元提出，执行单元归档 |
| 03-execution | 怎么跑、怎么复算 | `tests/live-*.cjs`、`tests/*.contract.test.cjs`、`tools/gate/check.cjs`、`package.json` | 无 | 执行单元 |
| 04-data | 运行数据与样本落点 | **`var/`**（DM-006 定死，不入库） | **不建 `04-data/`**——再开一个就是两个数据家 | 各链自己写，机器管 |
| 05-reports | 每轮读数、台账、验收记录 | `docs/claims/`、`docs/lessons/` | `docs/research/rounds/NN-round.md`（首轮实际外发时建） | 执行单元 |
| 06-state | 「项目现在到哪一步」 | 现扫：`node tools/gate/check.cjs`、`node tools/gate/size-audit.cjs`、`git log --oneline`（入口也见 `docs/handoff/10-current-state.md` §5） | **不建状态快照文件**——手维护的 `current-state.yaml` 一定过期（ADR-0003 已否过"保鲜"） | 机器现算，无人维护 |
| 07-archive | 历史与废弃方案 | git 历史、`docs/adr/` | **不建** | 机器 |
| config/*.yaml | 模型、预算、角色映射 | `tools/gate/rules.json`（本仓库唯一配置真源） | **本轮不建**——只有一个执行单元 + 一个外部模型，属于"要人记得改"的机制 | — |

## 3. 传阅协议（改写点，全文见 packet-protocol.md）

1. **允许带源码**：外部要能给可证伪的假设，看不到代码就只能写通用方案。团长口径也是"源码最好能放"。
2. **删除顺序倒过来**：原规范"超限时从 05 往 02 删，01 永不删"会把证据（02）先删掉——那是这个循环唯一喂得动的东西。改成：**先砍提案与背景，证据与异常永不砍**。
3. **60 行上限改成档位默认值 + 里程碑例外**：顶层需求与已排除清单压不进 60 行而不失真。
4. **token 预算要给具体数**：没数字的"≤预算"拦不住任何东西。
5. **样本回传加脱敏门**：`var/` 里是团长的屏幕内容与真实批注，默认**不带**；带必须先点名、逐条看过，并按 `packet-protocol.md` §6 的清单过一遍（含绝对路径与账号名）。

## 4. 已照做（本轮落地）

- `docs/research/implementation-status.md`：每条链路按规范 §3.5 的六问结构写全（含"未实现"的诚实标注）。文件名不带编号——规范里的 `04` 是数据层，本机的数据只落 `var/`，用序号命名会读成"建了 04"。
- `docs/research/packet-protocol.md`：档位/角色/8 项清单/front-matter 字段，按 §3 的改写点定稿。
- `docs/research/open-questions.md`：缺口台账（缺什么／挡哪条链／拟处理人／怎么补），待补项的**唯一出口**。
- 本映射文件：把编号优先级变成可读表格，弱执行单元按 §2 顺序读即可上手。

## 5. 背景缺口不许挡住实验（团长 2026-12-27 立的口径）

发现文档或背景缺东西时，正确动作是**当场往 `docs/research/open-questions.md` 加一行**（缺口／影响哪条链／拟处理人／怎么补），然后把手上这一轮实验跑完。

- 禁止「先把背景写全再动手」：这个循环里没有别人兜底，写背景的工时最后一定吃掉跑实验的工时。
- 只有「照现在这样跑下去读数本身就是假的」才允许暂停当轮，且必须在 open-questions 那行写明为什么非停不可（12-27 的探针撞名就是这种：见 `docs/lessons/F-009`）。
- 待补项不再在本文件另立清单——**只有一个出口** `docs/research/open-questions.md`，双份台账一定会漂移。
