# 谷仓 · 二次元谷子管理看板

一个可以部署在**群晖 NAS** 上的谷子（吧唧 / 立牌 / 色纸 / 拍立得…）管理网页程序。纯自部署运行：数据存在你自己的 MySQL 与磁盘里，100% 自持，不上传任何云端。

## 功能一览

- **谷子管理**：添加 / 编辑 / 删除谷子，记录名称、类型、IP、系列、角色、购买日期、价格、数量、存放位置、标签、备注、多张照片
- **可编辑看板**：谷子总数、本月吃谷、谷子总价值、吃谷趋势（近 12 个月柱状图）、类型分布、最爱的 IP TOP10、想吃清单数、最近入手——卡片可**勾选显隐、调整顺序**；**壁纸可自定义**（上传图片或填链接），支持模糊度 / 遮罩浓度调节，4 套主题（洋红 / 品牌蓝 / 青色 / 暗色，色板取自 antd 官方色板）
- **一言**：看板顶部自动获取 hitokoto 一言（句子+出处，可一键换一句），断网时自动回退为本地文案
- **晒柜模式**：按「存放位置」把在库谷子分层陈列在虚拟柜子上，点击查看详情，像晒真实的痛柜
- **吃谷年度报告**：选年份生成年度总结——总数 / 总花费 / 最贵单笔 / 最爱 IP / 逐月柱状图 / 与去年对比，还有 9 枚「年度成就」徽章
- **想吃清单**：种草记一笔，带购买链接；拔草后一键「转为已拥有」自动进谷仓
- **Excel 导入导出**：一键导出 `.xlsx` 备份（含谷子 + 想吃清单两个工作表），支持按导出格式批量导入（有「编号」列则更新对应记录，否则新增）
- **访问密码**（可选）、图片自动压缩成 webp（需 sharp，可选）、手机适配、搜索 + 类型/状态/IP 筛选 + 多种排序、条码扫描（扫码自动带出条码，条码全局唯一）
- **UI**：全部使用 **React 19 + Ant Design 6** 组件构建，Ant Design Pro 风格布局（深色侧栏 / 顶部栏 / 卡片体系）

## 群晖部署（推荐：Container Manager，DSM 7.2+）

应用 + MySQL 由 `docker-compose.yml` 一起编排（一条命令起两个服务）：MySQL 跑 `mysql:8.0`，数据存在命名卷 `goods-manager-mysql-data`；应用容器监听 `5210`，`data/` 只放上传的图片。

1. 把本项目整个文件夹上传到 NAS，例如 `/docker/goods-manager`
2. 打开 **套件中心 → Container Manager**（老版本叫 Docker 套件）
3. 方式 A（图形界面）：
   - Container Manager → **项目 → 新增** → 路径选 `/docker/goods-manager` → 它会自动读到 `docker-compose.yml` → 下一步 → 完成
4. 方式 B（SSH）：
   ```bash
   cd /volume1/docker/goods-manager
   sudo docker compose up -d --build
   ```
5. 浏览器访问 `http://NAS的IP:5210` 即可

> 首次启动会先拉起 MySQL，等健康检查通过后应用才启动（`depends_on: service_healthy`），因此头十几秒打不开是正常的。
> 想换端口：改 `docker-compose.yml` 里 `"5210:5210"` 左边的数字。
> 想换数据库密码：复制 `.env.example` 为 `.env` 并修改 `MYSQL_ROOT_PASSWORD` / `MYSQL_PASSWORD`；若数据卷已经用旧密码初始化过，需要另行用旧密码改密（改 `.env` 不会自动改已存在的数据卷）。
> 想在外网访问：请在群晖「控制面板 → 外部访问 / DSM 登录门户 → 高级 → 反向代理」里配置，并**务必在设置页开启访问密码**。

## 打包交付（一份不带数据 / 一份带当前数据）

两种方式，产物都是一份「无数据」+ 一份「带当前数据」。**推荐方式 A**：把源码包传到 NAS 由它本地构建，架构天然匹配，也不用在本机装 Docker。

