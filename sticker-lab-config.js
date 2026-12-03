export const ranges = {
  size: {label: '贴纸尺寸', min: 60, max: 150, step: 1, unit: '%', hint: '相对原版尺寸，保持贴纸比例。'},
  rotate: {label: '旋转角度', min: -180, max: 180, step: 1, unit: '\u00b0', hint: '当前表面上的旋转角度。'},
  direction: {label: '揭起方向', min: 0, max: 360, step: 1, unit: '\u00b0', hint: '关闭“跟随指针”后，使用此固定揭起方向。0° 为右侧。'},
  hoverPeel: {label: '悬停揭起', min: 0, max: 65, step: 1, unit: '%', hint: '悬停揭起强度，25% 对应原型 0.09 场景单位折线深度；可用“悬停”预览。'},
  pressPeel: {label: '按压揭起', min: 0, max: 75, step: 1, unit: '%', hint: '按住未移动时的揭起强度，不是贴纸面积比例；可用“按压”预览。'},
  curlRadius: {label: '卷曲半径', min: 2, max: 32, step: 1, unit: 'px', hint: '卷曲半径，越小折弯越紧。100 设计像素 = 1 个场景单位。'},
  lighting: {label: '光照强度', min: 0, max: 1, step: .05, unit: '', hint: '当前贴纸的漫反射和高光强度，不改变场景其他物体。'},
  shadow: {label: '阴影强度', min: 0, max: 1, step: .05, unit: '', hint: '当前贴纸的投影和卷曲自阴影强度。'},
  swing: {label: '摆动幅度', min: 0, max: 2, step: .05, unit: '', hint: '拖动速度引起的倾斜、摆动和纸面弯曲。'},
  friction: {label: '拖动阻尼', min: 0, max: 1, step: .05, unit: '', hint: '拖动阻尼：越大跟随越沉稳、速度衰减越快。'},
  bounce: {label: '落地回弹', min: 0, max: 1, step: .05, unit: '', hint: '落到电脑上时，压平前的回弹高度。'}
};
export const presets = {
  original: {name: '原版效果', hoverPeel: 25, pressPeel: 40, curlRadius: 7, lighting: .5, shadow: .6, swing: 1, friction: .5, bounce: .35, finish: 'gloss', backColor: '#e9e3d3', followPointer: true, draggable: true, intro: true, direction: 0},
  soft: {name: '柔软纸张', hoverPeel: 16, pressPeel: 28, curlRadius: 18, lighting: .35, shadow: .4, swing: .5, friction: .8, bounce: .1, finish: 'matte', backColor: '#eeeae2', followPointer: true, draggable: true, intro: true, direction: 0},
  playful: {name: '灵动镭射', hoverPeel: 45, pressPeel: 65, curlRadius: 5, lighting: .7, shadow: .75, swing: 1.65, friction: .25, bounce: .75, finish: 'holo', backColor: '#d4d4d8', followPointer: true, draggable: true, intro: true, direction: 0}
};
export const finishes = {gloss: '高光', matte: '磨砂', holo: '镭射'};
export const stickerNames = {label: '稍后再改', tag: '即刻交付', icon: '螺旋', banner: '审核通过', dot: '很棒'};
export function defaultSettings(definition) {
  return {...presets.original, size: 100, rotate: Math.round(definition.home.r * 180 / Math.PI), preset: 'original'};
}
export function sanitizeSettings(value, fallback) {
  const result = {...fallback};
  if (!value || typeof value !== 'object') return result;
  for (const [key, range] of Object.entries(ranges)) {
    if (typeof value[key] !== 'number' || !Number.isFinite(value[key])) continue;
    const clamped = Math.max(range.min, Math.min(range.max, value[key]));
    result[key] = Number((Math.round(clamped / range.step) * range.step).toFixed(2));
  }
  for (const key of ['followPointer', 'draggable', 'intro']) if (typeof value[key] === 'boolean') result[key] = value[key];
  if (Object.hasOwn(finishes, value.finish)) result.finish = value.finish;
  if (typeof value.backColor === 'string' && /^#[0-9a-f]{6}$/i.test(value.backColor)) result.backColor = value.backColor;
  result.preset = Object.hasOwn(presets, value.preset) ? value.preset : 'custom';
  delete result.name;
  return result;
}
