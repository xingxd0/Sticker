const tabs = [...document.querySelectorAll('.workspace-tabs [role="tab"]')];
const photoPanel = document.getElementById('photo-panel');
const labPanel = document.getElementById('parameters-panel');
const frame = document.getElementById('parameters-frame');
const loading = document.getElementById('parameters-loading');
const loadingMessage = document.getElementById('parameters-loading-message');
const retry = document.getElementById('retry-parameters');
const header = document.querySelector('.workspace-header');
let active = null, photoScroll = 0, loadingTimer = 0, attempt = 0;
const route = () => location.hash === '#parameters' ? 'parameters' : 'photo';

function notifyLab() {
  if (frame.hasAttribute('src')) {
    frame.contentWindow?.postMessage({type: 'sticker:lab-visibility', active: active === 'parameters' && !document.hidden}, location.origin);
  }
}
function loadLab() {
  clearTimeout(loadingTimer);
  loading.hidden = false; retry.hidden = true;
  loadingMessage.textContent = '正在打开参数调试…';
  labPanel.setAttribute('aria-busy', 'true');
  frame.inert = true;
  frame.src = `./sticker-lab.html?v=20261204-tabs&embedded=1&attempt=${++attempt}`;
  loadingTimer = setTimeout(() => {
    loadingMessage.textContent = '调试页暂未加载完成，请检查网络后重试。';
    retry.hidden = false;
    labPanel.removeAttribute('aria-busy');
  }, 20000);
}
function activate(tab, {history = false, focus = false} = {}) {
  if (!['photo', 'parameters'].includes(tab)) return;
  const changed = active !== tab;
  const focusWasInPanel = (active === 'photo' ? photoPanel : labPanel).contains(document.activeElement);
  if (changed && active === 'photo') photoScroll = scrollY;
  active = tab;
  if (history && location.hash !== `#${tab}`) window.history.pushState(null, '', `#${tab}`);
  document.body.dataset.workspaceTab = tab;
  document.title = tab === 'photo' ? 'Sticker / 拍立得' : 'Sticker / 参数调试';
  photoPanel.hidden = photoPanel.inert = tab !== 'photo';
  labPanel.hidden = labPanel.inert = tab !== 'parameters';
  for (const button of tabs) {
    const selected = button.dataset.tab === tab;
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
  }
  if (tab === 'parameters' && !frame.hasAttribute('src')) loadLab();
  // Keep the photo DOM and lab frame mounted so switching never discards in-memory work.
  window.dispatchEvent(new CustomEvent('sticker:photo-visibility', {detail: {active: tab === 'photo'}}));
  notifyLab();
  if (changed) window.scrollTo({top: tab === 'photo' ? photoScroll : 0, behavior: 'instant'});
  if (focus || (changed && focusWasInPanel)) tabs.find(button => button.dataset.tab === tab).focus({preventScroll: true});
}
for (const button of tabs) {
  button.addEventListener('click', () => activate(button.dataset.tab, {history: true, focus: true}));
  button.addEventListener('keydown', event => {
    const index = tabs.indexOf(button);
    const next = {ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1}[event.key];
    if (next === undefined) return;
    event.preventDefault();
    tabs.forEach((tab, i) => { tab.tabIndex = i === next ? 0 : -1; });
    tabs[next].focus();
  });
}
window.addEventListener('message', event => {
  if (event.origin !== location.origin || event.source !== frame.contentWindow) return;
  if (event.data?.type === 'sticker:lab-ready') {
    clearTimeout(loadingTimer);
    loading.hidden = true; frame.inert = false;
    labPanel.removeAttribute('aria-busy');
    notifyLab();
  } else if (event.data?.type === 'sticker:open-photo') {
    activate('photo', {history: true, focus: true});
  }
});
frame.addEventListener('load', notifyLab);
retry.addEventListener('click', loadLab);
window.addEventListener('popstate', () => activate(route()));
window.addEventListener('hashchange', () => activate(route()));
document.addEventListener('visibilitychange', notifyLab);
const observer = new ResizeObserver(() => {
  document.body.style.setProperty('--workspace-header-height', `${Math.ceil(header.getBoundingClientRect().height)}px`);
});
observer.observe(header);
window.addEventListener('pagehide', () => { clearTimeout(loadingTimer); observer.disconnect(); });
window.addEventListener('pageshow', event => {
  if (event.persisted) { observer.observe(header); activate(route()); }
});
window.history.scrollRestoration = 'manual';
activate(route());
