import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@agent/shared"],

  // 生产环境配置
  ...(process.env.NODE_ENV === "production" && {
    output: "standalone",
    distDir: ".next",
  }),

  // 图片优化配置
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**",
      },
    ],
  },

  // 重写规则（可选）
  async rewrites() {
    return [
      // 如果有需要，可以添加 API 路径重写
    ];
  },

  // 响应头配置
  async headers() {
    return [
      {
        source: "/api/:path*",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "X-XSS-Protection",
            value: "1; mode=block",
          },
        ],
      },
    ];
  },

  // 实验性功能
  experimental: {
    // 启用 Server Actions
    serverActions: {
      bodySizeLimit: "2mb",
    },
  },

  // 日志配置
  logging: {
    fetches: {
      fullUrl: true,
    },
  },
};

export default nextConfig;
