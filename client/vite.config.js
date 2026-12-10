import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const BACKEND = process.env.BACKEND_URL || 'http://localhost:5210';

export default defineConfig({
  plugins: [react()],
  // 开发时前端独立跑 5173，API 与图片代理到后端 5210
  server: {
    port: 5173,
    proxy: {
      '/api': { target: BACKEND, changeOrigin: true },
      '/uploads': { target: BACKEND, changeOrigin: true },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // 按依赖层次拆包：react → rc 基础件 → antd 本体 → 条码库 → 业务代码
        // 层级间只单向依赖（上层引下层），避免 chunk 循环初始化
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('jsbarcode')) return 'jsbarcode';
          // react 全家（react-is 归入此类，防止与 antd chunk 成环）
          if (/[\\/]node_modules[\\/](react|react-dom|react-is|scheduler)[\\/]/.test(id)) return 'react-vendor';
          // antd 本体单独一层（它依赖下面的 rc 层）
          if (/[\\/]node_modules[\\/]antd[\\/]/.test(id)) return 'antd';
          // 其余全部兜底到 rc 层（@rc-component/*、@ant-design/*、dayjs 等），
          // 避免漏网依赖跨 chunk 成环
          return 'antd-rc';
        },
      },
    },
  },
});
