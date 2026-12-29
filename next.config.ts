import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  // standalone 결과에서 sharp의 보조 파일이 빠지지 않게 한다.
  outputFileTracingIncludes: { "/*": ["./node_modules/@img/**/*"] },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default config;
