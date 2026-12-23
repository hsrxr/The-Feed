# iPhone 开发版 · AWS 单机部署

[CloudFormation 模板](aws-feed.yaml) 在一个 AWS 商业区域里建一台 Amazon Linux 2023 主机。公网入口是固定 IPv4 的 HTTPS 地址，不需要另购域名。仅用于个人开发阶段，单机没有高可用或自动备份。

## 创建与登录

1. 在 AWS Billing 的 Credits 页面核对余额、有效期与适用产品。按下方费用项估算预算。选定一个支持 t3.micro 的区域。
2. 在 CloudFormation 选择创建标准堆栈，上传本目录的 aws-feed.yaml。CodeRef 填写已经推到公开仓库 hsrxr/The-Feed 的完整 40 位小写提交 SHA。开发期也可填自己的可信分支名，此后分支的新提交会自动上线。GitHubUser 填公开 GitHub 登录名，留空就停用个人 PR 同步。Image 保留默认值。
3. 检查变更集。模板需要创建一个 IAM 角色，只能读取本栈的密码和发布参数。等待 CREATE_COMPLETE，启动最长等待 25 分钟。创建失败时查看堆栈事件中的 Ready 报错与 EC2 系统日志，检查协作账户的 IAM 权限、IPv4 配额、出站网络和证书服务。
4. 从 Outputs 复制 ReaderURL。另在 Secrets Manager 使用 LoginSecret 指定的 ARN 查找登录密码，在自己的设备上查看并保存到密码管理器。不要把密码发到聊天、Git、终端历史或 URL 中。
5. iPhone Safari 打开 ReaderURL，确认浏览器信任证书，登录后打开分享菜单，选择“添加到主屏幕”。从主屏幕图标再启动一次，必要时重新登录。分别在 Wi-Fi 与蜂窝网络下检查同步状态和每个源的最近成功时间。页面入口可用不代表所有外部源都能在服务器上抓取成功。

也可用配置过 AWS 账号的终端创建。下例假定当前目录为仓库根目录，远端已存在该提交。

```sh
aws cloudformation deploy --region ap-northeast-1 \
  --stack-name the-feed --template-file deploy/aws-feed.yaml \
  --capabilities CAPABILITY_IAM \
  --parameter-overrides CodeRef="$(git rev-parse HEAD)" GitHubUser=YOUR_LOGIN
aws cloudformation describe-stacks --stack-name the-feed --region ap-northeast-1 \
  --query 'Stacks[0].Outputs' --output table
```

## 更新、验证与恢复

- SSM Parameter Store 的 ReleaseSetting 保存 `Git提交或分支:GitHub用户名`。服务每五分钟检查一次这个值与登录密码。可直接在 Parameter Store 改成新的已审核提交或先前的 SHA，避免重建机器。手动编辑会造成栈配置偏差，下次更新堆栈时同步填写新参数。只跟踪自己控制的分支。任何可以改动该参数或目标分支的人都可以让服务器运行代码。
- 每次切换版本，首先关闭外部代理，重启服务后检查本机 /healthz 和未授权的 /api/feed。只有前者正常且后者拒绝访问才恢复外部代理。若出现持续 503，可先在 Parameter Store 恢复上一个已验证的 SHA。代码回退不会回滚数据库迁移。
- Secrets Manager 自动生成 32 位随机密码。要更换时以 18 至 128 位随机英数字符串覆盖同一个 Secret 的纯文本值。运行时环境文件在 /run，只有 root 可读取。GitHub 默认匿名访问，遇到频率限制会保留已同步内容。不要在发布参数里填写任何密钥。
- HTTPS 由 nginx 终止，用 Certbot 5.12.1 与 Let’s Encrypt 短期 IP 证书。80 仅处理 ACME 校验或跳转 HTTPS，应用只监听本机 8765，无公开 SSH。每 12 小时检查一次续期。证书寿命约六天，主机长期停机、ACME 校验失败或系统时间偏差都可能导致证书过期。若出现证书警告，请停止登录，先修复续期。
- 不要把这台机器当成长期生产环境。代码版本会保留在 /opt/the-feed，SQLite 在加密系统盘 /var/lib/the-feed/feed.sqlite3。没有自动清理旧版本或系统升级任务。更新 AMI、替换实例、删除堆栈之前先做 EBS 快照，必要时停机后再拍。更新栈时务必查看 Host 是否会被替换，尤其是 Image 所指的最新 AMI 发生变化时。

## 成本和清理

按所在区域计算每月约 730 小时 Linux 按需 t3.micro（standard CPU 积分）、10 GiB gp3、一个公网 IPv4、一份 Secrets Manager 密钥及约 9,000 次月读取。另计互联网出站、额外快照或其他产生的用量。标准 SSM 参数采用标准吞吐。公网 IPv4 按每小时 0.005 美元计算，730 小时约 3.65 美元。赠送金不保证一定覆盖，预算通知也不会自动关闭资源。

停机后保留的磁盘、IPv4 与密钥仍可能收费。停止使用时先备份，再在创建区域删除整个 CloudFormation 栈。删除会释放固定 IP、移除密钥和发布参数，并删除这台主机和本地数据库。查看 DELETE_COMPLETE 后核对 Elastic IP、EBS 和单独保留的快照，移除手机上的旧入口。

## 相关资料

[Amazon Linux Python 版本](https://docs.aws.amazon.com/linux/al2023/ug/python.html) · [Certbot 版本](https://pypi.org/project/certbot/5.12.1/) · [IP 证书与续期](https://letsencrypt.org/2026/03/11/shorter-certs-certbot) · [Secrets Manager](https://aws.amazon.com/secrets-manager/pricing/) · [IPv4 价格](https://aws.amazon.com/vpc/pricing/) · [AWS 价格计算器](https://calculator.aws/)
