# The Feed 本地服务

在仓库根目录用 Python 3.11+ 运行。采集、SQLite 和 HTTP 服务均使用标准库。

```sh
python -B local-feed/feed.py serve --interval 1800
```

打开 [本机阅读台](http://127.0.0.1:8765/)。这个命令启动后立即在后台采集，以后每 30 分钟同步。默认打开「发现」，上滑看下一篇，下滑回上一篇。到「关注」页点「同步」可请求服务器再次采集。页面在同步期间检查进度，也会在切回前台时重新取数。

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

随笔类博客保留每轮收到的全部有效条目。Conviction 每轮最多入库 50 条，其他来源每轮最多入库 12 条。SQLite 按规范化链接去重，文章摘编最多 900 字符。采集失败保留旧内容，错误可在「管理关注」展开查看。`GET /api/feed` 在启用的来源间均衡选取最多 500 篇，同时返回计划、订阅、PR 和同步状态。页面修改通过 `POST /api/action` 提交 JSON，须带 `X-Feed: 1`。`GET /healthz` 仅检查进程响应。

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

## 博客归档

从「关注」进入「博客归档」，也可以在「管理关注」里点博客名称。自托管版从首次同步开始累积随笔栏目的文章，能回溯到多早取决于来源提供的目录和订阅内容。停用后隐藏归档，重新启用即可恢复。

近期列表中每个博客最多显示 24 条。归档使用登录保护下的 `GET /api/archive?id=来源ID` 分页读取，每页 30 条。可选参数有标题关键词 `q`、年份 `year`、页码 `page` 和顺序 `order`（`old` 或 `new`）。条目总数按来源去重，未标注年份的条目可用 `year=none` 查询。

## 测试

```sh
python -B -m unittest discover -s local-feed -v
node --test prototype/feed-core.test.mjs
node prototype/build.mjs --check
node local-feed/smoke-browser.mjs
```

最后一项需要 Node.js 22.4+、Chrome 和已入库的文章。在未设置 `FEED_PASSWORD` 的环境运行，默认临时启动回环端口 18865 的服务，验证「发现」翻页、详情返回、收藏、页面切换和离线重载。也可在脚本名后依次传入运行中的免登录本机服务地址及 Chrome 程序路径。共享阅读器和历史快照的维护见[原型说明](../prototype/README.md)。

## X 账号名单

在「管理关注」中选择 X，填写账号、显示名与关注原因。默认仅保存名单和个人主页，随时可以移除。手机预览站使用此模式，不会产生取帖费用。

自托管时，如果已拥有 [X API](https://docs.x.com/x-api/users/get-posts) 访问权限并接受按量计费，可在服务进程中同时设置 `FEED_X_ENABLED=1` 和 `FEED_X_BEARER_TOKEN`。启用后将读取已开启的 X 账号，先检查名单和费用上限。每个账号两次请求批次至少相隔 30 分钟，取最近一页最多 12 条公开原创，密集发布时可能遗漏。令牌只保存在服务器环境中。
