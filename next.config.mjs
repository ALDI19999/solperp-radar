/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async headers() {
    const cors = [
      { key: "Access-Control-Allow-Origin", value: "*" },
      { key: "Access-Control-Allow-Methods", value: "GET, POST, OPTIONS" },
      {
        key: "Access-Control-Allow-Headers",
        value:
          "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
      },
      { key: "X-Action-Version", value: "2.4" },
      { key: "X-Blockchain-Ids", value: "devnet" },
    ];
    return [
      { source: "/actions.json", headers: cors },
      { source: "/api/actions/:path*", headers: cors },
    ];
  },
};

export default nextConfig;
