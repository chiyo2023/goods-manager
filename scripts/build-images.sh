#!/usr/bin/env bash
# 一键构建两份交付镜像，并导出成可以拷到 NAS 的 tar 文件：
#   1) <tag>-clean —— 不含任何用户数据（data/ 为空），适合分发或全新开始
#   2) <tag>-data  —— 已包含当前数据（MySQL 备份恢复脚本 + uploads 图片），
#                     适合把自己的谷仓原样搬走
#
# 用法（在项目根目录执行）：
#   bash scripts/build-images.sh                              # 用本机架构构建
#   PLATFORM=linux/amd64 bash scripts/build-images.sh         # 群晖等 x86_64 机型
#   PLATFORM=linux/arm64 bash scripts/build-images.sh         # ARM 机型
#   TAG_BASE=goods-manager OUT_DIR=./dist-images bash scripts/build-images.sh
#
# 需要先有可用的 Docker（本机 Docker Desktop / colima，或直接在 NAS 上跑）。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

TAG_BASE="${TAG_BASE:-goods-manager}"
PLATFORM="${PLATFORM:-}"
OUT_DIR="${OUT_DIR:-$ROOT/dist-images}"
VERSION="$(node -p "require('$ROOT/package.json').version" 2>/dev/null || echo 1.0.0)"
STAMP="$(date +%Y%m%d-%H%M)"

DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
DB_USER="${DB_USER:-goods}"
DB_PASSWORD="${DB_PASSWORD:-${MYSQL_PASSWORD:-goodsmanager}}"
DB_NAME="${DB_NAME:-goods_manager}"

CLEAN_TAG="$TAG_BASE:$VERSION-clean"
DATA_TAG="$TAG_BASE:$VERSION-data-$STAMP"
CLEAN_FILE="goods-manager-$VERSION-clean.tar"
DATA_FILE="goods-manager-$VERSION-data-$STAMP.tar"

command -v docker >/dev/null 2>&1 || {
  echo '× 未找到 docker 命令：请先安装 Docker（群晖 Container Manager，或本机 Docker Desktop / colima）'; exit 1; }
docker info >/dev/null 2>&1 || {
  echo '× Docker 守护进程没在运行：先启动 Docker，或执行 colima start'; exit 1; }

build_image() { # $1=Dockerfile  $2=tag  $3=context（默认当前目录）
  local ctx="${3:-.}"
  if [ -n "$PLATFORM" ]; then
    docker build --platform "$PLATFORM" -f "$1" -t "$2" "$ctx"
  else
    docker build -f "$1" -t "$2" "$ctx"
  fi
}

echo "==> 1/4 构建「无数据」镜像 ${CLEAN_TAG}（Dockerfile；.dockerignore 已把 data/ 排除在外）"
build_image Dockerfile "$CLEAN_TAG"

# 「带数据」镜像改用临时构建上下文：只复制真正需要的目录，并排除登录态与旧构建产物。
# 这样不依赖 BuildKit 对 <Dockerfile>.dockerignore 的自动识别，老版本 Docker 也能构建。
# 数据不再是 data/db.json（早已迁到 MySQL），改为：mysqldump 导出 + 拷贝 data/uploads 图片。
TMP_ROOT="${TMPDIR:-/tmp}"
TMP_ROOT="${TMP_ROOT%/}"
STAGE="$(mktemp -d "$TMP_ROOT/gm-image-ctx.XXXXXX")"
if [ "${KEEP_STAGE:-0}" = "1" ]; then
  echo "· 保留构建上下文：$STAGE"
else
  trap 'rm -rf "$STAGE"' EXIT
fi
cp package.json package-lock.json "$STAGE"/
cp -R server client "$STAGE"/
rm -rf "$STAGE/client/dist"

dump_mysql() { # $1=输出文件
  if command -v mysqldump >/dev/null 2>&1; then
    MYSQL_PWD="$DB_PASSWORD" mysqldump \
      --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" \
      --single-transaction --routines --triggers --hex-blob --no-tablespaces \
      --default-character-set=utf8mb4 "$DB_NAME" > "$1"
    return
  fi
  if command -v docker >/dev/null 2>&1 && docker compose ps -q mysql >/dev/null 2>&1; then
    MYSQL_PWD="$DB_PASSWORD" docker compose exec -T mysql \
      mysqldump --host=127.0.0.1 --port=3306 --user="$DB_USER" \
      --single-transaction --routines --triggers --hex-blob --no-tablespaces \
      --default-character-set=utf8mb4 "$DB_NAME" > "$1"
    return
  fi
  echo '× 未找到 mysqldump，且无法通过 docker compose 访问 mysql 服务。'
  echo '  请安装 MySQL 客户端，或先启动 docker compose 的 mysql 服务后重试。'
  exit 1
}

mkdir -p "$STAGE/data"
echo "==> 2/4 导出 MySQL 数据到构建上下文"
dump_mysql "$STAGE/data/mysql-backup.sql"
if [ -d data/uploads ]; then
  cp -R data/uploads "$STAGE/data/"
fi
printf 'node_modules\n**/node_modules\nclient/dist\n' > "$STAGE/.dockerignore"
cp Dockerfile.with-data "$STAGE/Dockerfile"

echo "==> 3/4 构建「带数据」镜像 ${DATA_TAG}（含 $(du -sh "$STAGE/data" | cut -f1) 数据）"
build_image "$STAGE/Dockerfile" "$DATA_TAG" "$STAGE"

mkdir -p "$OUT_DIR"
echo "==> 4/4 导出 tar"
docker save -o "$OUT_DIR/$CLEAN_FILE" "$CLEAN_TAG"
docker save -o "$OUT_DIR/$DATA_FILE" "$DATA_TAG"

echo
echo "完成，产物在 ${OUT_DIR}："
ls -lh "$OUT_DIR/$CLEAN_FILE" "$OUT_DIR/$DATA_FILE"

cat <<EOF

拷到 NAS（或任何装了 Docker 的机器）后：
  docker load -i $CLEAN_FILE     # 无数据镜像
  docker load -i $DATA_FILE      # 带当前数据的镜像

启动（带数据的镜像不要再挂宿主 data 目录，否则会盖住镜像里的数据）：
  docker run -d --name goods-manager -p 5210:5210 --restart unless-stopped $CLEAN_TAG
  docker run -d --name goods-manager -p 5210:5210 --restart unless-stopped $DATA_TAG

带数据镜像的数据分两层：
  · MySQL 备份在镜像内 /app/data/mysql-backup.sql —— 用带 MySQL 的 compose 启动后执行一次恢复：
      docker run --rm -v \$PWD/data:/backup $DATA_TAG cat /app/data/mysql-backup.sql > data/mysql-backup.sql
      然后按 pack-deploy.sh 生成说明里的步骤导入
  · uploads 图片直接生效，无需额外操作

想长期保存数据 / 方便备份，可在启动后把镜像里的数据搬到宿主目录：
  docker cp goods-manager:/app/data ./data
  然后改用 -v "\$PWD/data:/app/data" 重新起容器
EOF