### 方式 A（推荐）：打部署压缩包，NAS 上解压后 `docker compose up`

```bash
bash scripts/pack-deploy.sh          # 产物在 dist-packages/，两个 tar.gz
```

| 压缩包 | 内容 |
|---|---|
| `goods-manager-<版本>-clean.tar.gz` | 只有程序，`data/` 是空目录（不含任何用户数据） |
| `goods-manager-<版本>-data-<时间>.tar.gz` | 程序 + **当前数据的 MySQL 备份 `data/mysql-backup.sql` + `data/uploads/` 里全部图片** |

带数据的包不包含 MySQL 服务本体：它是一份 SQL 备份，需要在目标机器上恢复到 MySQL 里（见下方步骤）。

把 tar.gz 传到 NAS（例如 `/volume1/docker/`）解压，包内自带一份 `部署说明.txt`：

```bash
tar -xzf goods-manager-1.0.0-clean.tar.gz -C /volume1/docker/
cd /volume1/docker/goods-manager-1.0.0-clean
sudo docker compose up -d --build     # 或在 Container Manager → 项目 → 新增，选这个目录
```

带数据的包解压出来目录里是 `data/mysql-backup.sql` + `data/uploads/`。首次部署时**先只启动数据库、恢复 SQL、再启动应用**，否则起来的是一个空谷仓：

```bash
cd /volume1/docker/goods-manager-1.0.0-data-20260929-1200
sudo docker compose up -d mysql                    # 1. 先起 MySQL
# 2. 等它健康检查通过（约十几秒）后恢复 SQL
sudo docker compose exec -T mysql \
  sh -c 'exec mysql -u goods -p"$MYSQL_PASSWORD" goods_manager' < data/mysql-backup.sql
sudo docker compose up -d goods-manager            # 3. 再起应用
```

清空版第一次打开自己录数据即可。

### 方式 B：在本机预构建镜像 tar（需要本机有 Docker）

数据库改为 MySQL 后，数据不再放进镜像，`Dockerfile` 只打包应用本身（`data/` 在镜像里是空的，仅作图片挂载点）。直接 `docker build` 即可：

```bash
docker build -t goods-manager:1.0.0-clean .                          # 本机架构
docker build --platform linux/amd64 -t goods-manager:1.0.0-clean .   # 群晖（x86_64）
docker save -o goods-manager-1.0.0-clean.tar goods-manager:1.0.0-clean
```

> ℹ️ [scripts/build-images.sh](scripts/build-images.sh) 是为老版本写的（构建 clean + data 两份镜像并一起导出），其中 data 分支仍要求 `data/db.json` 存在，在 MySQL 版本下会直接报错退出。要数据请用方式 A；只想要无数据镜像，用上面的 `docker build` 更直接。

拿到 tar 之后：单跑这个镜像时**必须另外给它一个 MySQL**，否则后端初始化数据库失败、容器会退出。

```bash
docker load -i goods-manager-1.0.0-clean.tar
docker run -d --name goods-manager -p 5210:5210 --restart unless-stopped \
  -e DB_HOST=192.168.1.10 -e DB_PORT=3306 \
  -e DB_USER=goods -e DB_PASSWORD=goodsmanager -e DB_NAME=goods_manager \
  -v ./data:/app/data \
  goods-manager:1.0.0-clean
```

> ⚠️ 镜像架构要和 NAS 一致：群晖绝大多数机型是 `x86_64`（`linux/amd64`）。
> ⚠️ 这里的 `-v ./data:/app/data` 只持久化**图片**；谷子 / 想吃清单 / 设置 / 登录态都在 MySQL 里，请把 MySQL 的数据目录也一并做好备份。
> 更省事的做法是直接用仓库里的 `docker-compose.yml`：它会把 MySQL 和应用一起编排好。

### 没有 Docker？

NAS 上装 Node.js 套件（v18+）和一个 MySQL 8（群晖可用 MariaDB 10.5+ / MySQL 套件），然后：

