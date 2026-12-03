const $ = id => document.getElementById(id);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const FILMS = {
  glossy: { name: '高光膜', hint: '清透的镜面高光，让照片保持鲜亮。' },
  holo: { name: '彩虹镭射', hint: '光线流过时，显出轻盈的七彩光泽。' },
  sparkle: { name: '细碎星闪', hint: '细小的闪点，藏在照片表面。' },
  matte: { name: '柔和磨砂', hint: '柔和的漫反射，保留安静的纸面质感。' },
};
const MAX_PHOTOS = 8;
const PRINT_TOTAL_MS = [0, 1300, 1800, 2400];
const SHUTTER_MS = 140;
const state = { step: 1, drafts: [], draftId: null, film: 'glossy', photos: [], selected: null, busy: false };
let appActive = !document.getElementById('photo-panel')?.hidden;
let nextDraftId = 1;
const currentDraft = () => state.drafts.find(draft => draft.id === state.draftId);
const availableSlots = () => MAX_PHOTOS - state.photos.length - state.drafts.length;
let scene = null;
let scenePromise = null;
let sceneAttempt = 0;
let uploadVersion = 0;
let sequenceVersion = 0;
let cameraVersion = 0;
let cameraStream = null;
let toastTimer;
let returnFocus = null;
const dateText = date => new Date(date).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
const wait = ms => new Promise(resolve => setTimeout(resolve, reducedMotion.matches ? 35 : ms));

function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').classList.add('show');
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3200);
}

const TITLES = { 1: '选择照片', 2: '连续吐纸显影', 3: '逐张选择塑封' };
let carouselFrame = 0;
let carouselTarget = null;
function resizeComposition() {
  const stage = $('photo-stage').getBoundingClientRect();
  if (!stage.width || !stage.height) return;
  const rig = $('stage-composition');
  const scale = Math.min((stage.width - 24) / rig.offsetWidth, (stage.height - 70) / rig.offsetHeight, 1.8);
  rig.style.setProperty('--rig-scale', Math.max(.4, scale));
  if (state.step === 3) layoutCarousel();
}
new ResizeObserver(resizeComposition).observe($('photo-stage'));

function goStep(step, focus = true) {
  if (state.step === 3 && step !== 3) finishFilmEffects();
  state.step = step;
  document.body.dataset.step = step;
  $('workbench').hidden = step === 4;
  $('fridge-panel').hidden = step !== 4;
  $('stage-composition').hidden = step === 3 || step === 4;
  $('upload-controls').hidden = step !== 1;
  $('develop-controls').hidden = step !== 2;
  $('developed-pile').hidden = step !== 2;
  $('film-workspace').hidden = step !== 3;
  $('print-window').hidden = step !== 2;
  $('back-to-photo').hidden = step !== 3;
  $('take-photo').disabled = step !== 1 || !currentDraft() || state.busy;
  if (TITLES[step]) $('page-title').textContent = TITLES[step];
  if (step === 1) $('stage-hint').textContent = draftHint();
  scene?.setVisible(appActive && !document.hidden && step === 4);
  $('open-fridge').hidden = !state.photos.length || step !== 1;
  syncDraftControls();
  closeCollection();
  resizeComposition();
  if (focus && appActive) {
    (step === 4 ? $('fridge-title') : $('page-title')).focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
}

function setBusy(busy) {
  state.busy = busy;
  ['back-to-photo', 'open-fridge', 'fit-photo', 'seal-photo'].forEach(id => { $(id).disabled = busy; });
  document.querySelectorAll('[name="film"], .draft-caption').forEach(input => { input.disabled = busy; });
  $('film-carousel').inert = busy;
  syncDraftControls();
}
function updatePreview() {
  const draft = currentDraft();
  if (!draft) return;
  $('photo-preview').src = draft.image.src;
  $('upload-preview').src = draft.image.src;
  $('upload-preview').alt = `待制作：${draft.name}`;
  $('upload-preview').hidden = false;
  $('photo-options').hidden = false;
  $('preview-caption').textContent = draft.caption.trim() || 'a little moment, kept.';
  $('preview-date').textContent = dateText(draft.date);
  $('photo-preview').classList.toggle('contain', draft.fit);
  $('upload-preview').style.objectFit = draft.fit ? 'contain' : 'cover';
}
function draftHint() {
  return state.drafts.length
    ? `已选 ${state.drafts.length} 张，点空白相纸继续添加，点堆叠切换，按快门连续打印全部照片`
    : '点击空白相纸添加照片，也可按机身相机按钮拍摄';
}
function syncDraftControls() {
  const full = availableSlots() <= 0;
  $('choose-photo').disabled = state.busy || full || state.step !== 1;
  $('choose-photo').title = full ? '已达 8 张容量，可先移除待制作照片' : '点击空白相纸添加照片，可多选，每张最大 20 MB';
  $('use-camera').disabled = state.busy || full || state.step !== 1;
  $('take-photo').disabled = state.busy || !currentDraft() || state.step !== 1;
  $('remove-draft').disabled = state.busy || !currentDraft() || state.step !== 1;
  $('upload-controls').setAttribute('aria-busy', String(state.busy));
  $('photo-stage').classList.toggle('has-drafts', state.drafts.length > 0);
  const selectedIndex = state.drafts.findIndex(draft => draft.id === state.draftId);
  document.querySelectorAll('.stack-sheet').forEach((button, index) => {
    const depth = (index - selectedIndex + state.drafts.length) % state.drafts.length;
    button.disabled = state.busy;
    button.setAttribute('aria-pressed', String(Number(button.dataset.draft) === state.draftId));
    button.style.zIndex = state.drafts.length - depth;
    button.style.setProperty('--stack-x', `${depth * 17}px`);
    button.style.setProperty('--stack-y', `${-depth * 9}px`);
    button.style.setProperty('--stack-angle', `${-7 + depth * 3}deg`);
  });
  $('make-another').disabled = state.busy || state.photos.length >= MAX_PHOTOS;
  $('make-another').setAttribute('aria-label', state.drafts.length ? '继续制作未完成的照片' : '再拍一组');
}
function renderDrafts() {
  $('stack-sheets').replaceChildren(...state.drafts.map((draft, index) => {
    const button = document.createElement('button');
    button.className = 'stack-sheet';
    button.dataset.draft = draft.id;
    button.setAttribute('aria-label', `选择第 ${index + 1} 张待制作照片：${draft.name}`);
    button.title = draft.name;
    const image = document.createElement('img');
    image.src = draft.image.src;
    image.alt = '';
    button.append(image);
    button.addEventListener('click', () => activateDraft(draft.id));
    button.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || state.busy) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? state.drafts.length - 1
        : Math.max(0, Math.min(state.drafts.length - 1, index + (event.key === 'ArrowRight' ? 1 : -1)));
      activateDraft(state.drafts[next].id);
      $('stack-sheets').children[next].focus({ preventScroll: true });
    });
    return button;
  }));
  syncDraftControls();
  resizeComposition();
}
function showDraft() {
  const draft = currentDraft();
  $('fit-photo').checked = draft?.fit || false;
  state.film = draft?.film || 'glossy';
  $('photo-card').dataset.film = 'none';
  $('photo-card').classList.remove('sealed', 'developed', 'ejecting', 'sealing');
  if (draft) updatePreview();
  else {
    $('photo-preview').removeAttribute('src');
    $('upload-preview').removeAttribute('src');
    $('upload-preview').hidden = true;
    $('photo-options').hidden = true;
    $('preview-caption').textContent = 'a little moment, kept.';
    $('preview-date').textContent = '';
  }
}
function activateDraft(id) {
  if (state.busy || state.step !== 1 || !state.drafts.some(draft => draft.id === id)) return;
  state.draftId = id;
  showDraft();
  syncDraftControls();
  uploadMessage(draftHint());
}
function uploadMessage(message, isError = false) {
  $('upload-message').textContent = message;
  if (state.step === 1) $('stage-hint').textContent = message;
  if (isError) toast(message);
}

