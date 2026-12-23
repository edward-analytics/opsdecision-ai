#!/usr/bin/env bash
set -e
if [ ! -f .env ]; then
  cp .env.example .env
fi
if [ -f /tmp/opsdecision-ai.pid ] && kill -0 "$(cat /tmp/opsdecision-ai.pid)" 2>/dev/null; then
  exit 0
fi
nohup npm start > /tmp/opsdecision-ai.log 2>&1 &
echo $! > /tmp/opsdecision-ai.pid
