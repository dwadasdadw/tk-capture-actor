# TikTok 公开作品与视频详情

每次输入一个公开账号或一条视频链接。每条已核验的视频写成一行，按发布时间从新到旧排列。无需 TikHub、AdsPower、浏览器登录信息或第三方 Actor。Apify 云端运行会使用平台资源，代理默认关闭。

## 在 Apify 构建

将本目录的内容放入独立 GitHub 仓库根目录，保留隐藏目录 `.actor/`。在 Apify 的 Source → Git repository 填写仓库地址，选择实际分支，Folder 留空，点击 Save & Build。如果从包含本目录的看板仓库构建，则 Folder 填 `actors/tiktok-profile`。建议首次运行分配 2048 MB 内存和 150 秒超时。

## 三种输入

先验证少量公开视频。这个模式只读创作者嵌入页和视频详情，不启动浏览器。最多核验 10 条样本，即使达到请求数也标记为 `partial`。

```json
{ "profile": "@tiktok", "sampleOnly": true, "limit": 5 }
```

测试较长列表时关闭样本模式。浏览器读取公开主页自然加载的作品，按作者和作品 ID 核验、去重。默认 20 条，上限 40 条。若只有链接或列表响应为空，尝试核验可用的公开详情。收到列表 HTTP 错误时停止补查。

```json
{ "profile": "https://www.tiktok.com/@tiktok", "limit": 20 }
```

单条视频模式只读取对应视频详情页，核对视频 ID、作者用户名和公开状态。请使用完整视频地址，短链接不受支持。此时忽略 `limit` 和 `sampleOnly`。

```json
{ "profile": "https://www.tiktok.com/@ford/video/7718664350348709133" }
```

云端可选 `"useApifyProxy": true`。启用前请确认账号的代理权限和费用。无需把代理密码或 Apify Token 放入输入或源码。

## 读取结果

- 默认 Dataset 每行包含视频 ID、作者 ID、账号、视频链接、文案、UTC 发布时间、置顶状态、播放、点赞、评论、分享、收藏、时长和封面地址。视频与作者 ID 为字符串，未知数值为 `null`，实际 0 保留。封面地址可能过期。跳过图集、私密作品及归属不符的作品。
- 默认 Key-value store 的 `SUMMARY` 记录模式、请求数、返回数、状态、原因、是否使用嵌入样本和列表异常。没有可核验的视频时会写入摘要并将运行标记为失败。不要将抓取失败解读为账号没有作品。
- `limit_reached` 表示达到本次请求数。`partial` 表示数量不足、使用了样本或列表异常。`unavailable` 表示没有可交付的作品。检查 `listIssue` 可区分 `list_http_403`、`empty_list_response` 和 `unreadable_list`。将数据用于筛选时，应保留原有证据不足的兜底。
- 公开页面可能因地区、网络或内容可见性返回不同结果。此 Actor 不下载视频文件，不提供签名播放链接，不调用其他付费采集服务。

## 本地验证

使用 Node.js 24，在本目录执行 `npm ci` 和 `npm test`。将一份示例 JSON 保存为 `storage/key_value_stores/default/INPUT.json`，运行 `npm start`。浏览器模式先运行 `npx playwright install chromium`，也可以用 `LOCAL_BROWSER_PATH` 指定已安装的 Chromium 或 Edge。可选 `LOCAL_PROXY_URL` 仅供本地测试。请勿提交本地 storage、凭据或 .env 文件。