async function loadImage(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}

async function decodePhoto(file) {
  if (!/^image\//.test(file.type) && !/\.(jpe?g|png|webp|avif|heic|heif)$/i.test(file.name)) {
    throw new Error('请选择 JPG、PNG 或 WEBP 等图片文件');
  }
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('超过 20 MB');
  }
  const objectURL = URL.createObjectURL(file);
  try {
    const original = await loadImage(objectURL).catch(() => { throw new Error('无法解码，请转换为 JPG 后重试'); });
    if (original.naturalWidth * original.naturalHeight > 80_000_000) throw new Error('照片尺寸过大，请先缩小后再试。');
    const ratio = Math.min(1, 1600 / Math.max(original.naturalWidth, original.naturalHeight));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(original.naturalWidth * ratio));
    cv.height = Math.max(1, Math.round(original.naturalHeight * ratio));
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#fbfaf5';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(original, 0, 0, cv.width, cv.height);
    const src = cv.toDataURL('image/jpeg', .9);
    return await loadImage(src);
  } finally {
    URL.revokeObjectURL(objectURL);
  }
}

async function acceptFiles(input, { selectNew = false } = {}) {
  const files = Array.from(input || []);
  if (!files.length || state.busy || state.step !== 1) return;
  if (availableSlots() <= 0) {
    uploadMessage('最多保留 8 张照片（含待制作），请先移除不需要的照片。', true);
    return;
  }
  const version = ++uploadVersion;
  const failures = [];
  let added = 0, overflow = 0, firstAddedId = null;
  setBusy(true);
  try {
    // Decode one image at a time to bound memory use for large multi-file selections.
    for (let i = 0; i < files.length; i++) {
      if (availableSlots() <= 0) { overflow = files.length - i; break; }
      const file = files[i];
      uploadMessage(`正在读取照片 ${i + 1} / ${files.length}…`);
      try {
        const image = await decodePhoto(file);
        if (version !== uploadVersion) return;
        const draft = { id: nextDraftId++, name: file.name, image, caption: '', fit: false, film: 'glossy', date: Date.now() };
        state.drafts.push(draft);
        if (firstAddedId === null) firstAddedId = draft.id;
        if (state.draftId === null) state.draftId = draft.id;
        added++;
      } catch (error) {
        failures.push(`${file.name}：${error.message || '读取失败，请重试'}`);
      }
    }
  } finally {
    if (version === uploadVersion) {
      if (selectNew && firstAddedId !== null) state.draftId = firstAddedId;
      showDraft();
      renderDrafts();
      setBusy(false);
    }
  }
  const summary = [];
  if (added) summary.push(`已添加 ${added} 张，${draftHint()}`);
  if (failures.length) summary.push(`跳过 ${failures.length} 个文件（${failures[0]}${failures.length > 1 ? ' 等' : ''}）`);
  if (overflow) summary.push(`最多保留 8 张（含待制作），其余 ${overflow} 张未添加`);
  uploadMessage(summary.join('。'), failures.length > 0 || overflow > 0);
}
$('choose-photo').addEventListener('click', () => $('file-input').click());
for (const id of ['file-input', 'capture-input']) {
  $(id).addEventListener('change', event => {
    const files = Array.from(event.target.files);
    event.target.value = '';
    acceptFiles(files, { selectNew: id === 'capture-input' });
  });
}
$('fit-photo').addEventListener('input', () => {
  const draft = currentDraft();
  if (!draft) return;
  draft.fit = $('fit-photo').checked;
  updatePreview();
});
$('remove-draft').addEventListener('click', () => {
  if (state.busy || state.step !== 1 || !currentDraft()) return;
  const index = state.drafts.findIndex(draft => draft.id === state.draftId);
  state.drafts.splice(index, 1);
  state.draftId = state.drafts[Math.min(index, state.drafts.length - 1)]?.id ?? null;
  showDraft();
  renderDrafts();
  uploadMessage(state.drafts.length ? draftHint() : '照片已移除，可以重新选择一张或多张照片');
  if (!state.drafts.length) $('choose-photo').focus({ preventScroll: true });
});

