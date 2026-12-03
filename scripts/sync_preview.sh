#!/usr/bin/env bash
# Mac mini M4 one-command preview sync -> GitHub Pages mobile viewer
# Usage: ./scripts/sync_preview.sh "commit message"
set -euo pipefail

GLB_PATH="assets/district.glb"
MSG="${1:-Update Blender district.glb preview}"

if [ ! -f "$GLB_PATH" ]; then
  echo "未找到 $GLB_PATH，请先在 Blender 中导出 Draco 压缩的 .glb 到 assets/district.glb"
  exit 1
fi

SIZE_MB=$(du -m "$GLB_PATH" | awk '{print $1}')
echo "检测到 $GLB_PATH（约 ${SIZE_MB} MB）"
if [ "$SIZE_MB" -gt 25 ]; then
  echo "提示：文件大于 25 MB，建议在 Blender 导出时勾选 Draco 压缩与 WebP 贴图以提升手机加载速度。"
fi

git add "$GLB_PATH"
git commit -m "$MSG"
git push origin main

echo ""
echo "已推送！约 20~30 秒后在手机打开："
echo "  https://yongnianliu.github.io/shimokitazawa-3d/?glb=./assets/district.glb"
