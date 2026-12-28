# 开放问题台账（缺口的唯一出口）

目的：把"还没搞清 / 还没做"的东西登记成可执行条目，让实验不被材料拖住。
范围：背景文档缺口、判据缺口、未覆盖环境、需要团长拍板的事。
状态：生效。规则见 `docs/research/README.md` §5——发现缺口先加一行，然后把手上那轮跑完。
待补：本台账自己应该由脚本对齐 `rules.json` 的 status（现在还是手写，见 OQ-06）。

编号规则：`OQ-<两位>`，跨分支不复用；状态只有三档 **开着 / 已定待做 / 关掉**。

| 编号 | 缺口 | 影响哪条链 | 拟处理人 | 怎么补（可复算） | 状态 |
|---|---|---|---|---|---|
| OQ-01 | 橡皮筋框仍画在 32% 不透明层上，框线本身被压暗——提示条已换独立窗修好，框线没修 | 链 2 圈选可视反馈 | 方向单元给机制，执行单元本机验 | 候选三条：`UpdateLayeredWindow` 逐像素 alpha／四块压暗板中间挖洞／把压暗降到 20% 以下再靠框线对比。判据照 `tests/live-overlay.cjs` 的 `inkChip` 形状换成框线取样 | 开着 |
| OQ-02 | 多屏、负坐标、DPI 混排（主屏 125% + 副屏 100%）本机没实测 | 链 1/2/3 的坐标口径 | 执行单元（需第二块屏） | 现有腿只在单屏 2560x1440@125% 跑过：`node tests/live-overlay.cjs` 的 `screen` 断言。副屏要人接线，属环境缺口不是代码缺口 | 开着 |
| OQ-03 | 真人真拖拽只在一轮里偶然收到过（那次层当场收下并退出），没做过系统化验证 | 生死线（关窗后照样能用）的第一半 | 团长 | 他在桌面真圈一次 → `node -e "console.log(require('./core/store.cjs').createStore({}).listIds().join('\\n'))"` 看条目（**没有 `cli/list.cjs`，那条命令不存在**，列表窗落地后才有）→ 新窗口把卷宗拖给别的 Agent。缺这一步就只能说"机制已建"，不能说"验收过" | 开着 |
| OQ-04 | 靶子会话 `e65555dc5…` 还没到"用时"，不能拿它跑端到端 | 外部会诊件的取证链 | 团长 | 等会话结束；期间一律用 `tests/fixtures/sandbox-form.ps1` 自己起的窗口当靶子 | 开着 |
| OQ-05 | `implementation-status.md` 里行业对标带 ⚠️ 的条目（FlaUI 树遍历深度、PowerToys 快捷键边界）本轮没现查 | 外发给方向单元的可信度 | 执行单元 | 需要联网现查后把 ⚠️ 去掉或改写成"官方口径／我现查复核过"标注；引用前先跑 `grep -n "⚠️" docs/research/implementation-status.md` | 已定待做 |
| OQ-06 | front-matter 与模块成熟度仍是手填/手标 | 违反"机制成本近零"，早晚漂移 | 执行单元 | 建 `tools/gate/packet.cjs`：生成骨架 + 估 token + 跑 §7 清单；成熟度取 `tools/gate/size-audit.cjs` 输出，不手标 | 已定待做 |
| OQ-07 | 术语表没建，判定阈值类词（`enclosed`、`strength` 四档、五态）散在 contract 与代码注释里 | 对方读包的准确率 | 执行单元 | 只收阈值类词，其余指向 `docs/contract/`；别建第二份词表 | 已定待做 |
| OQ-08 | 分支未切：`deskmark-experimental-dev` 等当前链合进 master 再开 | 研发循环的隔离性 | 团长拍板合流，执行单元切 | `git rev-list --count master..feat/selfcontained-packet` 现查领先笔数；现在切会把在飞文件一起带走，违反"一次一条链" | 开着 |
| OQ-09 | F-009（探针撞名）产出的假读数是否还有文档没更正到 | 任何引用旧像素读数的结论 | 执行单元 | 复算：`grep -rn "153\|dark 0\|bright 0" docs README.md`——2026-12-27 现跑只剩三处命中，全在「更正记录」本身（`docs/handoff/10-current-state.md:58`、`20-hypotheses.md:27`、`docs/lessons/F-009-*.md:4`） | 关掉 |