function stopCamera() {
  cameraVersion++;
  cameraStream?.getTracks().forEach(track => track.stop());
  cameraStream = null;
  $('camera-video').srcObject = null;
  $('capture-photo').disabled = true;
}
$('use-camera').addEventListener('click', async () => {
  if (state.busy || availableSlots() <= 0 || state.step !== 1) return;
  $('camera-dialog').showModal();
  const version = ++cameraVersion;
  $('camera-status').textContent = '正在请求摄像头权限…';
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('unavailable');
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1600 } }, audio: false });
    if (version !== cameraVersion || !$('camera-dialog').open) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    cameraStream = stream;
    $('camera-video').srcObject = stream;
    await $('camera-video').play();
    if (version !== cameraVersion) return;
    $('capture-photo').disabled = false;
    $('camera-status').textContent = '取好景，拍下这一刻。关闭后会停止使用摄像头。';
  } catch {
    if (version === cameraVersion) $('camera-status').textContent = '暂时无法打开摄像头。请检查权限，或使用下方的设备拍摄 / 选图。';
  }
});
$('close-camera').addEventListener('click', () => $('camera-dialog').close());
$('camera-dialog').addEventListener('close', stopCamera);
$('camera-file').addEventListener('click', () => {
  stopCamera();
  $('camera-dialog').close();
  $('capture-input').click();
});
$('capture-photo').addEventListener('click', () => {
  const video = $('camera-video');
  if (!video.videoWidth || !cameraStream) return;
  $('capture-photo').disabled = true;
  const cv = document.createElement('canvas');
  cv.width = video.videoWidth;
  cv.height = video.videoHeight;
  cv.getContext('2d').drawImage(video, 0, 0);
  stopCamera();
  $('camera-dialog').close();
  cv.toBlob(blob => { if (blob) acceptFiles([new File([blob], 'my-moment.jpg', { type: 'image/jpeg' })], { selectNew: true }); }, 'image/jpeg', .92);
});

