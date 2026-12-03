# 阶段 2：迁移到 Mac mini M4（Blender + PLATEAU 真实 LOD2 工作流）

本仓库已打通 **Mac mini M4 本地精细制作 → GitHub Pages 手机实时漫游预览** 闭环：你在 Mac 上用 Blender / Houdini / PLATEAU 做真实高精度模型，导出轻量化 `.glb` 推送到仓库，**手机打开同一个网页链接即可直接在现有的黄昏天空 + HDR AgX + 太阳光束管线里漫游验收**。

---

## 1. 在 Mac mini M4 上拉取仓库

```bash
git clone https://github.com/yongnianliu/shimokitazawa-3d.git
cd shimokitazawa-3d
```

推荐在 Mac mini M4 上安装（均原生支持 Apple Silicon）：
- **Blender 4.2+**：[blender.org](https://www.blender.org/)（命令行别名可加入 `~/.zshrc`：`alias blender="/Applications/Blender.app/Contents/MacOS/Blender"`）
- （可选）**Houdini Apprentice / Indie**（若需大规模程序化立面规则）

---

## 2. 获取真实日本下北泽地理数据（二选一或组合）

### 方式 A：一键拉取真实 OpenStreetMap（最快，10 秒）
```bash
python3 scripts/fetch_osm.py --preset shimokitazawa --radius 220 --out data/shimokitazawa_osm.json
```
然后导入 Blender 生成可编辑的白模底图（自动按 `Buildings_Core` / `Buildings_Skyline` 分集合）：
```bash
blender --background --python scripts/blender_import.py -- data/shimokitazawa_osm.json assets/district.glb
```

### 方式 B：接入日本国土交通省 PLATEAU 真实 LOD2 模型（还原度最高，推荐）
1. 打开 **G空间情報センター（PLATEAU 世田谷区 3D都市モデル）**，搜索 `13112_setagaya-ku` 下载 **FBX 或 OBJ（LOD2 建筑 + 道路）**（下北泽位于世田谷区北沢 2 丁目，3 次网格代码约 `53393593` / `53393583`）。
2. 在 Blender 中导入对应网格的 `bldg`（LOD2 建筑，自带真实屋顶坡度与凹凸轮廓）和 `tran`（道路）。
3. 以**下北沢駅（35.6616, 139.6682）**为中心，裁出 **`250m × 250m` 核心区** + 外围 **`250m` 远景剪影圈**，并将中心平移到原点 `(0, 0, 0)`、地面贴齐 `Z = 0`。
4. 在 Blender 里对核心区建筑做：
   - 替换模块化高精度立面/阳台/空调外机/招牌资产，重点精修 2~3 个转角地标（下北沢駅南口、本多劇場、转角古着店）；
   - 烘焙 **Ambient Occlusion（AO）贴图** 或光照贴图（手机端几乎零开销即可获得极真实立体阴影！）；
   - 导出设置：**glTF 2.0 (`.glb`) → 勾选 Draco 网格压缩 + WebP 贴图压缩**，输出到 `assets/district.glb`（建议控制在 `5~18 MB` 以内保证手机秒开）。

---

## 3. 一键同步到手机端预览

导出 `assets/district.glb` 后，在 Mac mini M4 终端执行：

```bash
./scripts/sync_preview.sh "Mac M4: 更新下北泽 PLATEAU LOD2 场景"
```

等待约 20~30 秒 GitHub Pages 自动部署完成后，在手机浏览器打开：
- **直接预览 Blender 导出的实景 GLB**：
  `https://yongnianliu.github.io/shimokitazawa-3d/?glb=./assets/district.glb`
- **或在默认网页中切换对比**：
  打开 `https://yongnianliu.github.io/shimokitazawa-3d/` → 右上角 **「设置」** → 点击 **「加载 Blender GLB（assets/district.glb）」** 或 **「选择本地 .glb 预览」**，即可随时和 `v1.0-web-benchmark` 纯 Web 标杆版做同屏 A/B 对比！

---

## 4. 两种方案的适用分工

| 场景需求 | 推荐方案 | 优点 |
| --- | --- | --- |
| 快速验证构图、玩法原型、网页小游戏、随时手机改代码 | **纯 Web 程序化方案**（`v1.0-web-benchmark`） | 0 外部素材、秒开、云端直接改完推上线 |
| 高度还原真实街区轮廓/屋顶、精细烘焙光影、游戏正式场景资产 | **Mac mini M4 Blender + PLATEAU LOD2 方案** | 真实楔形地皮与复杂屋顶、可烘焙 AO/GI、可导入 Unity/UE5/Godot 或导出 `.glb` 手机预览 |
