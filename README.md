# 下北沢・黄昏 3D（Shimokitazawa Anime Sunset 3D）

二次元动漫风黄昏日本街区 3D 原型（方案 1：Web 3D + GitHub Pages 手机实时漫游，并预留向 Mac mini M4 Blender / Houdini 迁移的统一地理数据结构）。

## 特性（v2 · 电影级 PBR 动漫黄昏管线）

- **260m × 260m 核心街区 + 500m 远景天际线**：内置下北泽核心路网（南口商店街、下北线路街、一番街、すずなり通り、路地裏小巷、京王井之头线高架桥与行驶电车），秒开预览。
- **借鉴 Saltline 3A 网页渲染管线的 6 项核心升级**：
  1. **零图片 PBR 程序化贴图**：实时生成 `Albedo + Sobel NormalMap + RoughnessMap + EmissiveMap`（砖缝/灰泥微凹凸、窗台雨渍、高反光玻璃 vs 哑光墙面）。
  2. **PMREM 动态天空环境光反射（IBL）**：将黄昏天穹实时烘焙为环境贴图，让每扇玻璃窗、金属栏杆与电车车身真实反射夕阳晚霞。
  3. **`onBeforeCompile` 建筑接触 AO 与黄昏边缘光**：墙脚自动叠加地面接触环境光遮蔽（消除“塑料漂浮感”）+ 日照侧逆光轮廓。
  4. **雨后积水实时平面倒影（Planar Reflection + Wet Road Shader）**：基于世界坐标噪声生成水洼，压低粗糙度并采样实时镜面反射缓冲，把招牌、橱窗与电线杆倒映在雨后柏油路面上。
  5. **HalfFloat HDR 多级泛光（Bloom）+ Blender AgX 电影色调映射**：保留高饱和黄昏橘金层次，暖光橱窗、电车车窗、自动贩卖机与太阳光晕自然泛光。
  6. **`InstancedMesh` 批处理 + 零 MP3 Web Audio 环境音**：街灯、电线杆、空调外机、护栏、树木合并实例化渲染；纯代码合成黄昏晚风与随距离变化的电车铁轨声。
- **手机端单手交互 + 实时 OSM 拉取**：4 个一键打卡机位、3 种时段（`黄昏` / `逢魔` / `蓝调`）、手机虚拟摇杆漫游、设置面板可实时开关各项后期对比效果，并支持一键拉取真实 OSM 街区数据。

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