```bash
cd /volume1/docker/goods-manager
npm install
npm run build      # 编译前端到 client/dist
DB_HOST=127.0.0.1 DB_USER=goods DB_PASSWORD=goodsmanager DB_NAME=goods_manager \
  npm start        # 启动后端，同时托管前端
```

首次启动会自动建库建表（`ensureDatabase()`），无需手工执行 SQL。若 MySQL 还没起来，后端会每秒重试一次、最多 12 次，再失败就退出。

## 数据与备份

**数据分两处存放**：谷子 / 想吃清单 / 设置 / 登录态在 **MySQL** 里，图片和壁纸是磁盘文件。

```
data/
└── uploads/       # 上传的照片和壁纸
```

- **备份（推荐）**：执行 `bash scripts/pack-deploy.sh`，会打出一份含 `data/mysql-backup.sql` + `data/uploads/` 的交付包
- **只备份数据库**（compose 部署）：
  ```bash
  sudo docker compose exec -T mysql mysqldump -u goods -p"$MYSQL_PASSWORD" \
    --single-transaction --routines --triggers --hex-blob --no-tablespaces \
    --default-character-set=utf8mb4 goods_manager > data/mysql-backup.sql
  ```
- **只备份图片**：拷贝 `data/uploads/` 目录
- **应用内导出**：在网页「我的谷子 → 导出」下载 Excel 备份（谷子 + 想吃清单两个工作表）；后端另有 `GET /api/settings/backup` 的 JSON 备份接口，但当前界面上没有入口
- **迁移**：把 `data/mysql-backup.sql` + `data/uploads/` 拷到新机器，按上文「带数据的包」步骤恢复即可
- **持久化位置**：`docker-compose.yml` 里 MySQL 数据存在命名卷 `goods-manager-mysql-data`，`./data` 只挂图片；删掉数据卷等于清空谷仓，请勿随意 `docker compose down -v`

## Excel 导入格式

直接用「我的谷子 → 导出」得到的文件当模板即可。识别的列名（第一行为表头）。也支持直接导入包含以下六列的表格：

`图片`、`IP大类`、`角色名`、`系列`、`谷子类型`、`二手/购买价格`

其中「图片」可以填写网页可访问的图片链接，也可以直接把图片插入到 Excel 单元格中；导入时会按照图片所在行自动上传并关联到对应谷子。「IP大类」写入 IP，「系列」写入系列，「角色名」写入角色，「二手/购买价格」写入购入价格。网页中进入「我的谷子」，点击「导入」并选择 `.xlsx` 或 `.xlsm` 文件即可一次性导入多行记录。

| 列名 | 必填 | 说明 |
|---|---|---|
| 谷子名称 | 否 | 留空时按「角色-系列-谷子类型」自动生成 |
| 谷子类型 | 是 | 可填写预设类型，也可填写自定义类型 |
| IP（或作品IP / IP大类）/ 角色（或角色名）/ 购买日期 | 是 | 不能为空 |
| 系列 | 否 | 用于区分系列，并参与自动生成谷子名称 |
| 购入价格（或二手/购买价格）/ 数量 / 状态（在库·预定·已出）/ 存放位置 / 标签 / 备注 / 图片链接 / 编号 | | 均可选 |

- 日期支持 `2024-05-01`、`2024/5/1` 等格式
- 「编号」列有值且系统中存在 → 覆盖更新；否则新增
- 图片文件建议插入到对应数据行的单元格区域内，系统会按行识别；如果图片只是保存在电脑文件夹中、没有插入 Excel，Excel 本身不会记录它与哪一行的对应关系，需要先插入图片或整理为图片链接

## 常见问题

**忘记密码？** 密码哈希存在 MySQL 的 `settings` 表里，去数据库里清掉它、再重启容器就能回到「无需密码」状态（下次进设置重新设一个即可）。compose 部署：

