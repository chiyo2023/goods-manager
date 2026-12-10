#!/usr/bin/env bash
# 打两个「传到 NAS 解压后 docker compose up 就能跑」的部署压缩包：
#   1) goods-manager-<版本>-clean.tar.gz          —— 不含任何用户数据
#   2) goods-manager-<版本>-data-<时间>.tar.gz    —— 含 MySQL 备份 + uploads
#
# 用法：bash scripts/pack-deploy.sh              # 产物在 dist-packages/
#       OUT_DIR=~/Desktop bash scripts/pack-deploy.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

VERSION="$(node -p "require('$ROOT/package.json').version" 2>/dev/null || echo 1.0.0)"
STAMP="$(date +%Y%m%d-%H%M)"
OUT_DIR="${OUT_DIR:-$ROOT/dist-packages}"
CLEAN_NAME="goods-manager-$VERSION-clean"
DATA_NAME="goods-manager-$VERSION-data-$STAMP"

DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
DB_USER="${DB_USER:-goods}"
DB_PASSWORD="${DB_PASSWORD:-${MYSQL_PASSWORD:-goodsmanager}}"
DB_NAME="${DB_NAME:-goods_manager}"

TMP_ROOT="${TMPDIR:-/tmp}"
TMP_ROOT="${TMP_ROOT%/}"
STAGE="$(mktemp -d "$TMP_ROOT/gm-pack.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT

copy_app() { # $1=包目录
  mkdir -p "$1"
  cp package.json package-lock.json Dockerfile docker-compose.yml .dockerignore README.md "$1"/
  cp -R server client scripts "$1"/
  # 保留 client/dist（已构建好的前端）：Docker 构建时 .dockerignore 会忽略它并重新编译，
  # 但有了它，即使不装 Docker 也能直接 node server/index.js 跑起来。
  find "$1" -name '.DS_Store' -delete
}

write_notes() { # $1=输出文件  $2=clean|data  $3=包名
  local line
  if [ "$2" = "data" ]; then
    line="data/ 里包含 MySQL 数据库备份 mysql-backup.sql + $(find data/uploads -type f 2>/dev/null | wc -l | tr -d ' ') 张图片。需要先启动 MySQL，再按下方步骤恢复 SQL。"
  else
    line="data/ 是空目录，不含任何用户数据，启动后第一次打开自己录数据即可。"
  fi
  cat > "$1" <<EOF
谷仓 · 部署说明（$3）

一、包里有什么
  程序：server/（后端）、client/（前端源码）、Dockerfile、docker-compose.yml
  数据：$line

二、在群晖 NAS 上部署（DSM 7.2 + Container Manager）
  1. 上传压缩包到 NAS（例如 /volume1/docker/）并解压：
       图形界面：File Station 右键 → 解压缩
       或 SSH：tar -xzf $3.tar.gz -C /volume1/docker/
  2. 打开 Container Manager（旧版叫 Docker 套件）
  3. 方式 A（图形界面，推荐）：项目 → 新增 → 项目名称 goods-manager
     → 路径选解压出来的目录 → 下一步 → 完成（会自动读取 docker-compose.yml 并构建）
     方式 B（SSH）：
       cd /volume1/docker/$3
       sudo docker compose up -d --build
  4. 浏览器访问 http://NAS的IP:5210

三、常用命令（在解压目录里执行）
  sudo docker compose logs -f          # 看日志
  sudo docker compose restart          # 重启
  sudo docker compose down             # 停止并删除容器（data/ 里的数据不丢）
  sudo docker compose up -d --build    # 更新代码后重新构建并启动

四、数据恢复与备份
  带数据包中的 data/mysql-backup.sql 是 MySQL 备份，data/uploads/ 是图片。
  首次部署带数据包时，先只启动数据库：
      sudo docker compose up -d mysql
  等待数据库健康后恢复 SQL：
      sudo docker compose exec -T mysql \
        sh -c 'exec mysql -u goods -p"\$MYSQL_PASSWORD" goods_manager' < data/mysql-backup.sql
  然后启动应用：
      sudo docker compose up -d goods-manager
  后续备份建议使用网页「设置」中的备份功能，或重新执行本脚本。

五、可能遇到的问题
  · npm 依赖下载慢 / 失败：换国内源重新构建
      sudo docker compose build --build-arg NPM_REGISTRY=https://registry.npmmirror.com
      sudo docker compose up -d
  · 5210 端口被占用：改 docker-compose.yml 里 "5210:5210" 左边那个数字
  · 要外网访问：在网页「设置」里开启访问密码，并走群晖反向代理 + HTTPS
  · 只有老版 docker-compose（带横杠）：把命令里的 docker compose 换成 docker-compose
EOF
}

echo "==> 1/2 打包「无数据」：$CLEAN_NAME.tar.gz"
copy_app "$STAGE/$CLEAN_NAME"
mkdir -p "$STAGE/$CLEAN_NAME/data" # 空目录，作为 compose 的数据挂载点
write_notes "$STAGE/$CLEAN_NAME/部署说明.txt" clean "$CLEAN_NAME"
mkdir -p "$OUT_DIR"
COPYFILE_DISABLE=1 tar -czf "$OUT_DIR/$CLEAN_NAME.tar.gz" -C "$STAGE" "$CLEAN_NAME"

echo "==> 2/2 打包「带数据」：$DATA_NAME.tar.gz"
dump_mysql() {
  local output="$1"
  if command -v mysqldump >/dev/null 2>&1; then
    MYSQL_PWD="$DB_PASSWORD" mysqldump \
      --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" \
      --single-transaction --routines --triggers --hex-blob --no-tablespaces \
      --default-character-set=utf8mb4 "$DB_NAME" > "$output"
    return
  fi

  if command -v docker >/dev/null 2>&1 && docker compose ps -q mysql >/dev/null 2>&1; then
    MYSQL_PWD="$DB_PASSWORD" docker compose exec -T mysql \
      mysqldump --host=127.0.0.1 --port=3306 --user="$DB_USER" \
      --single-transaction --routines --triggers --hex-blob --no-tablespaces \
      --default-character-set=utf8mb4 "$DB_NAME" > "$output"
    return
  fi

  echo '× 未找到 mysqldump，且无法通过 docker compose 访问 mysql 服务。'
  echo '  请安装 MySQL 客户端，或先启动 docker compose 的 mysql 服务后重试。'
  exit 1
}

copy_app "$STAGE/$DATA_NAME"
mkdir -p "$STAGE/$DATA_NAME/data"
dump_mysql "$STAGE/$DATA_NAME/data/mysql-backup.sql"
if [ -d data/uploads ]; then
  cp -R data/uploads "$STAGE/$DATA_NAME/data/"
else
  echo '· 提示：data/uploads 不存在，包里只有 MySQL 备份'
fi
find "$STAGE/$DATA_NAME/data" -name '.DS_Store' -delete
write_notes "$STAGE/$DATA_NAME/部署说明.txt" data "$DATA_NAME"
COPYFILE_DISABLE=1 tar -czf "$OUT_DIR/$DATA_NAME.tar.gz" -C "$STAGE" "$DATA_NAME"

echo
echo "完成，产物在 ${OUT_DIR}："
ls -lh "$OUT_DIR/$CLEAN_NAME.tar.gz" "$OUT_DIR/$DATA_NAME.tar.gz"
echo
( cd "$OUT_DIR" && shasum -a 256 "$CLEAN_NAME.tar.gz" "$DATA_NAME.tar.gz" )