$('take-photo').addEventListener('click', async () => {
  if (!currentDraft() || state.busy || state.step !== 1) return;
  if (state.photos.length >= MAX_PHOTOS) return toast('这台冰箱已收集 8 张照片。可以继续查看和移动它们。');
  setBusy(true);
  const version = ++sequenceVersion;
  const batch = [...state.drafts];
  const pace = Math.min(batch.length, 3);
  // Three total-duration tiers keep larger batches from adding more waiting time.
  const perPrint = (PRINT_TOTAL_MS[pace] - SHUTTER_MS) / batch.length;
  const timing = { eject: perPrint * .45, develop: perPrint * .37, stack: perPrint * .18 };
  $('stage-composition').dataset.printPace = pace;
  $('stage-composition').style.setProperty('--eject-duration', `${timing.eject}ms`);
  $('stage-composition').style.setProperty('--develop-duration', `${timing.develop}ms`);
  try {
    $('flash').classList.add('run');
    await wait(SHUTTER_MS);
    $('flash').classList.remove('run');
    $('developed-pile').replaceChildren();
    goStep(2);
    $('develop-progress').value = 0;
    for (const [index, draft] of batch.entries()) {
      if (version !== sequenceVersion) return;
      state.draftId = draft.id;
      updatePreview();
      const card = $('photo-card');
      card.dataset.draft = draft.id;
      card.dataset.film = 'none';
      card.classList.remove('developed', 'ejecting', 'sealed');
      card.style.visibility = '';
      $('stage-hint').textContent = `正在吐出第 ${index + 1} 张，共 ${batch.length} 张`;
      void card.offsetWidth;
      card.classList.add('ejecting');
      await wait(timing.eject);
      if (version !== sequenceVersion) return;
      card.classList.add('developed');
      $('stage-hint').textContent = `第 ${index + 1} 张正在显影`;
      await wait(timing.develop);
      if (version !== sequenceVersion) return;
      await stackDevelopedPrint(draft, index, timing.stack);
      $('develop-progress').value = (index + 1) / batch.length * 100;
    }
    if (version !== sequenceVersion) return;
    state.draftId = batch[0].id;
    renderCarousel();
    goStep(3);
    selectFilmDraft(state.draftId, false);
  } catch (error) {
    console.error(error);
    goStep(1);
    showDraft();
    toast('出片暂时中断，照片仍在。请再按一次快门。');
  } finally {
    $('flash').classList.remove('run');
    $('photo-card').style.visibility = '';
    setBusy(false);
  }
});
async function stackDevelopedPrint(draft, index, duration) {
  const source = $('photo-card').getBoundingClientRect();
  const pile = $('developed-pile');
  const rect = pile.getBoundingClientRect();
  const paper = $('photo-card').cloneNode(true);
  paper.removeAttribute('id');
  paper.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
  paper.className = 'polaroid finished-print';
  paper.dataset.draft = draft.id;
  paper.style.visibility = '';
  const x = index * 12, y = -index * 8, angle = -9 + index * 3;
  paper.style.setProperty('--pile-x', `${x}px`);
  paper.style.setProperty('--pile-y', `${y}px`);
  paper.style.setProperty('--pile-angle', `${angle}deg`);
  paper.style.transformOrigin = 'top left';
  pile.append(paper);
  $('photo-card').style.visibility = 'hidden';
  if (appActive && rect.width > 0 && !reducedMotion.matches) {
    const scale = rect.width / pile.offsetWidth;
    const flight = paper.animate([
      { transform: `translate(${(source.left - rect.left) / scale}px,${(source.top - rect.top) / scale}px) scale(${source.width / rect.width})` },
      { transform: `translate(${x}px,${y}px) rotate(${angle}deg)` },
    ], { duration, easing: 'cubic-bezier(.22,.75,.3,1)' });
    await flight.finished;
  } else await wait(0);
}

