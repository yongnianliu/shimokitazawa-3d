# 纯 Web 3D 风格化城市标杆技术方案（v1.0-web-benchmark）

本仓库沉淀了一套**零外部贴图、零外部模型、零外部音频、免构建、手机端可流畅漫游**的 Web 3D 电影级动漫城市管线。后续做快速原型、活动页、网页小游戏或轻量风格化预览时，可直接复用本方案。

---

## 1. 模块分层架构

```text
data/shimokitazawa.json   ← 统一街区地理 JSON（内置秒开 / OSM 实时拉取 / Blender 导出共用）
src/osmLoader.js          ← 浏览器直连 Overpass API，将真实 OSM 转为统一 JSON
src/pbrTextures.js        ← 程序化 PBR 贴图工厂（Albedo + Sobel Normal + Roughness + Emissive + 叶片/暖帘/遮阳棚）
src/animeMaterials.js     ← 核心着色器层（天空盒 / PMREM / 视差假室内 / 湿地5点模糊倒影 / 透光植被）
src/postFx.js             ← HalfFloat HDR 多级 Bloom + 12步体积光束(God Rays) + Blender AgX + 斜截平面反射
src/cityBuilder.js        ← 程序化城市构建 + InstancedMesh 批处理 + 4树种分枝植被 + 动态电车/行人 + 2D碰撞体
src/ambientAudio.js       ← Web Audio 零 MP3 环境音与随距离变化电车铁轨声
src/main.js               ← 相机机位 / 手机摇杆漫游 / 防穿墙碰撞 / 35·50·85mm 焦段 / GLB 实景加载桥接
```

---

## 2. 核心视觉技法清单（为什么不像“塑料网页 3D”）

1. **零图片 PBR 贴图套件 + `PMREMGenerator` 天空 IBL**
   - 墙面按砖缝/灰泥高度场算 Sobel 法线，墙面高粗糙度（`0.62~0.84`），玻璃窗低粗糙度（`0.06`）。
   - 将自定义 GLSL 黄昏天空盒实时烘焙为 `PMREM` 环境贴图，所有玻璃窗、金属和湿路面自然反射实时晚霞。
2. **解析光线求交「视差 3D 假室内（Interior Mapping）」**
   - 零额外三角形：垂直墙面直接由世界法线 `N` 构造正交基 `T = (N.z, 0, -N.x)`、`B = (0, 1, 0)`，在 `roughnessFactor < 0.16` 的玻璃像素上与 3D 房间盒求交，渲染天花板日式吊灯、地板、背墙书架与纵深 AO，正看透进立体房间、斜看按菲涅尔反射天空。
3. **非“矩形镜子”的自然雨后湿地倒影**
   - 半分辨率 `HalfFloatType` 平面反射缓冲 + Lengyel 斜截近裁剪面（避免地下穿帮）。
   - 域扭曲多尺度水洼噪声 + 道路横向 `aRoadEdge` 路沟 AO + **5 点粗糙度自适应模糊采样**（水洼内清澈微纹波 + 雨滴扩散同心圆涟漪；水洼外湿柏油呈颗粒柔光过渡；人行道方砖共用弱湿润高光）。
4. **HalfFloat HDR 多级 Bloom + 体积夕阳光束（God Rays）+ AgX 色调映射**
   - 提取亮度 `> 1.18` 的太阳、发光窗、电车窗、灯箱与提灯进行双轮分离高斯模糊。
   - 沿屏幕太阳位置做 12 步径向散射，楼缝与电线杆间自然透出丁达尔光束。
   - **关键坑点已规避**：Blender/Saltline 的 `agxCurve` 输出本身已在 sRGB 显示空间，合成末尾**绝不能再做二次 `pow(1/2.2)`**，否则暗部会发灰发白；同时开启自定义 AgX 时需设 `renderer.toneMapping = THREE.NoToneMapping` 避免双重色调映射。
5. **多树种程序化植被 + `InstancedMesh` 批处理**
   - 4 种东京常见树种（榉树/常绿樟树/银杏/秋枫）+ 26% 株立ち多干庭木，每棵树独立生成弯曲树干与 3~5 条伸展分枝。
   - 阔叶 + 细碎叶双透明叶片卡贴图 + 球形外法线（Normal Transfer）+ `InstancedMesh.setColorAt()` 逐实例色阶梯度 + GPU 微风摇曳 + 夕阳逆光透射。
   - 全场景数百件街头物件（电线杆、横担、阳台、提灯、自行车、盆栽、树木、接触阴影）压进约 20 组 `InstancedMesh`，手机端保持流畅。

---

## 3. 统一地理数据 Schema（`data/*.json`）

后续切换任意新城市/街区，只需输出以下 JSON 即可零改代码直接渲染：

```json
{
  "meta": { "name": "東京・下北沢", "lat": 35.6616, "lon": 139.6682, "coreRadius": 130 },
  "roads": [{ "id": "r1", "kind": "shopping|main|street|alley|promenade", "width": 6.6, "points": [[x, z], ...] }],
  "railways": [{ "id": "rail1", "elevated": true, "height": 6.4, "width": 7.6, "points": [[x, z], ...] }],
  "plazas": [{ "id": "p1", "polygon": [[x, z], ...] }],
  "buildings": [{ "id": "b1", "polygon": [[x, z], ...], "height": 10.5, "levels": 3, "roof": "flat|gable", "style": "cream_tile", "shop": true, "sign": "珈琲", "zone": "core|skyline", "facing": 0.0 }],
  "trees": [{ "x": 10.0, "z": 12.0, "scale": 1.1 }]
}
```

---

## 4. 踩坑备忘（给未来复用）

- **GLSL ES 3.0 保留字**：`active`、`output`、`input`、`filter` 不可用作片元着色器变量名。
- **相机补间计时**：补间动画必须用真实墙钟时间 `performance.now()`，不要累加截断后的 `dt`，否则低帧率设备上补间会变慢数倍。
- **道路法线/斜撑欧拉角**：带俯仰倾斜的实例化挂件（如遮阳棚斜撑）需显式设置 `rotation.order = 'YXZ'` 先绕竖轴对齐墙面再做局部倾角。
