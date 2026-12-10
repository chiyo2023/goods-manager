# 构建阶段：编译 React + Ant Design 前端
FROM node:20-alpine AS build

WORKDIR /app
# npm workspaces：根 lockfile 覆盖 server / client，两个 workspace 的 package.json 必须同时存在才能 npm ci
COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json
# 构建阶段需要 devDependencies（vite / @vitejs/plugin-react），因此不能加 --omit=dev
# 国内网络拉依赖慢时可在构建时换源：docker compose build --build-arg NPM_REGISTRY=https://registry.npmmirror.com
ARG NPM_REGISTRY=https://registry.npmjs.org
RUN npm ci --registry=$NPM_REGISTRY || npm install --registry=$NPM_REGISTRY
COPY client ./client
RUN npm run build

# 运行阶段：只带运行时依赖 + 构建产物
FROM node:20-alpine

WORKDIR /app
ENV TZ=Asia/Shanghai

COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json
ARG NPM_REGISTRY=https://registry.npmjs.org
RUN npm ci --omit=dev --registry=$NPM_REGISTRY || npm install --omit=dev --registry=$NPM_REGISTRY

COPY server ./server
# 维护脚本（如 merge-libs.js）随镜像携带，供容器内 node 执行
COPY scripts ./scripts
# client/public 里的看板娘资源已由 vite 打进 dist，无需单独 COPY
COPY --from=build /app/client/dist ./client/dist

ENV PORT=5210 \
    DATA_DIR=/app/data

VOLUME /app/data
EXPOSE 5210

# 就绪探针：MySQL 连不上或上传目录不可写时标记 unhealthy
# （alpine 里没有 curl/wget，用 node 内置 fetch 代替）
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5210) + '/api/readyz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/index.js"]