function renderCarousel() {
  $('film-track').replaceChildren(...state.drafts.map((draft, index) => {
    const slide = document.createElement('article');
    slide.className = 'film-slide';
    slide.dataset.draft = draft.id;
    slide.tabIndex = -1;
    slide.setAttribute('role', 'group');
    slide.setAttribute('aria-roledescription', '幻灯片');
    slide.setAttribute('aria-label', `第 ${index + 1} 张，共 ${state.drafts.length} 张：${draft.name}`);
    const paper = document.createElement('div');
    paper.className = draft.filmApplied ? 'polaroid sealed' : 'polaroid';
    paper.dataset.film = draft.film;
    paper.addEventListener('animationend', event => {
      if (event.target !== paper || event.animationName !== 'seal-press') return;
      finishFilmEffect(paper);
      if (state.step === 3 && state.draftId === draft.id) {
        $('film-status').textContent = `第 ${index + 1} 张已覆上${FILMS[draft.film].name}`;
      }
    });
    const window = document.createElement('div');
    window.className = 'photo-window';
    const image = document.createElement('img');
    image.src = draft.image.src;
    image.alt = draft.name;
    image.classList.toggle('contain', draft.fit);
    window.append(image);
    const caption = document.createElement('div');
    caption.className = 'photo-caption';
    const input = document.createElement('input');
    input.className = 'draft-caption';
    input.maxLength = 28;
    input.value = draft.caption;
    input.placeholder = 'a little moment, kept.';
    input.setAttribute('aria-label', `第 ${index + 1} 张照片寄语`);
    input.addEventListener('input', () => { draft.caption = input.value; });
    const date = document.createElement('span');
    date.className = 'film-date';
    date.textContent = dateText(draft.date);
    caption.append(input, date);
    const surface = document.createElement('div');
    surface.className = 'film-surface';
    surface.setAttribute('aria-hidden', 'true');
    const scan = document.createElement('div');
    scan.className = 'seal-scan';
    scan.setAttribute('aria-hidden', 'true');
    paper.append(window, caption, surface, scan);
    slide.append(paper);
    slide.addEventListener('click', () => { if (!state.busy) selectFilmDraft(draft.id, true); });
    slide.addEventListener('focus', () => { if (!state.busy) selectFilmDraft(draft.id, true); });
    return slide;
  }));
}
function carouselAnchor() {
  return $('film-carousel').clientWidth * (matchMedia('(max-width: 600px)').matches ? .5 : .42);
}
function layoutCarousel() {
  const rail = $('film-carousel'), slide = $('film-track').firstElementChild;
  if (!slide || !rail.clientWidth) return;
  const anchor = carouselAnchor(), half = slide.offsetWidth / 2;
  $('film-track').style.setProperty('--carousel-left', `${Math.max(12, anchor - half)}px`);
  $('film-track').style.setProperty('--carousel-right', `${Math.max(12, rail.clientWidth - anchor - half)}px`);
  scrollToDraft(state.draftId, false);
}
function scrollToDraft(id, smooth) {
  const slide = $('film-track').querySelector(`[data-draft="${id}"]`);
  if (!slide) return;
  carouselTarget = id;
  $('film-carousel').scrollTo({
    left: slide.offsetLeft + slide.offsetWidth / 2 - carouselAnchor(),
    behavior: smooth && !reducedMotion.matches ? 'smooth' : 'instant',
  });
}
function selectFilmDraft(id, scroll = false) {
  const draft = state.drafts.find(d => d.id === id);
  if (!draft) return;
  state.draftId = id;
  state.film = draft.film;
  document.querySelectorAll('.film-slide').forEach(slide => {
    const active = Number(slide.dataset.draft) === id;
    slide.classList.toggle('is-current', active);
    slide.tabIndex = active ? 0 : -1;
    if (active) slide.setAttribute('aria-current', 'true');
    else slide.removeAttribute('aria-current');
    slide.querySelector('input').tabIndex = active ? 0 : -1;
  });
  document.querySelector(`[name="film"][value="${draft.film}"]`).checked = true;
  $('film-status').textContent = `第 ${state.drafts.indexOf(draft) + 1} 张：${FILMS[draft.film].name}`;
  if (scroll) scrollToDraft(id, true);
}
function nearestSlide() {
  const rail = $('film-carousel');
  const anchor = rail.scrollLeft + carouselAnchor();
  let distance = Infinity, nearest = null;
  for (const slide of $('film-track').children) {
    const d = Math.abs(slide.offsetLeft + slide.offsetWidth / 2 - anchor);
    if (d < distance) { distance = d; nearest = Number(slide.dataset.draft); }
  }
  return nearest;
}
$('film-carousel').addEventListener('scroll', () => {
  cancelAnimationFrame(carouselFrame);
  carouselFrame = requestAnimationFrame(() => {
    if (state.step !== 3 || state.busy) return;
    const nearest = nearestSlide();
    if (carouselTarget !== null && carouselTarget !== nearest) return;
    if (nearest !== null && nearest !== state.draftId) selectFilmDraft(nearest);
  });
});
$('film-carousel').addEventListener('scrollend', () => {
  carouselTarget = null;
  if (!state.busy && state.step === 3) selectFilmDraft(nearestSlide());
});
$('film-carousel').addEventListener('keydown', event => {
  if (event.target instanceof HTMLInputElement || state.busy) return;
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', ' '].includes(event.key)) return;
  event.preventDefault();
  const index = state.drafts.findIndex(d => d.id === state.draftId);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? state.drafts.length - 1
    : Math.max(0, Math.min(state.drafts.length - 1, index + (event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0)));
  selectFilmDraft(state.drafts[next].id, true);
});
let carouselDrag = null, suppressCarouselClick = false;
$('film-carousel').addEventListener('pointerdown', event => {
  if (state.busy) return;
  carouselTarget = null;
  suppressCarouselClick = false;
  if (event.pointerType !== 'mouse' || event.button !== 0 || event.target instanceof HTMLInputElement) return;
  carouselDrag = { id: event.pointerId, x: event.clientX, start: $('film-carousel').scrollLeft, moved: false };
});
$('film-carousel').addEventListener('pointermove', event => {
  if (!carouselDrag || carouselDrag.id !== event.pointerId) return;
  const delta = event.clientX - carouselDrag.x;
  if (Math.abs(delta) > 6 && !carouselDrag.moved) {
    carouselDrag.moved = true;
    $('film-carousel').setPointerCapture(event.pointerId);
    $('film-carousel').style.scrollSnapType = 'none';
  }
  if (carouselDrag.moved) { event.preventDefault(); $('film-carousel').scrollLeft = carouselDrag.start - delta; }
});
function finishCarouselDrag(event) {
  if (carouselDrag?.id !== event.pointerId) return;
  const moved = carouselDrag.moved;
  carouselDrag = null;
  suppressCarouselClick = moved;
  $('film-carousel').style.scrollSnapType = '';
  if (moved) selectFilmDraft(nearestSlide(), true);
}
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => $('film-carousel').addEventListener(type, finishCarouselDrag));
$('film-carousel').addEventListener('click', event => {
  if (suppressCarouselClick) { event.preventDefault(); event.stopPropagation(); suppressCarouselClick = false; }
}, true);
$('film-carousel').addEventListener('dragstart', event => event.preventDefault());

