// 以源码中的 #region 标题为稳定标识。只翻译下拉菜单，不改写展示和复制的源码。
export const sections = {
  标牌随镜头调整朝向与大小: 'Orient and scale markers for the camera',
  排除被建筑遮挡的点击: 'Ignore clicks on occluded markers',
  跟拍移动目标: 'Follow a moving target',
  地标拾取: 'Pick a marker with a ray',
  按时间轴定位动画: 'Seek to a point on the timeline',
  '读取 KHR_materials_variants 材质映射': 'Read KHR_materials_variants mappings',
  视图绑定与相机适配: 'Bind a view and fit the camera',
  切换灯光预设: 'Apply a lighting preset',
  单窗与双窗布局: 'Lay out single and split views',
  同步旋转和缩放: 'Sync rotation and zoom',
  '在 EUI 面板内裁剪预览视图': 'Clip the preview to an EUI panel',
  绑定舞台视图: 'Bind the stage view',
  '将 EUI 控制台挂到 Three.js 场景': 'Attach an EUI console to a Three.js scene',
  '在 EUI 面板内预览动作': 'Preview an animation in an EUI panel',
  区分屏幕点击与空间射线拾取: 'Handle screen clicks and 3D ray picking',
  从共享模型创建独立动画实例: 'Animate instances of a shared model independently',
  '使用 InstancedMesh 绘制螺栓和警示条': 'Draw bolts and stripes with InstancedMesh',
  增减模型实例: 'Add and remove model instances',
  更新滚动区域和卡片可见性: 'Update scrolling and card visibility',
  仅在视口可见时推进骨骼动画: 'Update skeletal animations only in visible views',
} as const

export type Section = keyof typeof sections
