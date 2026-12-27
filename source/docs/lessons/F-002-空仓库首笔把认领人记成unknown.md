# 空仓库首笔之前，我的认领台账把所有人都记成了 `unknown`

日期：2026-12-27　｜　代价：返工 1 轮（5 行台账作废重写）+ 约 6 分钟；若没现跑一次就会一直带病入库
现场：新仓库 `<repo>` 刚 `git init`、**还没有任何提交**，也没有配 `user.name`。起行跑
`node tools/gate/claim.cjs --claim=<文件>`，本意是给首笔提交拿认领号，结果落出来的是
`docs/claims/unknown.md`，里面每行「接手人」也写着 `unknown`。
我错在哪：把「工具在自己开发机上跑通过」当成了「工具在新场景跑通过」。两个函数都是照**有提交的仓库**写的：

1. `lib.cjs:branchName()` 用 `git rev-parse --abbrev-ref HEAD`——在 unborn 分支上 HEAD 是指向不存在对象的引用，
   git 直接 128，函数按设计返回兜底值 `'unknown'`，于是台账**文件名**错了；
2. `claim.cjs:who()` 用 `git config user.name`——本仓库刻意不写 git config（首笔用 `git -c user.name=…` 传身份，
   避免动用户全局/仓库配置），读不到又落 `'unknown'`，于是**接手人**这一列也废了。

`--abbrev-ref` 与 `symbolic-ref` 的差别只在「有没有第一个提交」，而这恰好是唯一一定会经过的时刻（每个仓库首笔）。

判据落点：
- `tools/gate/lib.cjs:73` `branchName()` 加了 `symbolic-ref --short HEAD` 兜底（unborn 分支照样给得出名字）；
- `tools/gate/claim.cjs:15` `who()` 的兜底链改成 `DESKMARK_WHO` → `git config user.name` → `OS 用户名@主机名` → `unknown`；
- **没有自动判据**，人工腿一条：任何新仓库首笔之前跑 `claim.cjs`，台账必须落在 `docs/claims/<分支名>.md`
  且「接手人」不是 `unknown`；若出现 `unknown.md` 即回归。

未覆盖：
- 游离 HEAD（detached）时 `symbolic-ref` 也会失败 → 仍会落 `unknown`。这一条没测，M1 内要么补判据要么在
  `AGENTS.md` 会话纪律里写死「禁游离 HEAD」（已写，但那是话不是机器）；
- 「同一台机器开 6 扇窗」时 `OS 用户名@主机名` 仍然分不出是哪扇窗——真要分辨得靠 `DESKMARK_WHO` 人工传，
  这正是 1042 台账「git 作者全是同一个号」的老问题换了个位置复发，**别指望这列自动变准**。
