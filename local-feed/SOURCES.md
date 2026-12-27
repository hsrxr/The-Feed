# 公开信源

原有 OpenAI、Claude、vLLM-Omni Issues 和 Releases 保留。另有 76 项预设，其中 32 项默认启用。预设是订阅入口，能否获得内容取决于上游网站、访问地区和限流情况。所有项目都保留原链接。

| 想看什么 | 来源及筛选方式 |
| --- | --- |
| 跟踪作者 | 高策博客优先用 RSS，失败后读取作者归档。MLOops 取小宇宙公开单集。No Priors 取节目说明和音频地址。另有鸭哥、立正、Simon Willison、Felix Rieseberg、Sam Altman、孙俊涵和何泰然 |
| 发现新项目 | GitHub 新项目每次检索近 14 天创建、至少 20 星的公开仓库，按星数取 12 项，排除归档和派生仓库。适合找没关注过的项目，结果与 GitHub Trending 有差别 |
| 参与开发 | 另加 14 个仓库的 Issues，包括 vLLM、SGLang、Dynamo、FlashInfer、LeRobot、openpi、3FS 和 Organic Maps。另有 GPU MODE 和 modded-nanogpt 的提交记录。Linux 订阅内存管理邮件列表，讨论密集，默认关闭 |
| 研究 | Hugging Face 每日论文、RoboColosseum 数据集、METR、Terminal-Bench、MATS 和 Anthropic Institute。arXiv 的 cs.RO、CV、LG、DC、AI 分区优先取机器人、推理、智能体、世界模型等标题，再按原顺序填满 12 项 |
| 工程 | Anthropic 工程、Claude 开发者、Cloudflare 事故复盘、vLLM、Baseten、FlashInfer、Sunday、Physical Intelligence 和 RoboParty Lab |
| 技术博客 | 可单独关注 OpenAI Engineering、Anthropic Research、Google DeepMind、Google Research、NVIDIA、Hugging Face、Modal 和 Together AI。同一篇文章被多个订阅收录时，在发现中只出现一次，按来源浏览时仍可在各自的列表中找到 |
| 找机会 | Conviction 取公开发布和投资组合中的公司官网，保留整个组合。目录次序不代表投资日期。另有 Show HN、V2EX 分享创造、超线性学院成员项目、Manifund 和 RoboParty 招募 |
| 实习 | YC 实习目录展示公司、岗位、地点、工作许可要求和薪资。按标题过滤明确过季的岗位。过季但同时注明 now 的岗位加上「未核实」标记。无日期的岗位可能已经关闭，截止时间和当前开放状态以原站为准 |
| 校园 | 华科机械学院科研动态过滤签约、颁奖等报道。另有光电信息大讲堂、软件学院、人工智能与自动化学院和哲学讲座。页面日期是通知发布日期，过往讲座仅供回看 |
| 社区与生活 | 一亩三分地 28 版公开标题，优先经验、实习等主题。Ask HN 用 Algolia 按日期取至少 5 分的发帖。另有超线性学院公开文章、AI Music Events 创作者社区、V2EX 问与答、OpenBCI、Our World in Data 和 AQR 因子数据 |

## 阅读边界

- 目录类来源只展示公开标题和页面已提供的说明。没有可信发布日期时保留空值。论坛正文、回复和受限内容不会被抓取。
- 新增的专用解析器每次按原链接去重，随笔类博客保留该次返回的所有有效文章，Conviction 最多 50 条，其余来源最多 12 条。高频站点可能遗漏两轮刷新之间的项目。发现新仓库和订阅 Issues 都不需要读取个人 GitHub 收件箱。
- 实测中，一亩三分地曾返回 403，Physical Intelligence 曾返回 429，OpenBCI 曾超时。此时对应源可能没有新卡片。可稍后重试或先关闭，系统不尝试绕过登录、付费或访问限制。
- X 的私人关注列表、微信群和非公开页面需要另外的授权或可用接口。这里没有用搜索结果冒充关注动态。

## 维护

目录及默认集合在同目录 catalog.py 的 CATALOG 和 DEFAULTS。已有键用于标识订阅，改显示名时应保留键。优先选稳定 RSS 或 Atom。新增目录站点时，限定域名和路径，补充最小页面样本，再在本目录运行 python -B -m unittest test_catalog。此测试不联网。
- 可以手动维护 X 账号名单。自托管服务可另行[开启按账号读取公开原创](README.md#x-账号名单)，默认关闭。
