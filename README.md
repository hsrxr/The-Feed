# The Feed · 私人阅读台

用一个本地服务定时收集文章和开源项目动态。可以按时间查看最新内容，也可以每次读一组最多 8 篇的未读文章，收藏感兴趣的内容，或通过原始链接继续阅读。

## 开始阅读

日常使用只需要 **Python 3.11+**。在仓库根目录启动服务，无需安装第三方 Python 包、Node.js 或配置模型密钥。

```sh
python -B local-feed/feed.py serve --interval 1800
```

打开 [http://127.0.0.1:8765/](http://127.0.0.1:8765/)。首次启动会抓取内容，此后每 30 分钟同步一次。如果列表暂时为空，等终端显示同步结果后点「检查更新」。保持进程运行才能继续同步。

只想看阅读界面时，下载仓库后双击 [prototype/The-Feed.html](prototype/The-Feed.html)。单文件演示内置历史摘编和模拟更新，可离线打开。

## 数据如何流动

```text
OpenAI News · Claude Blog · vLLM-Omni Issues / Releases
    ↓
local-feed/ingest.py    解析、链接去重、记录每个来源的同步结果
    ↓
SQLite                  local-feed/data/feed.sqlite3
    ↓
local-feed/webapp.py    GET /api/feed 及页面资源
    ↓
prototype/              最新、随便刷、详情、收藏
```

[本地服务](local-feed/README.md) 和 [单文件演示](prototype/README.md) 共用一套阅读器源码。服务启动时读取模板、样式与脚本，浏览器再从接口获取数据。单文件构建使用 [历史 JSON](client/public/data/feed_items.json)，与本地数据库彼此独立。

- **内容范围**　接口返回最新 500 篇以内的文章，保存源站提供的摘编及原始链接。部分来源只提供标题。工程和开源以外的栏目还需要接入对应的来源。
- **个人记录**　收藏和已读状态归当前浏览器及站点所有。文章离开接口返回范围后，收藏列表可能不再显示它。浏览器可缓存最近读到的信息流，外部原文仍需联网访问。
- **数据保留**　Git 保存代码和历史演示快照。运行中的 SQLite、密钥和日志单独保留在本机。迁移前请备份数据库，克隆仓库不会带回个人数据。

## 常用命令

| 操作 | 在仓库根目录执行 |
| --- | --- |
| 单次抓取 | `python -B local-feed/feed.py ingest` |
| 只读已有内容，停用定时抓取 | `python -B local-feed/feed.py serve --interval 0` |
| 测试采集、存储和 HTTP 服务 | `python -B -m unittest discover -s local-feed -v` |
| 测试阅读逻辑 | `node --test prototype/feed-core.test.mjs` |
| 核对单文件演示与源码 | `node prototype/build.mjs --check` |
| 重建单文件演示 | `node prototype/build.mjs` |

使用 pnpm 时，`pnpm feed` 启动本地服务，`pnpm feed:test` 运行上表中的两组测试和快照核对。浏览器测试需要 Chrome 和 Node.js 22.4+，运行方式见各模块说明。

## 开发入口

- [本地服务、离线验证和 Docker](local-feed/README.md) 包含端口、定时抓取、数据目录和访问范围的配置。服务默认只监听本机，没有内置账号系统。
- [共享阅读器](prototype/README.md) 说明如何修改界面和维护单文件演示。
- [旧版 React 阅读器与 LLM 管道](pipeline/README.md) 保留了原有的 `pnpm dev`、权重推荐和中文卡片生成流程。两套数据尚未打通。目前仓库没有定时执行旧管道的 GitHub Actions 工作流。
- [后续计划](WHATSNEXT.md) 区分当前能力、待接入功能和远期想法。

## License

MIT
