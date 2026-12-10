# 谷仓升级包规范 (v1)

> 本文面向**升级包制作者**（其他开发者 / CI）。读完即可产出能被「谷仓」设置页一键导入的 `.tar.gz` 升级包。
>
> 实施代码：[`server/lib/upgrade.js`](../server/lib/upgrade.js) · [`server/routes/upgrade.js`](../server/routes/upgrade.js) · 接收端入口 `POST /api/upgrade`。

---

## 1. 一句话定义

升级包是一个 **`.tar.gz`** 压缩包，解压后是一个顶层目录，目录里至少含 `server/`、`client/dist/`、`package.json` 三项。用户在「设置 → 系统升级」上传后，服务端校验版本号递增、解压、备份当前代码、原子替换 `server/` 与 `client/dist/`，**不动任何用户数据**。

```
升级包 (.tar.gz)
└── <顶层目录>/              ← 目录名随意，升级程序会自动定位
    ├── package.json          ← 必须含递增的 version
    ├── package-lock.json     ← 可选，有则一并替换
    ├── server/               ← 必填，后端源码
    ├── client/
    │   └── dist/             ← 必填，前端构建产物
    └── （其他文件忽略）      ← Dockerfile / scripts / README 等不参与替换
```

---

## 2. 目录结构（强制）

升级程序只认三个必填项，其余文件**不会**被复制到运行实例：

| 路径（相对顶层目录） | 必填 | 说明 |
|---|---|---|
| `package.json` | ✅ | 必须含 `version` 字段，且 **严格大于** 当前运行版本 |
| `server/` | ✅ | 整个后端目录，会**整体覆盖**实例的 `server/` |
| `client/dist/` | ✅ | 前端构建产物，会**整体覆盖**实例的 `client/dist/` |
| `package-lock.json` | ⬜ | 有则替换，保证 `npm ci` 锁版本一致 |
| `Dockerfile` / `docker-compose.yml` | ⬜ | **不参与替换**，仅文档/参考用途 |
| `scripts/` / `README.md` | ⬜ | **不参与替换** |

> ⚠️ **关键**：`server/` 是**整体覆盖**——升级前的 `server/foo.js` 若新包里没有，会被删除。不要往 `server/` 里放运行时生成的文件（日志、临时文件等）。

### 顶层目录名

顶层目录名**随意**，升级程序会自动定位含 `package.json` 的那一层。两种合法形态：

**形态 A（推荐，与 pack-deploy.sh 一致）：**
```
goods-manager-1.2.0-clean.tar.gz
└── goods-manager-1.2.0-clean/
    ├── package.json
    ├── server/
    └── client/dist/
```

**形态 B（扁平，也接受）：**
```
goods-manager-1.2.0-clean.tar.gz
└── package.json
├── server/
└── client/dist/
```

定位逻辑见 [`findPackageJsonEntry()`](../server/lib/upgrade.js)，取第一个匹配 `package.json` 且路径深度 ≤ 1 的条目。

---

## 3. 版本号规则

### 3.1 格式

**语义化版本 `MAJOR.MINOR.PATCH`**（如 `1.2.0`），三段数字，以 `.` 分隔。

### 3.2 比较算法

服务端按**数字**逐段比较，**不接受降级**：

| 升级包版本 | 当前版本 | 结果 |
|---|---|---|
| `1.2.0` | `1.1.0` | ✅ 通过 |
| `1.1.0` | `1.1.0` | ❌ 拒绝（相等不算升级） |
| `1.0.0` | `1.1.0` | ❌ 拒绝（降级） |
| `2.0.0` | `1.9.9` | ✅ 通过 |
| `1.10.0` | `1.9.0` | ✅ 通过（数字比较，不是字符串） |

比较逻辑见 [`compareVersion()`](../server/lib/upgrade.js)。**前导零会被忽略**：`01.02.03` 等价于 `1.2.3`。非数字段当作 `0`。

### 3.3 版本从哪来

升级包的版本号从包内 `package.json` 的 `version` 字段读取（用 `tar -xOzf` 单独提取，不解压整包）。根 `package.json` 的 `version` 在升级成功后会被覆盖。

---

## 4. 安全约束（强制）

升级程序会在**解压前**对压缩包做静态校验，任何一条不满足都立即拒绝，**不落盘**：