```bash
sudo docker compose exec mysql sh -c \
  'exec mysql -u goods -p"$MYSQL_PASSWORD" goods_manager \
   -e "UPDATE settings SET password_hash=NULL, password_salt=NULL WHERE id=1;"'
sudo docker compose restart goods-manager
```

（`docker-compose.yml` 默认 `MYSQL_PASSWORD=goodsmanager`，改过 `.env` 的话换成你自己的密码。）

**图片压缩没生效？** sharp 是可选依赖，部分 NAS 架构装不上会自动退回保存原图，功能不受影响。

**一言不显示？** 一言（hitokoto）是免费公共 API，需要 NAS 能访问外网；断网时会自动显示本地文案，不影响其他功能。

**有看板娘吗？** 没有。早期版本计划过 Live2D 看板娘（内置 MIKU 模型 + jsDelivr 上的 `live2d-widgets`），后来从未实装，`dashboard.live2d` 这个无任何效果的遗留字段也已在代码中移除：`client/src/main.jsx` 不渲染任何 Live2D，`client/public/` 下也没有 `waifu/` 目录。若将来要恢复，需要前端渲染器与设置开关一并开发。

**手机上能用吗？** 能，页面自适应手机浏览器；建议用群晖反向代理 + HTTPS 后添加到主屏幕，像 App 一样用。

## 技术栈

**前后端分离**，两个独立 workspace（npm workspaces 管理），代码与依赖完全解耦：

| 目录 | 内容 |
|---|---|
| [`server/`](server/) | 后端：Express API、鉴权、图片上传、Excel 导入导出、备份恢复、静态托管前端产物 |
| [`server/lib/db.js`](server/lib/db.js) | MySQL 连接池、建库建表、默认设置、`db.json` → MySQL 一次性迁移 |
| [`server/routes/`](server/routes/) | 路由：`auth` 登录 / `goods` 谷子 / `wishlist` 想吃清单 / `settings` 设置与备份 / `media` 图片 / `excel` 导入导出 |
| [`client/`](client/) | 前端：React 19 + Ant Design 6 + Vite，全部 UI 组件来自 Ant Design |
| [`client/src/pages/`](client/src/pages/) | 页面：`Dashboard` 看板 / `Cabinet` 晒柜 / `GoodsList` 我的谷子 / `WishList` 想吃清单 / `YearReport` 年度报告 / `Settings` 设置 / `Login` / `Welcome` |
| `data/` | 用户的图片与壁纸（`uploads/`）；谷子 / 想吃清单 / 设置 / 登录态都在 MySQL |

后端 Node.js + Express + **MySQL（mysql2）** + ExcelJS + Multer（sharp 可选）：业务数据存在 MySQL 的 `goods` / `wishlist` / `settings` / `sessions` 四张 InnoDB 表里，磁盘上只放上传的图片。前端构建产物输出到 `client/dist/`，由后端托管——因此**部署仍然是「网页只暴露一个端口」**，只是多了一个 MySQL 要一起跑（`docker-compose.yml` 已经编排好）。

> 从早期版本升级会走一次性迁移：`initDB()` 发现 MySQL 里 `goods` 表为空、且项目根目录还有 `db.json` 时，会把 JSON 里的谷子 / 想吃清单 / 设置导入 MySQL，再把 `db.json` 改名为 `db.json.migrated-<时间戳>.bak`。只迁移一次，之后 `db.json` 不再被读取。

### 本地开发

先准备一个 MySQL 8（本地或 Docker 都行）：

```bash
docker run -d --name gm-mysql -p 3306:3306 \
  -e MYSQL_ROOT_PASSWORD=goodsmanager -e MYSQL_DATABASE=goods_manager \
  -e MYSQL_USER=goods -e MYSQL_PASSWORD=goodsmanager mysql:8.0 \
  --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci
```

然后：

```bash
npm install        # 在根目录执行，一次性装好 server + client 两个 workspace
npm run dev        # 并行启动：后端 5210 + Vite 开发服务器 5173（自动代理 /api 与 /uploads）
```

也可以分开跑，便于单独调试：