function finishFilmEffect(paper) {
  paper.classList.remove('sealing');
  paper.classList.add('sealed');
  paper.setAttribute('aria-busy', 'false');
}
function finishFilmEffects() {
  document.querySelectorAll('.film-slide .sealing').forEach(finishFilmEffect);
}
function previewFilm(film) {
  const draft = currentDraft();
  if (state.busy || state.step !== 3 || !draft || !FILMS[film]) return;
  state.film = film;
  draft.film = film;
  draft.filmApplied = true;
  const paper = $('film-track').querySelector(`[data-draft="${draft.id}"] .polaroid`);
  if (paper) {
    paper.classList.remove('sealing', 'sealed');
    paper.dataset.film = film;
    if (reducedMotion.matches) finishFilmEffect(paper);
    else {
      // Restart only this sheet; rapid choices replace the previous coating animation.
      void paper.offsetWidth;
      paper.setAttribute('aria-busy', 'true');
      paper.classList.add('sealing');
    }
  }
  $('film-status').textContent = `第 ${state.drafts.indexOf(draft) + 1} 张：${FILMS[film].name}`;
  $('stage-hint').textContent = FILMS[film].hint;
}
document.querySelectorAll('[name="film"]').forEach(input => {
  input.addEventListener('click', () => previewFilm(input.value));
  input.addEventListener('change', () => {
    if (currentDraft()?.film !== input.value) previewFilm(input.value);
  });
});
$('back-to-photo').addEventListener('click', () => {
  if (state.busy) return;
  showDraft();
  renderDrafts();
  goStep(1);
});
$('photo-stage').addEventListener('pointermove', event => {
  if (state.step !== 3 || reducedMotion.matches) return;
  const rect = $('photo-stage').getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width;
  const y = (event.clientY - rect.top) / rect.height;
  const paper = $('film-track').querySelector('.is-current .polaroid');
  if (!paper) return;
  paper.style.setProperty('--mx', `${x * 100}%`);
  paper.style.setProperty('--my', `${y * 100}%`);
  paper.style.setProperty('--angle', `${90 + x * 80 - y * 30}deg`);
});

function makePrint(draft, id) {
  const cv = document.createElement('canvas');
  cv.width = 600; cv.height = 720;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fbfaf5';
  ctx.fillRect(0, 0, 600, 720);
  const img = draft.image;
  const ratio = (draft.fit ? Math.min : Math.max)(536 / img.naturalWidth, 536 / img.naturalHeight);
  const w = img.naturalWidth * ratio, h = img.naturalHeight * ratio;
  ctx.save();
  ctx.beginPath(); ctx.rect(32, 32, 536, 536); ctx.clip();
  ctx.drawImage(img, 32 + (536 - w) / 2, 32 + (536 - h) / 2, w, h);
  ctx.restore();
  const caption = draft.caption.trim() || 'a little moment, kept.';
  ctx.fillStyle = '#302f2a';
  ctx.font = '24px "Instrument Serif", "PingFang SC", serif';
  ctx.fillText(caption, 34, 631, 528);
  ctx.fillStyle = '#706b62';
  ctx.font = '14px Inter, sans-serif';
  ctx.fillText(dateText(draft.date), 34, 681);
  ctx.textAlign = 'right';
  ctx.fillText(`LITTLE THINGS / ${String(id).padStart(3, '0')}`, 566, 681);
  const photo = {
    id, image: img.src, canvas: cv, film: draft.film,
    caption, date: draft.date, fit: draft.fit,
  };
  return photo;
}

async function ensureScene() {
  if (scene) { scene.setVisible(appActive && !document.hidden && state.step === 4); return scene; }
  if (scenePromise) return scenePromise;
  $('scene-loading').hidden = false;
  $('scene-loading').textContent = '正在准备你的冰箱…';
  $('scene-retry').hidden = true;
  scenePromise = (async () => {
    try {
      const { createFridgeScene } = await import(`./scene.js?v=2&attempt=${++sceneAttempt}`);
      scene = createFridgeScene({
        canvas: $('c'),
        onSelect: id => selectPhoto(id),
        onInspect: id => openViewer(id),
        onChange: () => refreshActions(),
        onError: message => toast(message),
      });
      state.photos.forEach(photo => scene.addPhoto(photo));
      scene.select(state.selected);
      scene.setVisible(appActive && !document.hidden && state.step === 4);
      $('scene-loading').hidden = true;
      refreshActions();
      return scene;
    } catch (error) {
      scene?.dispose();
      scene = null;
      console.error(error);
      $('scene-loading').textContent = '3D 场景未能启动。请检查网络或浏览器 WebGL 支持；你的照片仍保留在当前页面。';
      $('scene-retry').hidden = false;
      return null;
    } finally {
      scenePromise = null;
    }
  })();
  return scenePromise;
}
$('scene-retry').addEventListener('click', ensureScene);
$('seal-photo').addEventListener('click', async () => {
  if (state.busy || !state.drafts.length || state.step !== 3 || state.photos.length + state.drafts.length > MAX_PHOTOS) return;
  const batch = [...state.drafts];
  const selectedIndex = batch.findIndex(draft => draft.id === state.draftId);
  setBusy(true);
  try {
    finishFilmEffects();
    $('film-status').textContent = `正在把 ${batch.length} 张照片放入冰箱场景`;
    // Prepare the entire batch before committing it, so retry never duplicates half a batch.
    const photos = batch.map((draft, index) => makePrint(draft, state.photos.length + index + 1));
    state.photos.push(...photos);
    state.drafts = [];
    state.draftId = null;
    state.selected = photos[Math.max(0, selectedIndex)].id;
    if (scene) {
      try { photos.forEach(photo => scene.addPhoto(photo)); }
      catch (error) { scene.dispose(); scene = null; console.error(error); }
    }
    renderDrafts();
    renderCollection();
    goStep(4);
  } catch (error) {
    console.error(error);
    document.querySelectorAll('.sealing').forEach(paper => paper.classList.remove('sealing'));
    toast('暂时无法进入冰箱，照片和各自的材质已保留，请重试。');
    return;
  } finally {
    setBusy(false);
  }
  await ensureScene();
  scene?.select(state.selected);
  refreshActions();
});