### 4.1 路径穿越防护

`tar -tzf` 列出全部条目，逐一检查：

```javascript
// server/lib/upgrade.js validateEntries()
if (path.isAbsolute(e) || e.includes('..') || e.startsWith('/')) → 拒绝
```

**禁止的条目示例：**
- `/etc/passwd`（绝对路径）
- `../../malicious.js`（父目录穿越）
- `/absolute/path/server/index.js`

合法条目必须以顶层目录名开头（如 `goods-manager-1.2.0-clean/server/index.js`）。

### 4.2 大小限制

- 默认上限 **200 MB**（`UPGRADE_MAX_MB`，可配 10–500）
- 超限返回 `升级包超过 200MB 上限`，**不上传到磁盘**

### 4.3 格式限制

- 只接受 `.tar.gz` / `.tgz` 后缀
- 或 MIME 为 `application/gzip` / `application/x-gzip`
- 其他格式（`.zip`、`.tar`、`.rar`）直接被 multer 拒绝

### 4.4 CSRF 保护

`POST /api/upgrade` 与所有写接口一样走 CSRF 双提交校验（`x-csrf-token` 头）。**不能脱离前端页面直接 curl 上传**——会返回 403。如需脚本化导入，必须先登录拿 cookie + csrf token。

---

## 5. 制作升级包

### 方式 A：用官方脚本（推荐）

项目自带打包脚本 [`scripts/pack-deploy.sh`](../scripts/pack-deploy.sh)，产出的 **clean 包**即合法升级包：

```bash
# 在项目根目录执行
bash scripts/pack-deploy.sh

# 产物（在 dist-packages/）
#   goods-manager-<version>-clean.tar.gz   ← 这个就是升级包
#   goods-manager-<version>-data-<stamp>.tar.gz   ← 带数据包，不是升级包
```

`pack-deploy.sh` 的 `copy_app()` 会把 `package.json`、`package-lock.json`、`server/`、`client/`（含已构建的 `dist/`）、`scripts/`、`Dockerfile`、`docker-compose.yml`、`.dockerignore`、`README.md` 一起打进去，结构与本规范完全一致。

**关键前提**：打包前**必须先构建前端**：

```bash
npm run build   # 生成 client/dist/
bash scripts/pack-deploy.sh
```

如果 `client/dist/` 不存在或为空，打出的包会被升级程序拒绝（缺少必填项）。

### 方式 B：手动打包

```bash
# 1. 确保前端已构建
npm run build

# 2. 准备暂存目录
VERSION=1.2.0
STAGE=/tmp/gm-pkg
PKGNAME=goods-manager-$VERSION-clean
mkdir -p "$STAGE/$PKGNAME"

# 3. 复制必填项
cp package.json package-lock.json "$STAGE/$PKGNAME/"
cp -R server "$STAGE/$PKGNAME/"
mkdir -p "$STAGE/$PKGNAME/client"
cp -R client/dist "$STAGE/$PKGNAME/client/"

# 4. 压缩（注意 -C 指定暂存目录，保证顶层是 $PKGNAME/）
tar -czf "goods-manager-$VERSION-clean.tar.gz" -C "$STAGE" "$PKGNAME"

# 5. 清理
rm -rf "$STAGE"
```

### 方式 C：CI 流水线最小产物

只要三样东西，可以极简化：

```bash
npm ci
npm run build   # 生成 client/dist

PKGNAME=goods-manager-$(node -p "require('./package.json').version")-clean
mkdir -p "$PKGNAME/client"
cp package.json "$PKGNAME/"
cp -R server "$PKGNAME/"
cp -R client/dist "$PKGNAME/client/"
tar -czf "$PKGNAME.tar.gz" "$PKGNAME"
```

---

## 6. 升级程序行为（接收端）

理解下面流程有助于排查「为什么我的包被拒了」。

