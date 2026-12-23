# The Feed 本地服务

在仓库根目录用 Python 3.11+ 运行。采集、SQLite 和 HTTP 服务均使用标准库。

```sh
python -B local-feed/feed.py serve --interval 1800
```

打开 [本机阅读台](http://127.0.0.1:8765/)。这个命令启动后立即在后台采集，以后每 30 分钟同步。点「同步」会请求服务器再次采集。页面在同步期间检查进度，也会在切回前台时重新取数。

## 运行与配置

| 目的 | 命令 |
| --- | --- |
| 一次性采集启用的来源和已配置的 PR | `python -B local-feed/feed.py ingest` |
| 只采集指定预设，不同步个人 PR | `python -B local-feed/feed.py ingest --source openai --source claude` |
| 关闭定时采集，仍可手动同步 | `python -B local-feed/feed.py serve --interval 0` |
| 换端口和数据库 | `python -B local-feed/feed.py serve --port 8766 --db local-feed/data/test.sqlite3 --interval 1800` |

`--host`、`--port`、`--db`、`--interval` 分别覆盖 `FEED_HOST`、`FEED_PORT`、`FEED_DB`、`FEED_INTERVAL`。默认值依次为 `127.0.0.1`、`8765`、`local-feed/data/feed.sqlite3`、`0`。开启定时采集至少间隔 300 秒。服务读取进程环境变量，不自动加载仓库里的 `.env`。修改环境变量或界面源码后重启服务。

## 计划、关注与 PR

- 在「今日」添加或编辑计划。日期按北京时间计算，未完成的过期计划继续显示。项目进度按同名项目下的全部计划统计。
- 在「关注 → 管理关注」切换[预设来源](SOURCES.md)，也可添加最多 100 个自定义来源。RSS / Atom 填可经公网 IPv4 访问的 HTTPS 订阅地址，使用 443 端口。GitHub 个人或组织填账号名，仓库版本或议题填 `owner/repo`。
- 在「我的 PR」填写 GitHub 用户名，或用 `FEED_GITHUB_USER` 设置初始值。页面保存的设置优先，清空并保存可停用。查询范围为该账号发起的公开 PR，每轮搜索最多 30 个进行中和 10 个已关闭的 PR，每个详情保留最近 30 条讨论。CI 和评审按当前提交整理。同步按轮次执行，可能受限流影响。
- 按需在服务端设置只读的 `FEED_GITHUB_TOKEN`，用于 GitHub 议题、组织和个人 PR 接口。密钥不要放进订阅地址、仓库或客户端。匿名 PR 同步共用每小时 36 次请求的本地额度，详情可能分多轮补齐。

## 数据与访问

每轮每个来源最多入库 12 条，Conviction 最多 50 条。SQLite 按规范化链接去重，文章摘编最多 900 字符。采集失败保留旧内容，错误可在「管理关注」展开查看。`GET /api/feed` 在启用的来源间均衡选取最多 500 篇，同时返回计划、订阅、PR 和同步状态。页面修改通过 `POST /api/action` 提交 JSON，须带 `X-Feed: 1`。`GET /healthz` 仅检查进程响应。

- **本机使用**　默认免登录，仅监听回环地址。支持 Service Worker 的浏览器可缓存页面和最近获取的数据，不含外部原文。建议只在个人设备上使用。
- **跨设备使用**　任何非回环监听都必须设置至少 18 位的 `FEED_PASSWORD`。即使监听回环地址，只要设置密码，也需通过可信 HTTPS 反向代理登录。代理应保留原始 Host，并覆盖设置 `X-Forwarded-Proto: https`。不要向公网直接开放 Python 端口。会话最长 7 天，服务重启后需重新登录。密码模式下 Service Worker 不缓存个人接口数据。部署和 iPhone 安装见 [AWS 指南](../deploy/README.md)。
- **数据保留**　单个服务共用一份计划和订阅。迁移前用 SQLite 在线备份，或停服后复制数据库。收藏与已读记录留在当前站点的浏览器存储中，需另行保留。

## Docker

从仓库根目录构建，保留 [Dockerfile.dockerignore](Dockerfile.dockerignore)。容器内监听 `0.0.0.0`，即使只把端口映射到宿主机回环地址，也必须提供密码。以下命令假定已通过安全方式将 `FEED_PASSWORD` 导出到当前 shell，并在宿主机上配置前述 HTTPS 代理。

```sh
docker build -f local-feed/Dockerfile -t the-feed-local .
docker run --rm --name the-feed -e FEED_PASSWORD -p 127.0.0.1:8765:8765 \
  -v the-feed-data:/data the-feed-local
```

容器使用非特权用户，每 30 分钟同步。命名卷中的 `/data/feed.sqlite3` 与宿主机开发目录下的数据库相互独立。通过代理的 HTTPS 地址访问登录页。

## 测试

```sh
python -B -m unittest discover -s local-feed -v
node --test prototype/feed-core.test.mjs
node prototype/build.mjs --check
node local-feed/smoke-browser.mjs
```

最后一项需要 Node.js 22.4+、Chrome 和已入库的文章。在未设置 `FEED_PASSWORD` 的环境运行，默认临时启动回环端口 18865 的服务，验证今日、关注、详情和离线重载。也可在脚本名后依次传入运行中的免登录本机服务地址及 Chrome 程序路径。共享阅读器和历史快照的维护见[原型说明](../prototype/README.md)。
