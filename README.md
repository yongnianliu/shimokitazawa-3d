# 下北沢・黄昏 3D（Shimokitazawa Anime Sunset 3D）

二次元动漫风黄昏日本街区 3D 原型（方案 1：Web 3D + GitHub Pages 手机实时漫游，并预留向 Mac mini M4 Blender / Houdini 迁移的统一地理数据结构）。

## 特性（v4 · 纯 Web 电影级动漫黄昏标杆）

- **260m × 260m 核心街区 + 500m 远景天际线**：内置下北泽核心路网（南口商店街、下北线路街、一番街、すずなり通り、路地裏小巷、京王井之头线高架桥与行驶电车），秒开预览。
- **核心渲染与程序化管线**：
  1. **视差 3D 假室内（Interior Mapping Shader）**：不增加几何面数，在每扇建筑与商铺玻璃窗内实时光线求交渲染带天花板吊灯、墙面、地板与书架剪影的 3D 室内空间，转视角自带真实视差。
  2. **动漫风透光叶片树冠（Foliage Cards + Normal Transfer）**：替代圆球树，交叉水彩叶片贴图 + 球形平滑法线 + 夕阳逆光透射（Subsurface Backlight）+ GPU 微风摇曳。
  3. **体积夕阳光束（Volumetric God Rays）+ HalfFloat HDR Bloom + Blender AgX 色调映射**：从楼缝与电线杆间透出柔和的丁达尔黄昏光柱，保留电影级橘金与紫蓝暗部层次。
  4. **自然过渡雨后湿地 + 扩散雨滴涟漪 + 实时平面倒影**：域扭曲有机水洼 + 5 点粗糙度模糊倒影 + 立体路缘石与路沟 AO + 偶发雨滴同心圆涟漪。
  5. **零图片 PBR 贴图套件 + PMREM 动态天空 IBL + 地面接触 AO**：瓷砖/砖缝/灰泥法线凹凸、条纹做旧遮阳棚、随风飘动日式暖帘（のれん）、居酒屋提灯、自行车、立式菜单板与带吉他包/透明伞的漫步路人。
  6. **`InstancedMesh` 批处理 + 2D 防穿墙碰撞 + 电影焦段（35 / 50 / 85mm）+ 零 MP3 Web Audio 环境音**。
- **手机端单手交互 + 实时 OSM 拉取**：4 个一键打卡机位、3 种时段（`黄昏` / `逢魔` / `蓝调`）、设置面板可逐项实时开关对比效果，并支持一键拉取真实 OSM 街区数据。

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
