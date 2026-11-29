# dshToonflow

把 [Toonflow](https://github.com/HBAI-Ltd/Toonflow-app)（开源 AI 短剧 / 漫剧创作平台）搬进 DSH 的**右侧 Sidebar**，当成一个普通标签页用——不用来回切窗口，画布、剧本、分镜就在聊天旁边。

这也是 Toonflow 官方 fork 的插件目录：插件跟上游源码放在同一个仓库里，但**完全不改上游代码**，只在 `plugins/` 下多一个独立包。上游更新时可以整棵 `git pull`，插件不受影响。

---

## 它到底做了什么

DSH 是个插件化的 Agent Harness，Toonflow 是个完整的独立应用（Bun + Vue3 + Express + 桌面壳）。把 Toonflow 改写成 DSH 插件既没必要也不现实，所以这里用 DSH 的**右侧栏 tab 类型**扩展点，把 Toonflow 作为一页 iframe 嵌进来。

三块：

| 部分 | 作用 |
| --- | --- |
| **tab 类型** | 向 `ctx.sidebarRightTabs` 注册 `kind: toonflow`，并在引导页放一张卡片，点一下就打开 |
| **同源反向代理** | `/dsh-toonflow/upstream/*` → 把 Toonflow 搬到 DSH 同源下，绕过 `X-Frame-Options` / CSP |
| **设置卡片** | 改地址、开关代理、重新探测、恢复默认，写 `$DSH_HOME/dsh-toonflow.json` |

### 为什么需要反向代理

`iframe` 直连 `http://127.0.0.1:3000` 在普通浏览器里通常就能用——Toonflow 的 Express 没装 helmet，不带 `X-Frame-Options` 或 CSP。但桌面壳用自定义协议加载页面，跨源 iframe 有可能被当成不安全来源拦掉。

走同源前缀就没有这个问题。难点在于 Toonflow 前端用的是**绝对路径** `/api/...`：挂在 `/dsh-toonflow/upstream/` 下时，页面自己的请求会打到 DSH 根路径，撞上 DSH 的 API。`<base>` 只影响相对 URL，救不了绝对路径，所以代理会在 HTML 的 `<head>` 最前面注入一段改写器，接管 `fetch` / `XMLHttpRequest` / `EventSource` 的 URL 解析。

> 代理默认**关闭**。DSH 自带的 `browser` 页签会拒绝同源地址（`application-origin`），把代理 URL 交给它就会报 `ok: false`。Toonflow 的 Express 没加 `X-Frame-Options` / CSP，直连 `http://127.0.0.1:3000/` 就能嵌。只有将来遇到不允许被嵌的版本时才需要另想办法。

---

## 安装

先确保 Toonflow 自己在跑（默认 `http://127.0.0.1:3000`）：

```sh
cd Toonflow-app && bun install && bun run dev
# 或者装官方客户端；Docker 也行：docker compose up -d
```

把插件装进 DSH 的 profile：

```sh
# 从本地 checkout（开发时最方便，改完重载即生效）
dsh plugin --profile desktop add /path/to/Toonflow-app/plugins/dshToonflow

# 或者直接从 GitHub
dsh plugin --profile desktop add git+https://github.com/WREQI/Toonflow-app.git#path:plugins/dshToonflow
```

然后重启 DSH。打开右侧栏 → 加号 → **Toonflow**，或者从引导页卡片点进去。

### 装完看不到？

按这个顺序查：

1. `dsh --profile desktop --dump-config | grep toonflow` —— 有没有这一行
2. 页面 console 里 `window.__DSH_TOONFLOW_CLIENT__` —— 应该是 `'v2'`，没有说明客户端 bundle 没加载
3. `window.__DSH_TOONFLOW_APPLY__` —— 应该是 `true`，没有说明 `apply` 没被调用
4. 宿主日志里搜 `[dsh-toonflow]` —— 会打出实际用的 upstream 和配置来源

最常见的原因是 `cordis.patch.yml` 里的 `name` 跟包名对不上。对不上时 loader 只 warn 然后跳过，表现就是「装了但没生效，也不报错」。

---

## 配置

`$DSH_HOME/dsh-toonflow.json`，界面设置卡片会写它。改完刷新页面即生效，不用重启。

```json
{
  "upstream": "http://127.0.0.1:3000",
  "label": "Toonflow",
  "initialPath": "/",
  "proxy": false,
  "proxyTimeoutMs": 900000,
  "probeTimeoutMs": 2500
}
```

| 键 | 说明 |
| --- | --- |
| `upstream` | Toonflow 服务地址。只接受 `http:` / `https:` |
| `label` | 侧栏标签上显示的名字 |
| `initialPath` | 打开时落到哪个路径 |
| `proxy` | 是否走同源反代。侧栏浏览器会拒绝同源地址，**默认关、也请保持关** |
| `proxyTimeoutMs` | 代理超时。生成视频时有长轮询，默认 15 分钟 |
| `probeTimeoutMs` | 探测超时 |

配置优先级：内置默认值 → 包内 `toonflow.config.json`（可选）→ `$DSH_HOME/dsh-toonflow.json`。

---

## 宿主路由

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| `GET` | `/dsh-toonflow/config.json` | 读生效配置 + 来源 + 警告 |
| `POST` | `/dsh-toonflow/config.json` | 写补丁（`upstream` / `label` / `initialPath` / `proxy`） |
| `DELETE` | `/dsh-toonflow/config.json` | 删掉用户配置文件，回到默认 |
| `GET` | `/dsh-toonflow/probe[?url=…]` | 探测上游是否活着 |
| `*` | `/dsh-toonflow/upstream/*` | 反向代理 |

另外注册了一个只读工具 `toonflow_status`，Agent 可以直接问「Toonflow 起了没」，不用它也不影响侧栏。

---

## 兼容性

- DSH `0.2.2-rc.x`（右侧栏 tab 注册、`useTabInfo`、`settings.section` 都按这个版本的契约写的）
- 零运行时依赖：宿主端只用 `node:` 内建，客户端只 `require('react')`
- 没有构建步骤：`client.js` 就是 `__ModuleLoader__` 懒 CJS 产物，跟 DSH 内置客户端插件同格式

如果 DSH 升级后侧栏打不开，先看 `sidebar.right.pane.tab` 这个 slot key 有没有变。

---

## 许可

MIT，跟上游一致。

---

## 接本机已配好的模型

Toonflow 自己不带模型，要单独配。如果本机已经有网关（比如 DSH 用的 Magpie，`127.0.0.1:3425`），
可以直接复用同一套凭据，不用再买一份额度。

**文本模型**（剧本、分镜、提示词都用它）走 Toonflow 的 `customProviders`，写进
`data/settings.json` 的 `settings.customProviders`：

```json
{
  "id": "magpieLocal",
  "label": "本机 Magpie",
  "apiUrl": "http://127.0.0.1:3425/v1",
  "protocol": "openai-completions",
  "apiKey": "<本机网关密钥>",
  "models": [
    { "id": "vst110/deepseek-v4.1-flash", "label": "DeepSeek V4.1 Flash", "contextWindow": 1048576, "maxOutputTokens": 384000 }
  ]
}
```

**供应商定义文件**（在 Toonflow 界面「设置 → 媒体模型」里可见）走 `data/providers/<id>.ts`，
模板见 [`providers/magpieLocal.ts.example`](providers/magpieLocal.ts.example)。文件名必须等于
`id` + `.ts`，`id` 必须小驼峰。

`data/` 整个目录被 `.gitignore` 忽略（里面有密钥），所以这些配置不会被提交。

### 验证

改了配置后，用 Toonflow 自己的接口确认模型已注册：

```sh
curl -s http://127.0.0.1:3000/api/ai/models \
  -H "origin: http://127.0.0.1:3000" -H "x-toonflow-workspace: 1"
```

真正推理一次：

```sh
curl -s http://127.0.0.1:3000/api/ai/generate \
  -H "origin: http://127.0.0.1:3000" -H "x-toonflow-workspace: 1" \
  -H "content-type: application/json" \
  -d '{"providerId":"magpieLocal","modelId":"vst110/deepseek-v4.1-flash",
       "context":{"messages":[{"role":"user","content":"你好","timestamp":0}]}}'
```
