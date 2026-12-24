#!/usr/bin/env node
import { spawnSync } from 'node:child_process'

// Build the site with Cloudflare's public, always-pass Turnstile test site key.
const result = spawnSync('yarn', ['docs:build'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: {
    ...process.env,
    TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
  },
})

if (result.error) {
  console.error(result.error.message)
  process.exit(1)
}
process.exit(result.status ?? 1)