function renderCollection() {
  $('collection-count').textContent = `${state.photos.length} / ${MAX_PHOTOS} 张照片`;
  $('photo-list').replaceChildren(...state.photos.map(photo => {
    const button = document.createElement('button');
    button.className = 'photo-thumb';
    button.dataset.photo = photo.id;
    button.setAttribute('aria-label', `选择照片 ${photo.id}：${photo.caption}`);
    button.setAttribute('aria-pressed', String(photo.id === state.selected));
    const img = document.createElement('img');
    img.src = photo.image;
    img.alt = '';
    button.append(img);
    button.addEventListener('focus', () => selectPhoto(photo.id));
    button.addEventListener('click', () => openViewer(photo.id));
    button.addEventListener('keydown', event => {
      if (event.key.startsWith('Arrow')) {
        event.preventDefault();
        scene?.nudge(photo.id, event.key, event.shiftKey);
      }
    });
    return button;
  }));
  syncDraftControls();
  refreshActions();
}
function selectPhoto(id) {
  if (!state.photos.some(photo => photo.id === id)) return;
  state.selected = id;
  scene?.select(id);
  document.querySelectorAll('.photo-thumb').forEach(button => button.setAttribute('aria-pressed', String(Number(button.dataset.photo) === id)));
  refreshActions();
}
function refreshActions() {
  const photo = state.photos.find(photo => photo.id === state.selected);
  if (!photo) return;
  const busy = scene?.isBusy(photo.id) || false;
  $('inspect-photo').disabled = busy;
  $('viewer-place').disabled = !scene || busy;
  $('return-all').disabled = !scene || !state.photos.some(p => scene.isOnFridge(p.id) && !scene.isBusy(p.id));
}
function closeCollection() {
  $('collection-menu').hidden = true;
  $('collection-toggle').setAttribute('aria-expanded', 'false');
}
$('collection-toggle').addEventListener('click', () => {
  const open = $('collection-menu').hidden;
  $('collection-menu').hidden = !open;
  $('collection-toggle').setAttribute('aria-expanded', String(open));
});
$('collection-menu').addEventListener('keydown', event => {
  if (event.key === 'Escape') { closeCollection(); $('collection-toggle').focus(); }
});
$('c').addEventListener('pointerdown', closeCollection);
$('return-all').addEventListener('click', () => scene?.returnAll());
$('inspect-photo').addEventListener('click', () => openViewer(state.selected));
$('open-fridge').addEventListener('click', async () => { goStep(4); await ensureScene(); refreshActions(); });
$('make-another').addEventListener('click', () => {
  if (state.busy || state.photos.length >= MAX_PHOTOS) return;
  sequenceVersion++;
  $('developed-pile').replaceChildren();
  $('film-track').replaceChildren();
  showDraft();
  $('upload-message').textContent = '';
  goStep(1);
});

