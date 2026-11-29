#!/bin/sh
# 启动 Toonflow（用仓库自带的 bun 1.4.5，不动系统 bun）
set -e
cd "$(dirname "$0")"
if [ ! -x .bin/bun ]; then
  echo "缺少 .bin/bun（bun 1.4.5）。重装：npm pack @oven/bun-darwin-aarch64@1.4.5 后解压到 .bin/" >&2
  exit 1
fi
exec ./.bin/bun run start:server