```bash
npm run dev:server   # 只起后端（node --watch，改代码自动重启）
npm run dev:client   # 只起前端（Vite HMR，默认代理到 localhost:5210）
```

后端地址不是默认值时，用 `BACKEND_URL` 指定，例如 `BACKEND_URL=http://192.168.1.10:5210 npm run dev:client`。数据库连接不是默认值时，用 `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_NAME` 覆盖。

### 生产 / 部署

```bash
npm install
npm run build      # 生成 client/dist/
npm start          # 启动后端，同时托管 client/dist/
```

环境变量：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `PORT` | `5210` | 监听端口 |
| `DATA_DIR` | 项目根目录下的 `data/` | 图片存放目录，容器里设为 `/app/data` |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | 允许跨域的前端来源（逗号分隔），仅开发时用得上 |
| `DB_HOST` | `127.0.0.1` | MySQL 主机（容器里填服务名 `mysql`） |
| `DB_PORT` | `3306` | MySQL 端口 |
| `DB_USER` | `goods` | MySQL 用户 |
| `DB_PASSWORD` | `goodsmanager` | MySQL 密码 |
| `DB_NAME` | `goods_manager` | 数据库名，不存在时自动创建 |
| `MYSQL_ROOT_PASSWORD` | `goodsmanager` | 仅 `docker-compose.yml` 使用：MySQL root 密码，**只在数据卷首次初始化时生效** |
| `MYSQL_PASSWORD` | `goodsmanager` | 仅 `docker-compose.yml` 使用：应用账号 `goods` 的密码，同样只在首次初始化时生效 |
| `NPM_REGISTRY` | `https://registry.npmjs.org` | 构建期 npm 源，国内网络可换成 `https://registry.npmmirror.com` |
| `MAX_UPLOAD_MB` | `20` | 单张图片上传上限（MB） |
| `MAX_UPLOAD_FILES` | `10` | 一次最多同时上传的图片数 |
| `MAX_EXCEL_MB` | `400` | Excel 导入文件上限（MB） |
| `IMAGE_MAX_SIZE` | `1400` | 图片压缩后的最长边（px），想保留高清可调大 |
| `IMAGE_QUALITY` | `82` | 图片压缩 webp 质量（30-100） |
| `BODY_LIMIT_MB` | `20` | JSON 请求体上限（MB），备份恢复等大报文用 |
| `BACKUP_ENABLED` | `true` | 是否启用每日自动备份（设 `false` 关闭） |
| `BACKUP_RETENTION_DAYS` | `30` | 自动备份保留天数（1-365），同时控制回收站清理周期 |
| `ALLOW_WEB_UPGRADE` | `true` | 是否允许在设置页上传升级包（设 `false` 关闭整个端点） |
| `UPGRADE_MAX_MB` | `200` | 升级包大小上限（MB） |
| `NOTIFY_WEBHOOK` | （空） | 外部通知 webhook 地址（Bark/Telegram/飞书/通用），留空则不推送 |
| `NOTIFY_CHANNEL` | `generic` | 通知渠道，可选 `bark`/`telegram`/`feishu`/`generic` |
| `NOTIFY_TELEGRAM_CHAT_ID` | （空） | 仅 Telegram 渠道需要 |

复制 `.env.example` 为同目录的 `.env`，即可覆盖 compose 里的数据库密码和 `NPM_REGISTRY`（compose 会自动读取 `.env`，无需 `--env-file`）。注意这些密码只在数据卷**首次**初始化时生效，之后改 `.env` 不会改掉已有账号的密码。

Docker 部署已内置多阶段构建（`Dockerfile` 会自动编译前端），无需手动执行 `npm run build`。`docker-compose.yml` 会同时拉起两个服务：`goods-manager-mysql`（`mysql:8.0`，数据放命名卷 `goods-manager-mysql-data`）和 `goods-manager`（应用，映射 `5210:5210`，等 MySQL 健康检查通过后才启动）。

### 代码检查

```bash
npm run lint       # antd lint src，校验 Ant Design 6 组件用法规范
```