```
用户上传 .tar.gz
    │
    ▼
① 大小校验（≤ UPGRADE_MAX_MB）
    │
    ▼
② tar -tzf 列条目 → 路径穿越校验
    │  （拒绝绝对路径 / ../ 条目）
    ▼
③ 定位 package.json 条目 → tar -xO 提取 → 解析 version
    │  （拒绝降级 / 相同版本）
    ▼
④ 解压到临时目录
    │
    ▼
⑤ 结构校验：必须有 server/ + client/dist/ + package.json
    │
    ▼
⑥ 备份当前代码 → data/upgrades/backup-<ISO时间戳>/
    │  （server/ + client/dist/ + package.json + package-lock.json）
    ▼
⑦ 原子替换：rm -rf 旧 server/ → cp -a 新 server/；client/dist 同理
    │
    ▼
⑧ 覆盖根 package.json（+ package-lock.json 如有）
    │
    ▼
⑨ 返回 { from, to, backedUpTo, needsRestart }
    │
    ▼
⑩ 推送 webhook 通知（若配了 NOTIFY_WEBHOOK）
```

**任何一步失败**：立即抛错返回，已写入的临时目录在 `finally` 里 `rm -rf` 清理。**已备份的代码不会动**——但若第⑦步执行到一半失败（如磁盘满），可能留下半替换状态，此时用「回滚」功能恢复。

### 6.1 哪些文件会被替换

| 目标路径 | 来源 | 行为 |
|---|---|---|
| `<ROOT>/server/` | 包内 `server/` | **整体覆盖**（先 rm -rf 再 cp -a） |
| `<ROOT>/client/dist/` | 包内 `client/dist/` | **整体覆盖** |
| `<ROOT>/package.json` | 包内 `package.json` | 覆盖 |
| `<ROOT>/package-lock.json` | 包内 `package-lock.json`（如有） | 覆盖 |

### 6.2 哪些文件绝不触碰

- `data/` 整个目录（MySQL 数据卷挂载点 + `uploads/` 图片 + `backups/` 备份 + `upgrades/` 历史版本）
- `node_modules/`（保留原样，**不重装依赖**——见第 8 节注意事项）
- `Dockerfile` / `docker-compose.yml` / `.env` / `.dockerignore`（不参与替换）
- MySQL 数据库（不碰表结构、不碰数据行）

---

## 7. 前端契约

升级成功后，前端会：

1. 显示 `升级成功：1.1.0 → 1.2.0，请重启容器或 node 进程以生效`
2. 3 秒后 `location.reload()` 刷新页面——此时 `client/dist` 已是新产物，浏览器加载新前端
3. **但后端代码（`server/`）仍是旧进程在跑**——必须重启才生效（见第 9 节）

---

## 8. 注意事项与陷阱

### 8.1 ⚠️ 不重装依赖

升级**只替换源码，不跑 `npm install`**。如果新版本引入了新的 npm 依赖：

- **Docker 部署**：需要 `docker compose up -d --build` 重建镜像（而非纯升级），因为镜像构建期才装依赖
- **直跑模式**：升级后手动 `npm install` 再重启

> 设计取舍：升级程序不自动 `npm install` 是刻意的——避免升级时联网拉包失败导致服务起不来。如需更新依赖，走完整镜像重建。

### 8.2 ⚠️ 数据库 Schema 变更

升级**不执行数据库迁移**。`initDB()` 在进程重启时自动跑增量补列（见 [`server/lib/db.js`](../server/lib/db.js) 的 `migrateCols()`），所以：

- **新增列**：在 `initDB` 的 `migrateCols` 里加一条，重启后自动补
- **删列 / 改列类型**：必须手写一次性迁移脚本，不能靠 `initDB`（它只加不删）
- **新表**：在 `DDL` 数组加 `CREATE TABLE IF NOT EXISTS`，重启自动建

### 8.3 ⚠️ 前端必须预构建

`client/dist/` 必须是 `npm run build` 的产物。升级程序**不跑构建**——如果包里只有 `client/src/` 没有 `client/dist/`，升级后前端会显示「前端尚未构建：请在 client/ 下执行 npm run build」。

### 8.4 升级后需重启

| 部署方式 | 升级后操作 |
|---|---|
| Docker Compose | `docker compose restart goods-manager`（或 `up -d` 触发重建） |
| 直跑 | `kill <pid> && node server/index.js`（或 PM2 `pm2 restart goods-manager`） |
| 群晖 Container Manager | 容器 → 操作 → 重新启动 |

前端产物（`client/dist`）即时生效，刷新页面即可看到新前端；**后端代码必须重启进程才加载**。

