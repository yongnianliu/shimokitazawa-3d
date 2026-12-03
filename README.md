# 下北沢・黄昏 3D（Shimokitazawa Anime Sunset 3D）

二次元动漫风黄昏日本街区 3D 原型（方案 1：Web 3D + GitHub Pages 手机实时漫游，并预留向 Mac mini M4 Blender / Houdini 迁移的统一地理数据结构）。

## 特性

- **260m × 260m 核心街区 + 500m 远景天际线**：内置下北泽核心路网（南口商店街、下北线路街、一番街、すずなり通り、路地裏小巷、京王井之头线高架桥与行驶电车），秒开预览。
- **二次元动漫风黄昏渲染**：
  - 自定义 GLSL 动漫黄昏天穹与逆光积云着色器
  - 4 阶卡通着色（Cel/Toon）+ 建筑墨线描边（可实时开关对比）
  - 程序化日式建筑立面（奶油瓷砖 / 复古灰泥 / 水泥玻璃 / 昭和木纹 / 红砖）+ 暖光发光窗户 + 1F 店铺橱窗、遮阳棚、日式竖排招牌、空调外机
  - 街道氛围：电线杆与下垂电线、发光自动贩卖机、路灯暖光晕、风格化行道树、飞鸟与黄昏光尘
- **三种黄昏时段**：`黄昏 17:15` · `逢魔 17:50` · `蓝调 18:30`
- **手机端优先交互**：
  - 4 个一键机位：`全景鸟瞰` / `南口商店街` / `高架铁道` / `路地裏`
  - 支持 **环绕观察** 与 **街头漫游**（手机左下虚拟摇杆移动 + 滑屏转向；电脑支持 `WASD`）
- **实时 OSM 拉取**：设置面板内可一键从手机浏览器实时拉取 OpenStreetMap 真实街区（下北泽 / 涩谷中心街 / 歌舞伎町 / 神保町），并支持导出 JSON。

## 向阶段 2（Mac mini M4）过渡

数据层、生成层与渲染层解耦，共用同一份 `data/*.json` 结构：

```bash
# 1. 在 Mac mini M4 上拉取任意日本街区真实 OSM 数据
python3 scripts/fetch_osm.py --preset shimokitazawa --out data/shimokitazawa.json

# 2. 一键导入 Blender（并可导出轻量化 .glb 回传 GitHub Pages 手机预览）
blender --background --python scripts/blender_import.py -- data/shimokitazawa.json out/district.glb
```

## 本地运行

```bash
python3 -m http.server 8000
# 浏览器打开 http://localhost:8000
```
