import {stickerDefinitions} from './sticker-art.js?v=1';
import {ranges, presets, finishes, stickerNames, defaultSettings, sanitizeSettings} from './sticker-lab-config.js?v=20261204-zh';

const $ = id => document.getElementById(id);
const storageKey = 'sticker.lab.settings.v1';
const embedded = window.parent !== window && new URLSearchParams(location.search).get('embedded') === '1';
let tabActive = !embedded;
let saved = {}, engine = null, version = 0, selectedId = stickerDefinitions[0].id, preview = 'none';
let storageAvailable = true, saveTimer = 0;
const inputs = new Map(), outputs = new Map(), downloads = new Map();
const controlRows = new Map();
const controlGroups = {
  selection: ['sticker', 'preset'],
  appearance: ['size', 'rotate', 'finish', 'backColor', 'lighting', 'shadow'],
  peel: ['hoverPeel', 'pressPeel', 'curlRadius', 'followPointer', 'direction'],
  motion: ['draggable', 'swing', 'friction', 'bounce', 'intro']
};
const actionIds = ['replay-scene', 'place-sticker', 'return-sticker', 'reset-sticker', 'export-settings'];
try {
  const record = JSON.parse(localStorage.getItem(storageKey) || '{}');
  if (record.version === 1 && record.stickers && typeof record.stickers === 'object') saved = record.stickers;
} catch { storageAvailable = false; }
saved = Object.fromEntries(stickerDefinitions.map(def => [def.id, sanitizeSettings(saved[def.id], defaultSettings(def))]));
const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
function control(key, text, kind = '') {
  const row = make('div', `lab-control ${kind}`);
  const label = make('label', '', text); label.htmlFor = `lab-${key}`;
  row.append(label); controlRows.set(key, row); return row;
}
function format(key, value) {
  const range = ranges[key]; return `${Number(value).toFixed(range.step < 1 ? 2 : 0)}${range.unit}`;
}
function sync(values = saved[selectedId]) {
  for (const [key, input] of inputs) {
    if (input.type === 'checkbox') input.checked = values[key];
    else input.value = key === 'sticker' ? selectedId : values[key];
    if (outputs.has(key)) {
      outputs.get(key).value = format(key, values[key]);
      input.setAttribute('aria-valuetext', format(key, values[key]));
      input.parentElement.style.setProperty('--fill', `${(values[key] - ranges[key].min) / (ranges[key].max - ranges[key].min) * 100}%`);
    }
  }
  inputs.get('direction').disabled = values.followPointer;
  $('back-color-text').value = values.backColor;
  $('back-color-text').removeAttribute('aria-invalid');
  const definition = stickerDefinitions.find(item => item.id === selectedId);
  $('selection-caption').textContent = `${stickerNames[definition.id]} · 参数仅作用于当前贴纸`;
}
function persist() {
  clearTimeout(saveTimer);
  try {
    localStorage.setItem(storageKey, JSON.stringify({version: 1, stickers: saved}));
    storageAvailable = true;
  } catch {
    storageAvailable = false;
    $('settings-status').textContent = '浏览器存储不可用，参数仍然生效；可导出 JSON 保留。';
  }
}
function change(key, value) {
  if (!engine) return;
  const def = stickerDefinitions.find(item => item.id === selectedId);
  saved[selectedId] = sanitizeSettings({...saved[selectedId], [key]: value, preset: 'custom'}, defaultSettings(def));
  engine.update(saved[selectedId]); sync();
  if (storageAvailable) $('settings-status').textContent = '参数已实时应用，自动保存在本机。';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, 180);
}
function selectControl(key, label, options, callback) {
  const row = control(key, label), input = make('select');
  input.id = `lab-${key}`;
  for (const [value, text] of Object.entries(options)) {
    const option = make('option', '', text); option.value = value; input.append(option);
  }
  input.addEventListener('change', () => callback(input.value));
  row.append(input); inputs.set(key, input);
}
selectControl('preset', '效果预设', {...Object.fromEntries(Object.entries(presets).map(([id, p]) => [id, p.name])), custom: '自定义'}, value => {
  if (!engine || value === 'custom') return;
  const def = stickerDefinitions.find(item => item.id === selectedId);
  saved[selectedId] = sanitizeSettings({...saved[selectedId], ...presets[value], preset: value}, defaultSettings(def));
  engine.update(saved[selectedId]); sync(); persist();
  $('settings-status').textContent = `${presets[value].name} 已应用；保留当前尺寸和旋转。`;
});
selectControl('sticker', '贴纸图案', stickerNames, id => engine?.select(id));
selectControl('finish', '表面材质', finishes, value => change('finish', value));
{
  const row = control('backColor', '背面颜色', 'lab-color');
  const color = make('input'); color.type = 'color'; color.id = 'lab-backColor';
  color.addEventListener('input', () => change('backColor', color.value)); inputs.set('backColor', color);
  const text = make('input'); text.type = 'text'; text.id = 'back-color-text';
  text.maxLength = 7; text.spellcheck = false; text.setAttribute('aria-label', '背面颜色，六位十六进制色值');
  text.addEventListener('change', () => {
    if (/^#[0-9a-f]{6}$/i.test(text.value.trim())) change('backColor', text.value.trim());
    else {
      text.setAttribute('aria-invalid', 'true');
      $('settings-status').textContent = '请输入完整色值，例如 #e9e3d3。当前颜色未改变。';
    }
  });
  row.append(color, text);
}
for (const [key, range] of Object.entries(ranges)) {
  const row = control(key, range.label, 'lab-range'); row.title = range.hint;
  const input = make('input'); input.id = `lab-${key}`; input.type = 'range';
  input.min = range.min; input.max = range.max; input.step = range.step;
  const help = make('span', 'sr-only', range.hint); help.id = `hint-${key}`;
  input.setAttribute('aria-describedby', help.id);
  const output = make('output'); output.htmlFor = input.id;
  input.addEventListener('input', () => change(key, Number(input.value)));
  row.append(input, output, help); inputs.set(key, input); outputs.set(key, output);
}
for (const [key, label, hint] of [
  ['followPointer', '跟随指针', '使用鼠标抓取位置决定揭起方向；关闭后使用方向滑杆。'],
  ['draggable', '允许拖动', '允许指针揭下和拖动。关闭后仍可预览及使用贴到电脑按钮。'],
  ['intro', '入场动画', '进入页面或点击右上角重新摆放时播放一次翘边；减少动态模式不播放。']
]) {
  const row = control(key, label, 'lab-toggle'); row.title = hint;
  const input = make('input'); input.id = `lab-${key}`; input.type = 'checkbox'; input.setAttribute('role', 'switch');
  const help = make('span', 'sr-only', hint); help.id = `hint-${key}`; input.setAttribute('aria-describedby', help.id);
  input.addEventListener('change', () => change(key, input.checked));
  row.append(input, help); inputs.set(key, input);
}
// DOM order follows the visual groups, so keyboard navigation does too.
for (const [group, keys] of Object.entries(controlGroups)) {
  $(`controls-${group}`).append(...keys.map(key => controlRows.get(key)));
}
document.querySelectorAll('.lab-group-toggle').forEach(button => button.addEventListener('click', () => {
  const content = $(button.getAttribute('aria-controls'));
  const expanded = button.getAttribute('aria-expanded') === 'true';
  if (expanded && content.contains(document.activeElement)) button.focus({preventScroll: true});
  button.setAttribute('aria-expanded', String(!expanded));
  button.querySelector('.lab-group-action').textContent = expanded ? '展开' : '收起';
  content.hidden = expanded;
}));
const panelHeading = document.querySelector('.lab-panel-heading');
// Wrapped captions and narrow layouts change the space needed above keyboard focus.
const headingObserver = new ResizeObserver(() => {
  document.querySelector('.lab').style.setProperty('--lab-heading-height', `${Math.ceil(panelHeading.getBoundingClientRect().height)}px`);
});
headingObserver.observe(panelHeading);
sync();
function previewState(mode) {
  preview = mode;
  document.querySelectorAll('[data-preview]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.preview === mode)));
}
document.querySelectorAll('[data-preview]').forEach(button => button.addEventListener('click', () => {
  previewState(button.dataset.preview); engine?.preview(preview);
}));
const states = {stuck: '已贴合', hold: '按住预览', peel: '正在揭起', drag: '拖动中', fly: '正在放置', press: '压平中'};
function onState({id, state, surface}) {
  const def = stickerDefinitions.find(d => d.id === id);
  $('scene-status').textContent = `${stickerNames[def.id]} / ${states[state]}`;
  $('lab-canvas').dataset.state = state;
  $('lab-canvas').dataset.surface = surface;
  if (state === 'hold') previewState('none');
  const busy = state !== 'stuck';
  $('place-sticker').disabled = busy;
  $('return-sticker').disabled = busy || surface === 'sheet';
  if (state === 'stuck' && engine) {
    saved = engine.settings(); sync(); persist();
  }
}
function ready(enabled) {
  $('lab-controls').disabled = !enabled;
  $('lab-canvas').inert = !enabled;
  actionIds.forEach(id => { $(id).disabled = !enabled; });
  document.querySelectorAll('[data-preview]').forEach(button => { button.disabled = !enabled; });
}
function showError(message) {
  ready(false); $('lab-loading').hidden = false;
  $('loading-message').textContent = message; $('retry-scene').hidden = false;
}
async function boot() {
  const ticket = ++version;
  ready(false); $('lab-loading').hidden = false; $('retry-scene').hidden = true;
  $('loading-message').textContent = '正在准备电脑和贴纸…';
  if (engine) { saved = engine.settings(); engine.dispose(); engine = null; }
  const oldCanvas = $('lab-canvas'), canvas = oldCanvas.cloneNode(false); oldCanvas.replaceWith(canvas);
  let fontTimer;
  try {
    await Promise.race([
      Promise.all(['40px "Archivo Black"', 'italic 40px "Instrument Serif"', '600 40px Inter'].map(font => document.fonts.load(font))).catch(() => {}),
      new Promise(resolve => { fontTimer = setTimeout(resolve, 2000); })
    ]);
    clearTimeout(fontTimer);
    const {createStickerLab} = await import(`./sticker-lab-scene.js?v=20261204-tabs&attempt=${ticket}`);
    if (ticket !== version) return;
    engine = createStickerLab({
      canvas, settings: saved, onState, onPreview: previewState,
      onSelect(id, values) { selectedId = id; saved[id] = values; sync(); },
      onError: showError
    });
    ready(true); engine.select(selectedId);
    if (preview !== 'none') engine.preview(preview);
    engine.setVisible(tabActive);
    $('lab-loading').hidden = true;
    $('return-sticker').disabled = true;
    if (!storageAvailable) $('settings-status').textContent = '存储不可用，参数仍可实时调节并导出。';
    window.__stickerLab = {get scene() { return engine?.debug; }, settings: () => engine?.settings()};
  } catch (error) {
    clearTimeout(fontTimer);
    if (ticket !== version) return;
    console.error('Sticker Lab:', error);
    showError('无法加载 3D 场景。请检查网络或浏览器 WebGL 支持，然后重试。');
  }
}
$('retry-scene').addEventListener('click', boot);
$('place-sticker').addEventListener('click', () => { previewState('none'); engine?.preview('none'); engine?.place(); });
$('return-sticker').addEventListener('click', () => { previewState('none'); engine?.preview('none'); engine?.home(); });
$('replay-scene').addEventListener('click', () => {
  previewState('none'); engine?.resetPositions();
  $('settings-status').textContent = '全部贴纸已重新摆放，保留每张调试参数。';
});
$('reset-sticker').addEventListener('click', () => {
  const def = stickerDefinitions.find(d => d.id === selectedId);
  saved[selectedId] = sanitizeSettings(defaultSettings(def), defaultSettings(def));
  engine.update(saved[selectedId]); engine.home(); sync(); persist();
  $('settings-status').textContent = `${stickerNames[def.id]} 已恢复原版参数并放回纸板。`;
});
$('export-settings').addEventListener('click', () => {
  saved = engine.settings(); persist();
  const content = {version: 1, selected: selectedId, units: {size: 'percent of original', curlRadius: '100 design px per scene unit', rotate: 'surface-local degrees'}, stickers: saved};
  const url = URL.createObjectURL(new Blob([JSON.stringify(content, null, 2)], {type: 'application/json'}));
  const link = make('a'); link.href = url; link.download = 'sticker-lab-settings.json';
  document.body.append(link); link.click(); link.remove();
  const timer = setTimeout(() => { URL.revokeObjectURL(url); downloads.delete(url); }, 10000);
  downloads.set(url, timer);
  $('settings-status').textContent = '已导出五张贴纸的 JSON 参数。';
});
window.addEventListener('pagehide', () => {
  version++; clearTimeout(saveTimer); headingObserver.disconnect();
  if (engine) { saved = engine.settings(); persist(); engine.dispose(); engine = null; }
  for (const [url, timer] of downloads) { clearTimeout(timer); URL.revokeObjectURL(url); }
  downloads.clear();
});
window.addEventListener('pageshow', e => {
  if (e.persisted) { headingObserver.observe(panelHeading); boot(); }
});
if (embedded) {
  window.addEventListener('message', event => {
    if (event.source !== window.parent || event.origin !== location.origin || event.data?.type !== 'sticker:lab-visibility') return;
    tabActive = event.data.active === true;
    engine?.setVisible(tabActive);
    if (!tabActive) persist();
  });
  document.querySelector('.lab-note a').addEventListener('click', event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    window.parent.postMessage({type: 'sticker:open-photo'}, location.origin);
  });
  window.parent.postMessage({type: 'sticker:lab-ready'}, location.origin);
}
boot();
