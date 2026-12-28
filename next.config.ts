import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // Auth URLs can contain callback codes and invitation tokens.
  logging: {
    incomingRequests: {
      ignore: [/^\/(auth|invitations|login|register|resend-confirmation|reset-password)(?:[/?]|$)/],
    },
    serverFunctions: false,
  },
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
}

export default nextConfig
