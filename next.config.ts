import type { NextConfig } from "next";

const config: NextConfig = {
  output: "standalone",
  // next dev가 레포에 AGENTS.md를 만들지 않게 한다. 두 설정이 서로 다른 부분을 쓴다.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // standalone 결과에서 sharp의 보조 파일이 빠지지 않게 한다.
  outputFileTracingIncludes: { "/*": ["./node_modules/@img/**/*"] },
  // 그림을 줄여 주는 주소(/_next/image)를 닫는다. 쓰지 않는데 누구나 부를 수 있고, 줄인 사진은 글을 지워도 남는다.
  images: { unoptimized: true },
  poweredByHeader: false,
  // 예전 블로그 주소. 북마크와 이미 보낸 링크가 있을 수 있다.
  async redirects() {
    return [
      { source: "/blog", destination: "/", permanent: true },
      { source: "/blog/:slug", destination: "/?board=:slug", permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          // 다른 사이트가 우리 화면을 자기 화면 안에 띄우지 못하게 한다. 우리 화면 안의 유튜브와는 상관없다.
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
};

export default config;
