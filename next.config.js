/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  agentRules: false, // không để `next dev` tự sinh AGENTS.md — luật cho agent nằm ở CLAUDE.md
  experimental: { agentUpgrade: false },
};
module.exports = nextConfig;