const viewer = { photo: null, flip: false, dragging: false, rx: 0, ry: 0, x: 0, y: 0, angle: 0, raf: 0, last: null, elapsed: 0, pauseUntil: 0 };
function openViewer(id) {
  const photo = state.photos.find(p => p.id === id);
  if (!photo || scene?.isBusy(id)) return;
  selectPhoto(id);
  returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : $('c');
  viewer.photo = photo;
  viewer.flip = false; viewer.dragging = false;
  viewer.rx = viewer.ry = viewer.x = viewer.y = viewer.angle = 0;
  viewer.last = null; viewer.elapsed = 0; viewer.pauseUntil = 0;
  $('viewer-image').src = photo.image;
  $('viewer-image').style.objectFit = photo.fit ? 'contain' : 'cover';
  $('viewer-caption').textContent = photo.caption;
  $('back-caption').textContent = photo.caption;
  $('back-date').textContent = dateText(photo.date);
  $('flip-photo').setAttribute('aria-pressed', 'false');
  $('flip-photo').textContent = '翻看背面';
  $('viewer-card').dataset.film = photo.film;
  $('back-film').textContent = FILMS[photo.film].name;
  $('viewer-card').style.transform = 'none';
  $('viewer-dialog').showModal();
  scene?.setInteractive(false);
  cancelAnimationFrame(viewer.raf);
  viewer.raf = requestAnimationFrame(viewerFrame);
}
function viewerFrame(now) {
  if (!$('viewer-dialog').open) return;
  const dt = viewer.last === null ? 1 / 60 : Math.max(0, Math.min(.05, (now - viewer.last) / 1000));
  viewer.last = now;
  viewer.elapsed += dt;
  if (!viewer.dragging && now >= viewer.pauseUntil && !reducedMotion.matches) {
    viewer.rx = Math.sin(viewer.elapsed * 1.6) * 12;
    viewer.ry = Math.sin(viewer.elapsed * .8) * 22;
  }
  const a = reducedMotion.matches ? 1 : 1 - Math.exp(-dt * 12);
  viewer.x += (viewer.rx - viewer.x) * a;
  viewer.y += (viewer.ry - viewer.y) * a;
  viewer.angle += ((viewer.flip ? 180 : 0) - viewer.angle) * a;
  const card = $('viewer-card');
  card.style.transform = `rotateX(${viewer.x}deg) rotateY(${viewer.y + viewer.angle}deg)`;
  card.style.setProperty('--mx', `${50 + viewer.y * 1.8}%`);
  card.style.setProperty('--my', `${50 - viewer.x * 1.8}%`);
  card.style.setProperty('--angle', `${125 + viewer.y * 2 - viewer.x}deg`);
  viewer.raf = requestAnimationFrame(viewerFrame);
}
function finishViewerClose() {
  if ($('viewer-dialog').open || !viewer.photo) return;
  viewer.photo = null;
  cancelAnimationFrame(viewer.raf);
  viewer.dragging = false;
  scene?.setInteractive(appActive);
  dragOrigin = null;
  if (!appActive) return;
  if (returnFocus?.isConnected && returnFocus !== document.body && returnFocus.getClientRects().length) returnFocus.focus({ preventScroll: true });
  else $('c').focus({ preventScroll: true });
}
function closeViewer() {
  $('viewer-dialog').close();
  // Native close events are queued; restore canvas input before the next pointer gesture.
  finishViewerClose();
}
$('viewer-dialog').addEventListener('close', finishViewerClose);
$('flip-photo').addEventListener('click', () => {
  viewer.flip = !viewer.flip;
  $('flip-photo').setAttribute('aria-pressed', String(viewer.flip));
  $('flip-photo').textContent = viewer.flip ? '翻回正面' : '翻看背面';
});
$('viewer-place').addEventListener('click', () => {
  const id = viewer.photo.id;
  closeViewer();
  if (scene && !scene.isOnFridge(id)) scene.togglePlacement(id);
});
let backdropPress = null;
$('viewer-dialog').addEventListener('pointerdown', event => {
  backdropPress = event.target.closest('.viewer-card, .dialog-actions') ? null : { id: event.pointerId, x: event.clientX, y: event.clientY };
});
$('viewer-dialog').addEventListener('pointerup', event => {
  if (backdropPress?.id === event.pointerId && Math.hypot(event.clientX - backdropPress.x, event.clientY - backdropPress.y) < 6 && !event.target.closest('.viewer-card, .dialog-actions')) closeViewer();
  backdropPress = null;
});
$('viewer-dialog').addEventListener('pointercancel', () => { backdropPress = null; });
let dragOrigin = null;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
$('viewer-stage').addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0) return;
  viewer.dragging = true;
  dragOrigin = { id: event.pointerId, x: event.clientX, y: event.clientY, rx: viewer.rx, ry: viewer.ry };
  $('viewer-stage').setPointerCapture(event.pointerId);
});
$('viewer-stage').addEventListener('pointermove', event => {
  if (viewer.dragging && event.pointerId === dragOrigin?.id) {
    viewer.ry = clamp(dragOrigin.ry + (event.clientX - dragOrigin.x) * .2, -26, 26);
    viewer.rx = clamp(dragOrigin.rx - (event.clientY - dragOrigin.y) * .2, -26, 26);
  }
});
function finishViewerDrag(event) {
  if (event.pointerId !== dragOrigin?.id) return;
  viewer.dragging = false;
  viewer.rx = viewer.ry = 0;
  viewer.pauseUntil = performance.now() + 600;
  dragOrigin = null;
}
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(name => $('viewer-stage').addEventListener(name, finishViewerDrag));
$('viewer-stage').addEventListener('keydown', event => {
  if (!event.key.startsWith('Arrow')) return;
  event.preventDefault();
  viewer.pauseUntil = performance.now() + 1800;
  if (event.key === 'ArrowLeft') viewer.ry = clamp(viewer.ry - 5, -26, 26);
  if (event.key === 'ArrowRight') viewer.ry = clamp(viewer.ry + 5, -26, 26);
  if (event.key === 'ArrowUp') viewer.rx = clamp(viewer.rx + 5, -26, 26);
  if (event.key === 'ArrowDown') viewer.rx = clamp(viewer.rx - 5, -26, 26);
});
function syncAppVisibility() {
  const visible = appActive && !document.hidden;
  if (!visible) {
    stopCamera();
    if ($('camera-dialog').open) $('camera-dialog').close();
    if ($('viewer-dialog').open) closeViewer();
    closeCollection();
    if (carouselDrag && $('film-carousel').hasPointerCapture(carouselDrag.id)) {
      $('film-carousel').releasePointerCapture(carouselDrag.id);
    }
    carouselDrag = null;
    $('film-carousel').style.scrollSnapType = '';
    finishFilmEffects();
  }
  scene?.setVisible(visible && state.step === 4);
  scene?.setInteractive(visible && !$('viewer-dialog').open);
  if (visible) resizeComposition();
}
window.addEventListener('sticker:photo-visibility', event => {
  appActive = event.detail?.active === true;
  syncAppVisibility();
});
document.addEventListener('visibilitychange', syncAppVisibility);
window.addEventListener('pagehide', () => { stopCamera(); cancelAnimationFrame(viewer.raf); scene?.setVisible(false); });
window.addEventListener('pageshow', () => {
  syncAppVisibility();
  if ($('viewer-dialog').open) { viewer.last = null; cancelAnimationFrame(viewer.raf); viewer.raf = requestAnimationFrame(viewerFrame); }
});
goStep(1, false);