### 8.5 回滚

每次升级前，当前 `server/` + `client/dist/` + `package*.json` 会备份到 `data/upgrades/backup-<时间戳>/`。在「设置 → 系统升级 → 历史版本」点「回滚」即可恢复，**数据不动**。回滚后同样需要重启。

---

## 9. API 参考

### `POST /api/upgrade`
上传升级包。

**请求**：`multipart/form-data`，字段名 `file`，值是 `.tar.gz` 文件。

**成功响应** `200`：
```json
{
  "from": "1.1.0",
  "to": "1.2.0",
  "backedUpTo": "backup-2024-01-15T10-30-00-000Z",
  "needsRestart": true
}
```

**失败响应** `400`：
```json
{ "error": "升级包版本 1.0.0 不高于当前 1.1.0，拒绝降级" }
```

常见错误文案：
- `升级包必须是 .tar.gz 格式` —— multer 格式校验
- `升级包超过 200MB 上限` —— 大小校验
- `升级包含路径穿越条目：../../etc/passwd` —— 安全校验
- `升级包未找到 package.json` —— 结构校验
- `升级包版本 1.0.0 不高于当前 1.1.0，拒绝降级` —— 版本校验
- `升级包缺少 server` / `升级包缺少 client/dist` —— 结构校验
- `Web 升级已被禁用（ALLOW_WEB_UPGRADE=false）` —— 管理员关闭了端点

### `GET /api/upgrade/status`
当前版本与开关：
```json
{ "version": "1.1.0", "allowed": true }
```

### `GET /api/upgrade/backups`
可回滚的历史版本列表：
```json
[
  { "name": "backup-2024-01-15T10-30-00-000Z", "mtime": "2024-01-15T10:30:00.000Z" }
]
```

### `POST /api/upgrade/rollback`
回滚到指定备份。
```json
// 请求
{ "name": "backup-2024-01-15T10-30-00-000Z" }
// 响应
{ "ok": true, "rolledBackTo": "backup-2024-01-15T10-30-00-000Z" }
```

---

## 10. 配置项

| 环境变量 | 默认 | 说明 |
|---|---|---|
| `ALLOW_WEB_UPGRADE` | `true` | 设 `false` 关闭整个升级端点（`POST /api/upgrade` 返回 403） |
| `UPGRADE_MAX_MB` | `200` | 升级包大小上限（10–500） |

---

## 11. 自检清单（打包后、上传前）

上传前在本地跑一遍，确认升级包合法：

```bash
PKG=goods-manager-1.2.0-clean.tar.gz

# 1. 是 tar.gz 格式
file "$PKG"
# 期望: gzip compressed data

# 2. 列出条目，无绝对路径 / 无 ..
tar -tzf "$PKG" | grep -E '^/|\.\.' && echo "❌ 路径穿越" || echo "✅ 路径合法"

# 3. 含 package.json（顶层或一层子目录）
tar -tzf "$PKG" | grep -E '(^|/)?package\.json$' | head -1
# 期望: goods-manager-1.2.0-clean/package.json

# 4. version 递增
CUR=$(node -p "require('./package.json').version")
NEW=$(tar -xOzf "$PKG" "$(tar -tzf "$PKG" | grep -E 'package\.json$' | head -1)" | node -p "require('fs').readFileSync(0,'utf8')" 2>/dev/null | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).version))")
echo "当前 $CUR → 包内 $NEW"
[ "$NEW" \> "$CUR" ] && echo "✅ 版本递增" || echo "❌ 版本未递增"

# 5. 含 server/ 和 client/dist/
tar -tzf "$PKG" | grep -E 'server/index\.js$' && echo "✅ server/"
tar -tzf "$PKG" | grep -E 'client/dist/index\.html$' && echo "✅ client/dist/"

# 6. 大小在限内
du -h "$PKG"
```

全绿即可上传。

---

## 12. 版本历史

| 升级规范版本 | 对应软件版本 | 变更 |
|---|---|---|
| v1 | `1.1.0` | 初版：定义目录结构、版本比较、安全约束、回滚机制 |

如未来升级规范有破坏性变更（如改用 `.zip`、引入签名校验），会在此追加 v2 行，并在 `server/lib/upgrade.js` 顶部标注支持的规范版本范围。
