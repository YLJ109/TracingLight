import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  ...(process.env.TL_DESKTOP_BUILD_DIR ? {distDir:process.env.TL_DESKTOP_BUILD_DIR} : {}),
  // 项目头像走同源 /uploads（<img>），B 站视频走 iframe，均不经过 next/image。
  // 为避免把 Next 图片层当成开放代理被滥用，白名单收紧到 B 站图片/视频 CDN 域名；
  // 如需新增外部图片源，请在此显式登记，不要退回 hostname:'*'。
  async redirects() {
    return [{ source: '/assistant/:path*', destination: '/', permanent: false }];
  },
  async rewrites() {
    return {
      beforeFiles: [{
        // Legacy assignments had no category. Only categorized public uploads are served.
        source: '/uploads/:legacy',
        destination: '/api/assignment-attachments/:legacy',
      }],
      afterFiles: [],
      fallback: [],
    };
  },
  webpack(config, { dev }) {
    // 生产构建仅保留部署产物，开发仍使用热更新缓存。
    if (!dev) config.cache = false;
    return config;
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '**.hdslb.com', pathname: '/**' },
      { protocol: 'https', hostname: '**.bilibili.com', pathname: '/**' },
    ],
  },
  // 生产构建时保持 Node 原生加载，避免 webpack/turbopack 尝试打包原生模块（pdf-parse 依赖 fs）
  serverExternalPackages: ['pdf-parse', 'better-sqlite3', 'sql.js'],
  outputFileTracingIncludes: { '/api/**/*': ['./node_modules/sql.js/dist/sql-wasm.wasm'] },
};

export default nextConfig;
