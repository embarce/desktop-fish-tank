const $ = (id) => document.getElementById(id);

const state = {
  meta: null,
  jobs: [],
  selectedJobId: null,
  selectedJob: null,
  renderedJobId: null,
  submitting: false,
  polling: false,
  jobsLoaded: false,
  traceEvents: [],
  traceJobId: null,
  traceSignature: '',
  openTraceIds: new Set(),
  jobListSignature: '',
  candidatesSignature: '',
  warningsSignature: '',
  refreshing: false,
  lastPollAt: 0,
  backfilledJobId: null,
  modelMenu: {
    open: false,
    activeIndex: -1,
    options: [],
    selected: null,
  },
};

const els = {
  version: $('version-label'),
  refresh: $('refresh-button'),
  syncStatus: $('sync-status'),
  syncStatusText: $('sync-status-text'),
  form: $('run-form'),
  assetCountNote: $('asset-count-note'),
  assetCategorySelect: $('asset-category-select'),
  assetSelect: $('asset-select'),
  assetCustomFields: $('asset-custom-fields'),
  assetLabelInput: $('asset-label-input'),
  assetIdInput: $('asset-id-input'),
  specWidth: $('spec-width-input'),
  specHeight: $('spec-height-input'),
  specFrames: $('spec-frames-input'),
  specColors: $('spec-colors-input'),
  specAnimation: $('spec-animation-select'),
  assetSpec: $('asset-spec'),
  idea: $('idea-input'),
  providerSelect: $('provider-select'),
  modelInput: $('model-input'),
  modelPicker: $('model-picker'),
  modelTrigger: $('model-trigger'),
  modelTriggerLabel: $('model-trigger-label'),
  modelTriggerId: $('model-trigger-id'),
  modelTriggerBadge: $('model-trigger-badge'),
  modelPopover: $('model-popover'),
  modelSearch: $('model-search'),
  modelSearchClear: $('model-search-clear'),
  modelOptions: $('model-options'),
  providerNote: $('provider-note'),
  candidates: $('candidates-input'),
  minValid: $('min-valid-input'),
  rounds: $('rounds-input'),
  referenceList: $('reference-list'),
  referenceHistoryNote: $('reference-history-note'),
  uploadInput: $('upload-input'),
  uploadList: $('upload-list'),
  targetInput: $('target-input'),
  useLlm: $('use-llm-input'),
  rembg: $('rembg-input'),
  autoInstall: $('auto-install-input'),
  llmStatusNote: $('llm-status-note'),
  formError: $('form-error'),
  submitButton: $('submit-button'),
  queueCount: $('queue-count'),
  jobList: $('job-list'),
  detailEmpty: $('detail-empty'),
  detailContent: $('detail-content'),
  detailAsset: $('detail-asset'),
  detailStatus: $('detail-status'),
  detailId: $('detail-id'),
  detailTime: $('detail-time'),
  detailIdea: $('detail-idea'),
  detailProvider: $('detail-provider'),
  detailSpec: $('detail-spec'),
  detailProgress: $('detail-progress'),
  detailRecommended: $('detail-recommended'),
  detailWarnings: $('detail-warnings'),
  attemptMeter: $('attempt-meter'),
  selectedCandidateLabel: $('selected-candidate-label'),
  approveRecommended: $('approve-recommended-button'),
  installTarget: $('install-target-input'),
  installButton: $('install-button'),
  installResult: $('install-result'),
  validationResult: $('validation-result'),
  traceList: $('trace-list'),
  traceCount: $('trace-count'),
  contactSheetLink: $('contact-sheet-link'),
  candidateCountNote: $('candidate-count-note'),
  candidateGrid: $('candidate-grid'),
  candidateEmpty: $('candidate-empty'),
  rerunButton: $('rerun-button'),
  validateButton: $('validate-button'),
  applyJobButton: $('apply-job-button'),
  toast: $('toast'),
};

const STATUS_LABELS = {
  queued: '排队中',
  running: '生成中',
  awaiting_approval: '待选择',
  approved: '已批准',
  installed: '已安装',
  failed: '失败',
  failed_install_no_valid_candidate: '无可用候选',
  valid: '有效',
  rejected: '已拒绝',
  error: '生成失败',
  started: '进行中',
  skipped: '已跳过',
  retry: '自动重试',
  success: '成功',
  generating: '生成中',
};

let toastTimer = 0;
const ACTIVE_POLL_MS = 2500;
const IDLE_POLL_MS = 12000;

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);
}

function statusLabel(status) {
  return STATUS_LABELS[status] || status || '未知';
}

function statusClass(status) {
  return `status-${String(status || 'unknown').replace(/[^a-z0-9_-]/gi, '').toLowerCase()}`;
}

function formatTime(value) {
  if (!value) return '刚刚';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function formatBytes(value) {
  const bytes = Number(value || 0);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function formatClock(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '--:--:--';
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

function hasActiveJobs() {
  return state.jobs.some((job) => job.is_active) || Boolean(state.selectedJob?.is_active);
}

function setSyncStatus(mode, text) {
  els.syncStatus.dataset.state = mode;
  els.syncStatusText.textContent = text;
}

function markSynced() {
  const clock = formatClock();
  if (hasActiveJobs()) setSyncStatus('active', `自动同步 ${clock}`);
  else setSyncStatus('synced', `已同步 ${clock}`);
}

function jobAttemptInfo(job) {
  const candidates = job.candidates || [];
  const legacyTotal = Number(job.request?.candidates || 5) * Number(job.request?.rounds || 1);
  const requested = Number(job.max_attempts || legacyTotal || 5);
  const maxAttempts = Math.min(5, Math.max(1, Number.isFinite(requested) ? requested : 5));
  return {
    candidates,
    maxAttempts,
    attempts: candidates.length,
    valid: Number(job.valid_count || 0),
    target: Number(job.min_valid ?? job.request?.min_valid ?? 0) || null,
    historicalOverflow: candidates.length > maxAttempts,
  };
}

function attemptSegmentsMarkup(job) {
  const { candidates, maxAttempts } = jobAttemptInfo(job);
  const segments = [];
  for (let index = 0; index < maxAttempts; index += 1) {
    const candidate = candidates[index];
    let segmentState = 'empty';
    if (candidate) {
      if (candidate.valid) segmentState = 'valid';
      else if (candidate.status === 'generating') segmentState = 'running';
      else segmentState = 'rejected';
    } else if (job.is_active && index === candidates.length) {
      segmentState = 'current';
    }
    segments.push(`<span class="attempt-segment is-${segmentState}"></span>`);
  }
  return segments.join('');
}

function toast(message, isError = false) {
  window.clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.classList.toggle('is-error', isError);
  els.toast.hidden = false;
  toastTimer = window.setTimeout(() => {
    els.toast.hidden = true;
  }, 4200);
}

async function api(path, options = {}) {
  const response = await fetch(path, options);
  let payload = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    payload = await response.json();
  } else {
    payload = await response.text();
  }
  if (!response.ok) {
    const detail = payload && typeof payload === 'object'
      ? (payload.detail || payload.message || JSON.stringify(payload))
      : String(payload || response.statusText);
    throw new Error(detail);
  }
  return payload;
}

function selectedProvider() {
  if (!state.meta) return null;
  return state.meta.providers.find((item) => item.id === els.providerSelect.value) || state.meta.providers[0] || null;
}

function currentCategory() {
  return (state.meta?.categories || []).find((category) => category.id === els.assetCategorySelect.value) || null;
}

function assetsInCategory(categoryId) {
  return (state.meta?.assets || []).filter((asset) => asset.category === categoryId);
}

function randomAssetSuffix() {
  const bytes = new Uint8Array(3);
  if (window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  }
  return [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
}

function numericInputValue(input, fallback) {
  const value = Number(input.value);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function populateCustomSpecFields(category) {
  if (!category) return;
  els.assetLabelInput.value = '';
  els.assetIdInput.value = `${category.prefix}${randomAssetSuffix()}`;
  els.specWidth.value = category.cell[0];
  els.specHeight.value = category.cell[1];
  els.specFrames.value = category.frames;
  els.specColors.value = category.max_colors;
  els.specAnimation.value = category.animation;
}

function renderCategoryOptions({ preferredCategory = null, preferredAsset = null } = {}) {
  const categories = state.meta?.categories || [];
  els.assetCategorySelect.innerHTML = '';
  for (const category of categories) {
    const option = document.createElement('option');
    option.value = category.id;
    const count = assetsInCategory(category.id).length;
    option.textContent = count ? `${category.label} · ${count}` : category.label;
    els.assetCategorySelect.append(option);
  }
  let categoryId = preferredCategory;
  if (!categoryId || !categories.some((category) => category.id === categoryId)) {
    const preferred = state.meta.assets.find((asset) => asset.id === 'fish-clown');
    categoryId = preferred?.category || categories[0]?.id || '';
  }
  if (categoryId) els.assetCategorySelect.value = categoryId;
  const customCount = state.meta.assets.filter((asset) => asset.custom).length;
  const presetCount = state.meta.assets.length - customCount;
  els.assetCountNote.textContent = customCount
    ? `${presetCount} 预设 + ${customCount} 自定义`
    : `${presetCount} 个预设 · 可新建`;
  renderAssetOptions(preferredAsset);
}

function renderAssetOptions(selectedValue = null, { resetCustom = false } = {}) {
  const categoryId = els.assetCategorySelect.value;
  const assets = assetsInCategory(categoryId);
  els.assetSelect.innerHTML = '';
  for (const asset of assets) {
    const option = document.createElement('option');
    option.value = asset.id;
    option.textContent = `${asset.label} · ${asset.id}${asset.custom ? ' · 自定义' : ''}`;
    els.assetSelect.append(option);
  }
  const customOption = document.createElement('option');
  customOption.value = '__custom__';
  customOption.textContent = '＋ 新建素材（按当前分类生成）';
  els.assetSelect.append(customOption);

  let target = selectedValue;
  if (!target || ![...els.assetSelect.options].some((option) => option.value === target)) {
    const preferred = assets.find((asset) => asset.id === 'fish-clown') || assets[0];
    target = preferred?.id || '__custom__';
  }
  els.assetSelect.value = target;
  applyAssetSelection({ resetCustom: resetCustom || (target === '__custom__' && !els.specWidth.value) });
}

function applyAssetSelection({ resetCustom = false } = {}) {
  const isCustom = els.assetSelect.value === '__custom__';
  els.assetCustomFields.hidden = !isCustom;
  if (isCustom && resetCustom) populateCustomSpecFields(currentCategory());
  updateAssetSpec();
}

function updateAssetSpec() {
  if (!state.meta) return;
  if (els.assetSelect.value === '__custom__') {
    const category = currentCategory();
    if (!category) {
      els.assetSpec.textContent = '';
      return;
    }
    const width = numericInputValue(els.specWidth, category.cell[0]);
    const height = numericInputValue(els.specHeight, category.cell[1]);
    const frames = numericInputValue(els.specFrames, category.frames);
    const colors = numericInputValue(els.specColors, category.max_colors);
    const alpha = category.transparent ? '透明底' : '不透明整景';
    const label = els.assetLabelInput.value.trim() || category.label;
    const id = els.assetIdInput.value.trim() || '提交时自动生成';
    els.assetSpec.textContent = `${label}（${id}）：${width}×${height} 美术像素，${frames} 帧，最多 ${colors} 色，${alpha}，程序动画 ${els.specAnimation.value}。提交后保存到自定义素材库。`;
    return;
  }
  const asset = state.meta.assets.find((item) => item.id === els.assetSelect.value);
  if (!asset) {
    els.assetSpec.textContent = '';
    return;
  }
  const alpha = asset.transparent ? '透明底' : '不透明整景';
  els.assetSpec.textContent = `${asset.label}：${asset.cell[0]}×${asset.cell[1]} 美术像素，${asset.frames} 帧，最多 ${asset.max_colors} 色，${alpha}，程序动画 ${asset.animation}。`;
}

function renderProviderOptions() {
  els.providerSelect.innerHTML = '';
  for (const provider of state.meta.providers) {
    const option = document.createElement('option');
    option.value = provider.id;
    option.textContent = `${provider.label}${provider.ready ? '' : ' · 未配置密钥'}`;
    els.providerSelect.append(option);
  }
  const preferred = state.meta.providers.find((item) => item.id === state.meta.preferred_provider)
    || state.meta.providers.find((item) => item.id === 'moark')
    || state.meta.providers[0];
  if (preferred) els.providerSelect.value = preferred.id;
  updateProviderUI(true);
}

function presetModelOption(model, provider) {
  return {
    id: model.id,
    label: model.label || model.id,
    aliases: Array.isArray(model.aliases) ? model.aliases : [],
    description: model.recommended_for || '',
    isCustom: false,
    isDefault: model.id === provider.default_model,
    transport: model.transport || 'async',
  };
}

function unlistedModelOption(id, { isCustom = false, isDefault = false } = {}) {
  return {
    id,
    label: id,
    aliases: [],
    description: isCustom
      ? '按 Enter 确认，将原样提交给当前供应商。'
      : '供应商默认模型 ID，不在预设列表中。',
    isCustom,
    isDefault,
    transport: 'async',
  };
}

function sameModelOption(left, right) {
  return Boolean(left && right && left.id === right.id && left.isCustom === right.isCustom);
}

function renderSelectedModel() {
  const option = state.modelMenu.selected;
  if (!option) {
    els.modelTriggerLabel.textContent = '选择或输入模型 ID';
    els.modelTriggerLabel.classList.add('is-placeholder');
    els.modelTriggerId.hidden = true;
    els.modelTriggerId.textContent = '';
    els.modelTriggerBadge.hidden = true;
    els.modelTrigger.removeAttribute('title');
    return;
  }
  els.modelTriggerLabel.textContent = option.label || option.id;
  els.modelTriggerLabel.classList.remove('is-placeholder');
  const showId = Boolean(option.id) && option.id !== option.label;
  els.modelTriggerId.hidden = !showId;
  els.modelTriggerId.textContent = showId ? option.id : '';
  els.modelTriggerBadge.hidden = !option.isCustom;
  els.modelTrigger.title = showId ? `${option.label} · ${option.id}` : option.id;
}

function setModelSelection(option) {
  state.modelMenu.selected = option || null;
  els.modelInput.value = option?.id || '';
  renderSelectedModel();
}

function computeModelOptions(query) {
  const provider = selectedProvider();
  const models = provider?.models || [];
  const rawQuery = String(query || '').trim();
  const lowered = rawQuery.toLowerCase();
  const tokens = lowered.split(/\s+/).filter(Boolean);
  const matched = models
    .map((model) => presetModelOption(model, provider))
    .filter((option) => {
      const haystack = [option.label, option.id, option.aliases.join(' '), option.description]
        .join(' ')
        .toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
  const exactMatch = Boolean(lowered) && models.some((model) => [
    model.id,
    model.label,
    ...(model.aliases || []),
  ].some((value) => String(value || '').toLowerCase() === lowered));
  const looksLikeModelId = /[a-z0-9/._:-]/i.test(rawQuery);
  const options = matched.slice();
  if (rawQuery && !exactMatch && (matched.length === 0 || looksLikeModelId)) {
    options.push(unlistedModelOption(rawQuery, { isCustom: true }));
  }
  return options;
}

function appendModelBadge(container, text, className = '') {
  const badge = document.createElement('span');
  badge.className = `model-option-badge${className ? ` ${className}` : ''}`;
  badge.textContent = text;
  container.append(badge);
}

function renderModelMenu() {
  const provider = selectedProvider();
  els.modelOptions.replaceChildren();
  if (!state.modelMenu.options.length) {
    const empty = document.createElement('p');
    empty.className = 'model-empty';
    empty.textContent = (provider?.models || []).length
      ? '没有匹配的预设模型。输入模型 ID 后按 Enter 使用自定义模型。'
      : '该供应商没有预置模型。输入模型 ID 后按 Enter 使用。';
    els.modelOptions.append(empty);
    els.modelSearch.removeAttribute('aria-activedescendant');
    return;
  }
  state.modelMenu.options.forEach((option, index) => {
    const row = document.createElement('div');
    row.className = 'model-option';
    row.id = `model-option-${index}`;
    row.dataset.index = String(index);
    row.setAttribute('role', 'option');
    const isSelected = sameModelOption(option, state.modelMenu.selected);
    row.setAttribute('aria-selected', String(isSelected));
    if (index === state.modelMenu.activeIndex) row.classList.add('is-active');
    if (isSelected) row.classList.add('is-selected');

    const head = document.createElement('div');
    head.className = 'model-option-head';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'model-option-title-wrap';
    const title = document.createElement('span');
    title.className = 'model-option-title';
    title.textContent = option.isCustom ? '使用自定义模型 ID' : option.label;
    titleWrap.append(title);
    if (option.isDefault) appendModelBadge(titleWrap, '默认', 'is-default');
    if (option.isCustom) appendModelBadge(titleWrap, '自定义');
    if (option.transport === 'sync') appendModelBadge(titleWrap, '同步直出', 'is-sync');
    head.append(titleWrap);
    if (isSelected) {
      const selectedLabel = document.createElement('span');
      selectedLabel.className = 'model-option-state';
      selectedLabel.textContent = '已选';
      head.append(selectedLabel);
    }
    row.append(head);

    const idLine = document.createElement('span');
    idLine.className = 'model-option-id';
    idLine.textContent = option.id;
    row.append(idLine);
    if (option.description) {
      const description = document.createElement('span');
      description.className = 'model-option-desc';
      description.textContent = option.description;
      row.append(description);
    }
    if (option.aliases.length) {
      const aliases = document.createElement('span');
      aliases.className = 'model-option-aliases';
      aliases.textContent = `别名：${option.aliases.join(' / ')}`;
      row.append(aliases);
    }
    els.modelOptions.append(row);
  });
  if (state.modelMenu.activeIndex >= 0) {
    els.modelSearch.setAttribute('aria-activedescendant', `model-option-${state.modelMenu.activeIndex}`);
  } else {
    els.modelSearch.removeAttribute('aria-activedescendant');
  }
}

function ensureModelOptionVisible(row) {
  const rowBox = row.getBoundingClientRect();
  const listBox = els.modelOptions.getBoundingClientRect();
  if (rowBox.top < listBox.top) {
    els.modelOptions.scrollTop -= listBox.top - rowBox.top + 4;
  } else if (rowBox.bottom > listBox.bottom) {
    els.modelOptions.scrollTop += rowBox.bottom - listBox.bottom + 4;
  }
}

function updateModelActive(index, shouldScroll = true) {
  const count = state.modelMenu.options.length;
  if (!count) {
    state.modelMenu.activeIndex = -1;
    els.modelSearch.removeAttribute('aria-activedescendant');
    return;
  }
  state.modelMenu.activeIndex = ((index % count) + count) % count;
  const rows = els.modelOptions.querySelectorAll('.model-option');
  rows.forEach((row, rowIndex) => {
    const active = rowIndex === state.modelMenu.activeIndex;
    row.classList.toggle('is-active', active);
    if (active && shouldScroll) ensureModelOptionVisible(row);
  });
  els.modelSearch.setAttribute('aria-activedescendant', `model-option-${state.modelMenu.activeIndex}`);
}

function positionModelPopover() {
  if (!state.modelMenu.open) return;
  const rect = els.modelTrigger.getBoundingClientRect();
  const margin = 12;
  const gap = 6;
  if (rect.bottom < 0 || rect.top > window.innerHeight) {
    closeModelMenu(false);
    return;
  }
  const viewportWidth = document.documentElement.clientWidth;
  const width = Math.min(Math.max(rect.width, 320), Math.max(240, viewportWidth - margin * 2));
  const left = Math.min(Math.max(margin, rect.left), Math.max(margin, viewportWidth - margin - width));
  els.modelPopover.style.width = `${Math.round(width)}px`;
  els.modelPopover.style.left = `${Math.round(left)}px`;

  const spaceBelow = window.innerHeight - rect.bottom - gap - margin;
  const spaceAbove = rect.top - gap - margin;
  const placeAbove = spaceBelow < 230 && spaceAbove > spaceBelow;
  const listMax = Math.max(148, Math.min(340, (placeAbove ? spaceAbove : spaceBelow) - 88));
  els.modelPopover.style.setProperty('--model-list-max', `${Math.round(listMax)}px`);
  els.modelPopover.classList.toggle('is-above', placeAbove);

  const height = els.modelPopover.offsetHeight;
  let top = placeAbove ? rect.top - gap - height : rect.bottom + gap;
  top = Math.min(Math.max(margin, top), Math.max(margin, window.innerHeight - margin - height));
  els.modelPopover.style.top = `${Math.round(top)}px`;
}

function openModelMenu() {
  if (!selectedProvider()) return;
  state.modelMenu.open = true;
  state.modelMenu.options = computeModelOptions('');
  const selectedIndex = state.modelMenu.options.findIndex((option) => sameModelOption(option, state.modelMenu.selected));
  state.modelMenu.activeIndex = selectedIndex >= 0
    ? selectedIndex
    : (state.modelMenu.options.length ? 0 : -1);
  els.modelSearch.value = '';
  els.modelSearchClear.hidden = true;
  els.modelPopover.hidden = false;
  els.modelTrigger.setAttribute('aria-expanded', 'true');
  renderModelMenu();
  positionModelPopover();
  els.modelSearch.focus({ preventScroll: true });
  const activeRow = els.modelOptions.querySelector('.model-option.is-active');
  if (activeRow) ensureModelOptionVisible(activeRow);
}

function closeModelMenu(restoreFocus = false) {
  if (!state.modelMenu.open) return;
  state.modelMenu.open = false;
  state.modelMenu.activeIndex = -1;
  els.modelPopover.hidden = true;
  els.modelTrigger.setAttribute('aria-expanded', 'false');
  els.modelSearch.removeAttribute('aria-activedescendant');
  if (restoreFocus) els.modelTrigger.focus();
}

function refreshModelSearch() {
  state.modelMenu.options = computeModelOptions(els.modelSearch.value);
  state.modelMenu.activeIndex = state.modelMenu.options.length ? 0 : -1;
  els.modelSearchClear.hidden = !els.modelSearch.value;
  renderModelMenu();
  if (state.modelMenu.activeIndex >= 0) {
    els.modelSearch.setAttribute('aria-activedescendant', `model-option-${state.modelMenu.activeIndex}`);
  }
  els.modelOptions.scrollTop = 0;
}

function chooseModelOption(option) {
  if (!option) return;
  setModelSelection(option);
  closeModelMenu(true);
}

function renderProviderNote(provider) {
  if (!provider) {
    els.providerNote.textContent = '';
    return;
  }
  const envName = provider.api_key_env ? `环境变量 ${provider.api_key_env}` : '无需密钥';
  const availability = provider.ready ? '已检测到配置' : '尚未检测到密钥，可在 .env 中填写后重启服务';
  els.providerNote.textContent = `${provider.label} · ${envName} · ${availability}`;
}

function updateProviderUI(resetModel = false) {
  closeModelMenu(false);
  const provider = selectedProvider();
  if (!provider) {
    setModelSelection(null);
    renderProviderNote(null);
    return;
  }
  const models = provider.models || [];
  if (resetModel || !state.modelMenu.selected) {
    const preset = models.find((model) => model.id === provider.default_model) || models[0] || null;
    if (preset) {
      setModelSelection(presetModelOption(preset, provider));
    } else if (provider.default_model) {
      setModelSelection(unlistedModelOption(provider.default_model, { isDefault: true }));
    } else {
      setModelSelection(null);
    }
  }
  renderProviderNote(provider);
}

function applyProviderAndModel(providerId, modelId) {
  closeModelMenu(false);
  const providers = state.meta?.providers || [];
  const provider = providers.find((item) => item.id === providerId) || selectedProvider();
  if (!provider) {
    setModelSelection(null);
    renderProviderNote(null);
    return;
  }
  els.providerSelect.value = provider.id;
  const models = provider.models || [];
  const rawModel = String(modelId || '').trim();
  const lowered = rawModel.toLowerCase();
  const preset = lowered
    ? (models.find((model) => String(model.id).toLowerCase() === lowered)
      || models.find((model) => [model.label, ...(model.aliases || [])]
        .some((value) => String(value || '').toLowerCase() === lowered)))
    : null;
  if (preset) {
    setModelSelection(presetModelOption(preset, provider));
  } else if (rawModel) {
    const isDefault = rawModel === provider.default_model;
    setModelSelection(unlistedModelOption(rawModel, { isCustom: !isDefault, isDefault }));
  } else {
    state.modelMenu.selected = null;
    updateProviderUI(true);
    return;
  }
  renderProviderNote(provider);
}

function renderReferences() {
  els.referenceList.innerHTML = '';
  els.referenceHistoryNote.hidden = true;
  els.referenceHistoryNote.textContent = '';
  const references = state.meta.references || [];
  if (!references.length) {
    els.referenceList.textContent = '没有内置参考图，可直接上传本地图片。';
    return;
  }
  for (const reference of references) {
    const label = document.createElement('label');
    label.className = 'reference-chip';
    label.title = reference.id;
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = reference.id;
    const text = document.createElement('span');
    text.textContent = reference.label;
    label.append(input, text);
    els.referenceList.append(label);
  }
}

function renderUploadList() {
  const files = [...els.uploadInput.files];
  els.uploadList.innerHTML = '';
  for (const file of files) {
    const item = document.createElement('li');
    item.textContent = `${file.name} · ${formatBytes(file.size)}`;
    els.uploadList.append(item);
  }
}

function renderJobList() {
  if (!state.jobsLoaded) {
    els.jobList.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
    return;
  }
  const activeCount = state.jobs.filter((job) => job.is_active).length;
  els.queueCount.textContent = activeCount
    ? `${state.jobs.length} 个任务 · ${activeCount} 进行中`
    : `${state.jobs.length} 个任务`;
  const signature = JSON.stringify({
    selected: state.selectedJobId,
    jobs: state.jobs.map((job) => [
      job.id,
      job.status,
      Boolean(job.is_active),
      Number(job.valid_count || 0),
      job.recommended || null,
      job.selected || null,
      job.max_attempts || null,
      (job.candidates || []).map((candidate) => [candidate.id, candidate.status, Boolean(candidate.valid)]),
    ]),
  });
  if (signature === state.jobListSignature) return;
  state.jobListSignature = signature;
  const scrollTop = els.jobList.scrollTop;
  if (!state.jobs.length) {
    els.jobList.innerHTML = '<div class="inline-empty">还没有任务。填写左侧表单后开始第一次生成。</div>';
    return;
  }
  els.jobList.innerHTML = state.jobs.map((job) => {
    const selected = job.id === state.selectedJobId ? ' is-selected' : '';
    const { attempts, maxAttempts, valid, historicalOverflow } = jobAttemptInfo(job);
    const progress = job.is_active
      ? `已尝试 ${attempts}/${maxAttempts}`
      : historicalOverflow
        ? `${valid} 有效 · 历史 ${attempts} 张`
        : `${valid} 有效 · 尝试 ${attempts}/${maxAttempts}`;
    return `
      <button class="job-item${selected}" type="button" data-job-id="${esc(job.id)}" aria-pressed="${selected ? 'true' : 'false'}">
        <span class="job-item-top">
          <span class="job-item-title">${esc(job.asset?.label || job.asset?.id || '未命名')}</span>
          <span class="status-badge ${statusClass(job.status)}">${esc(statusLabel(job.status))}</span>
        </span>
        <span class="job-item-idea">${esc(job.idea || job.asset?.subject || '')}</span>
        <span class="job-item-meta">${esc(job.provider?.name || '-')} · ${esc(job.provider?.model || '-')}</span>
        <span class="job-item-progress">
          <span class="attempt-meter is-compact" aria-hidden="true">${attemptSegmentsMarkup(job)}</span>
          <span>${esc(progress)}</span>
        </span>
        <span class="job-item-bottom">
          <span class="job-item-id">${esc(job.id)}</span>
          <span class="job-item-time">${esc(formatTime(job.created_at))}</span>
        </span>
      </button>`;
  }).join('');
  els.jobList.scrollTop = scrollTop;
}

async function refreshJobs({ silent = false } = {}) {
  try {
    const data = await api('/api/jobs');
    state.jobs = data.jobs || [];
    state.jobsLoaded = true;
    if (state.selectedJobId && !state.jobs.some((job) => job.id === state.selectedJobId)) {
      state.selectedJobId = null;
      state.selectedJob = null;
      state.backfilledJobId = null;
      state.candidatesSignature = '';
      state.jobListSignature = '';
      renderDetail();
    }
    renderJobList();
    return true;
  } catch (error) {
    state.jobsLoaded = true;
    renderJobList();
    if (!silent) toast(`刷新任务失败：${error.message}`, true);
    return false;
  }
}

async function loadSelectedJob({ silent = false } = {}) {
  if (!state.selectedJobId) return true;
  const jobId = state.selectedJobId;
  const jobChanged = state.traceJobId !== jobId;
  if (jobChanged) {
    state.traceEvents = [];
    state.traceJobId = jobId;
    state.traceSignature = '';
    state.candidatesSignature = '';
    state.warningsSignature = '';
    state.openTraceIds = new Set();
  }
  try {
    const [job, trace] = await Promise.all([
      api(`/api/jobs/${encodeURIComponent(jobId)}`),
      api(`/api/jobs/${encodeURIComponent(jobId)}/trace`),
    ]);
    if (state.selectedJobId !== jobId) return;
    state.selectedJob = job;
    state.traceEvents = trace.events || [];
    renderDetail();
    return true;
  } catch (error) {
    if (!silent) toast(`加载任务失败：${error.message}`, true);
    return false;
  }
}

function normalizeNumberInput(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? String(number) : String(fallback);
}

async function backfillFormFromJob(job) {
  if (!job) return false;
  const expectedJobId = job.id || state.selectedJobId;
  const request = job.request || {};
  const assetId = job.asset?.id || request.asset_id;
  let asset = state.meta?.assets.find((item) => item.id === assetId);
  if (!asset && assetId) {
    try {
      const latestMeta = await api('/api/meta');
      state.meta.assets = latestMeta.assets;
      state.meta.categories = latestMeta.categories;
      if (state.selectedJobId !== expectedJobId) return false;
      asset = state.meta.assets.find((item) => item.id === assetId);
    } catch (error) {
      console.error(error);
    }
  }
  if (asset) {
    els.assetCategorySelect.value = asset.category;
    renderAssetOptions(asset.id);
  } else if (request.asset_mode === 'custom' && request.asset_category) {
    const categoryExists = [...els.assetCategorySelect.options].some((option) => option.value === request.asset_category);
    if (categoryExists) {
      els.assetCategorySelect.value = request.asset_category;
      renderAssetOptions('__custom__', { resetCustom: true });
      const overrides = request.asset_overrides || {};
      els.assetLabelInput.value = job.asset?.label || request.asset_label || '';
      els.assetIdInput.value = job.asset?.id || request.asset_id_custom || '';
      if (job.asset?.cell) {
        els.specWidth.value = job.asset.cell[0];
        els.specHeight.value = job.asset.cell[1];
      }
      if (job.asset?.frames) els.specFrames.value = job.asset.frames;
      if (job.asset?.max_colors) els.specColors.value = job.asset.max_colors;
      if (overrides.width) els.specWidth.value = overrides.width;
      if (overrides.height) els.specHeight.value = overrides.height;
      if (overrides.frames) els.specFrames.value = overrides.frames;
      if (overrides.max_colors) els.specColors.value = overrides.max_colors;
      if (overrides.animation) els.specAnimation.value = overrides.animation;
      updateAssetSpec();
    }
  } else if (assetId && [...els.assetSelect.options].some((option) => option.value === assetId)) {
    els.assetSelect.value = assetId;
    updateAssetSpec();
  }
  els.idea.value = job.idea || '';
  applyProviderAndModel(request.provider || job.provider?.name || '', request.model || job.provider?.model || '');
  const legacyAttempts = Number(request.candidates || 5) * Number(request.rounds || 1);
  els.candidates.value = normalizeNumberInput(Math.min(5, legacyAttempts || 5), 5);
  els.minValid.value = normalizeNumberInput(Math.min(5, Number(request.min_valid) || 2), 2);
  els.rounds.value = '1';
  els.useLlm.checked = request.use_llm !== undefined ? Boolean(request.use_llm) : true;
  els.rembg.checked = Boolean(request.use_rembg);
  els.autoInstall.checked = Boolean(request.auto_install);
  els.targetInput.value = job.installed?.target_root || job.install?.target_root || request.target || '';
  els.uploadInput.value = '';
  renderUploadList();

  const jobReferences = Array.isArray(job.references) ? job.references : [];
  let matchedBuiltin = 0;
  els.referenceList.querySelectorAll('input[type="checkbox"]').forEach((input) => {
    const matched = jobReferences.some((reference) => {
      const value = String(reference);
      return value === input.value || value.endsWith(`/${input.value}`);
    });
    input.checked = matched;
    if (matched) matchedBuiltin += 1;
  });
  const uploadedCount = Math.max(0, jobReferences.length - matchedBuiltin);
  els.referenceHistoryNote.hidden = uploadedCount === 0;
  els.referenceHistoryNote.textContent = uploadedCount
    ? `历史任务包含 ${uploadedCount} 张上传参考图。浏览器无法把文件回填到上传框；如需保留它们，请直接使用该任务的“再次生成”。`
    : '';
  els.formError.hidden = true;
  els.formError.textContent = '';
  return true;
}

async function selectJob(jobId, { backfillForm = false } = {}) {
  state.selectedJobId = jobId;
  renderJobList();
  const loaded = await loadSelectedJob();
  if (!loaded || state.selectedJobId !== jobId || !state.selectedJob) return;
  if (backfillForm) {
    if (state.backfilledJobId === jobId) return;
    const applied = await backfillFormFromJob(state.selectedJob);
    if (applied && state.selectedJobId === jobId) {
      state.backfilledJobId = jobId;
      toast('已把历史任务参数回填到左侧表单');
    }
  }
}

async function applySelectedJobToForm() {
  if (!state.selectedJob) return;
  const jobId = state.selectedJob.id;
  const applied = await backfillFormFromJob(state.selectedJob);
  if (applied && state.selectedJobId === jobId) {
    state.backfilledJobId = jobId;
    toast('已用当前任务参数填充左侧表单');
  }
}

function setBadge(element, status) {
  element.textContent = statusLabel(status);
  element.className = `status-badge ${statusClass(status)}`;
}

function renderWarnings(job) {
  const messages = [];
  if (job.error) messages.push(job.error);
  for (const warning of job.warnings || []) messages.push(warning);
  if (job.manual_override?.candidate_id) {
    messages.push(`人工捞回：${job.manual_override.candidate_id} 未通过自动质检，已由你手动批准；安装时会记录人工覆盖标记。`);
  }
  const signature = JSON.stringify(messages);
  if (signature === state.warningsSignature) return;
  state.warningsSignature = signature;
  els.detailWarnings.hidden = messages.length === 0;
  els.detailWarnings.innerHTML = messages.map((message) => `<div>${esc(message)}</div>`).join('');
}

function renderInstallResult(job) {
  const record = job.installed || job.install;
  if (!record) {
    els.installResult.hidden = true;
    els.installResult.innerHTML = '';
    return;
  }
  els.installResult.hidden = false;
  els.installResult.classList.remove('is-error');
  els.installResult.innerHTML = `
    <strong>资源已安装：${esc(record.asset_id || job.asset?.id || '')}</strong><br />
    ${esc(record.file || '')}<br />
    目标目录 ${esc(record.target_root || '')}，${esc(formatBytes(record.bytes || 0))}`;
}

function candidateIssueMarkup(candidate) {
  const issues = candidate.issues || [];
  if (!issues.length) return '<p class="candidate-issues is-clear">程序 QA 与自动审稿通过</p>';
  return `<ul class="candidate-issues">${issues.map((issue) => `<li>${esc(issue)}</li>`).join('')}</ul>`;
}

function candidateCardMarkup(candidate, job) {
  const selected = job.selected === candidate.id;
  const recommended = job.recommended === candidate.id;
  const valid = Boolean(candidate.valid);
  const installed = job.status === 'installed';
  const urls = candidate.urls || {};
  const salvageable = !valid && Boolean(urls.strip) && !installed;
  const preview = urls.preview
    ? `<img src="${esc(urls.preview)}" alt="${esc(candidate.id)} 预览" loading="lazy" />`
    : '<span class="candidate-placeholder">暂无预览</span>';
  const links = [
    urls.raw ? `<a class="text-link" href="${esc(urls.raw)}" target="_blank" rel="noreferrer">原始图</a>` : '',
    urls.master ? `<a class="text-link" href="${esc(urls.master)}" target="_blank" rel="noreferrer">母图</a>` : '',
    urls.strip ? `<a class="text-link" href="${esc(urls.strip)}" target="_blank" rel="noreferrer">帧条</a>` : '',
  ].filter(Boolean).join('');
  const buttonLabel = selected ? '当前已选' : valid ? '选择并批准' : '人工捞回并批准';
  const buttonClass = valid ? 'button button-secondary' : 'button button-warning';
  const approvable = !selected && !installed && (valid || salvageable);
  const overrideNote = !valid
    ? (selected && job.manual_override?.candidate_id === candidate.id
      ? '<p class="candidate-override-note">已人工捞回；安装后会在 manifest 中标记人工覆盖来源。</p>'
      : salvageable
        ? '<p class="candidate-override-note">未通过自动质检，可人工捞回并安装；不会重新通过自动 QA。</p>'
        : '')
    : '';
  return `
    <article class="candidate-card${selected ? ' is-selected' : ''}${recommended ? ' is-recommended' : ''}">
      <div class="candidate-preview">${preview}</div>
      <div class="candidate-body">
        <div class="candidate-head">
          <span class="candidate-head-main">
            <strong>${esc(candidate.id)}</strong>
            ${recommended ? '<span class="candidate-recommend">推荐</span>' : ''}
          </span>
          <span class="status-badge ${statusClass(candidate.status)}">${esc(statusLabel(candidate.status))}</span>
        </div>
        <div class="candidate-score">评分 ${Number(candidate.score || 0).toFixed(1)}</div>
        <p class="candidate-meta">尝试 ${esc(candidate.attempt ?? '-')} · seed ${esc(candidate.seed ?? '-')} · ${esc(candidate.provider || '-')} · ${esc(candidate.model || '-')}</p>
        ${candidateIssueMarkup(candidate)}
        ${overrideNote}
        <div class="candidate-links">${links || '<span class="field-help">暂无文件链接</span>'}</div>
        <div class="candidate-actions">
          <button class="${buttonClass}" type="button" data-action="approve" data-candidate="${esc(candidate.id)}" data-force="${valid ? 'false' : 'true'}" ${approvable ? '' : 'disabled'}>${buttonLabel}</button>
        </div>
      </div>
    </article>`;
}

function renderCandidates(job) {
  const candidates = job.candidates || [];
  const signature = JSON.stringify({
    id: job.id,
    status: job.status,
    selected: job.selected || null,
    recommended: job.recommended || null,
    candidates,
  });
  if (signature !== state.candidatesSignature) {
    state.candidatesSignature = signature;
    els.candidateGrid.innerHTML = candidates.map((candidate) => candidateCardMarkup(candidate, job)).join('');
  }
  const waiting = !candidates.length && (job.status === 'queued' || job.status === 'running');
  const failedEmpty = !candidates.length && job.status === 'failed';
  els.candidateEmpty.hidden = !(waiting || failedEmpty || !candidates.length);
  if (waiting) {
    els.candidateEmpty.textContent = job.status === 'queued'
      ? '任务正在排队，等待生成工作线程。'
      : '任务正在运行，候选生成后会出现在这里。';
  } else if (failedEmpty) {
    els.candidateEmpty.textContent = '任务失败，未生成可用候选。请查看上方错误信息。';
  } else if (!candidates.length) {
    els.candidateEmpty.textContent = '该任务暂无候选结果。';
  }
}

function renderDetail() {
  const job = state.selectedJob;
  if (!job) {
    els.detailEmpty.hidden = false;
    els.detailContent.hidden = true;
    state.renderedJobId = null;
    return;
  }
  const isNewJob = state.renderedJobId !== job.id;
  state.renderedJobId = job.id;
  els.detailEmpty.hidden = true;
  els.detailContent.hidden = false;

  els.detailAsset.textContent = `${job.asset?.label || job.asset?.id || '未命名'} · ${job.asset?.id || ''}`;
  setBadge(els.detailStatus, job.status);
  els.detailId.textContent = job.id;
  els.detailTime.textContent = formatTime(job.created_at);
  els.detailIdea.textContent = job.idea || job.asset?.subject || '未填写额外想法';
  els.detailProvider.textContent = `${job.provider?.name || '-'} / ${job.provider?.model || '-'}`;
  els.detailSpec.textContent = job.asset ? `${job.asset.cell[0]}×${job.asset.cell[1]} · ${job.asset.frames} 帧 · ${job.asset.max_colors} 色` : '-';
  const candidates = job.candidates || [];
  const attemptInfo = jobAttemptInfo(job);
  els.detailProgress.textContent = attemptInfo.historicalOverflow
    ? `历史 ${attemptInfo.attempts} 张 · ${attemptInfo.valid} 有效`
    : `${attemptInfo.attempts}/${attemptInfo.maxAttempts} 尝试 · ${attemptInfo.valid} 有效`;
  els.detailProgress.title = attemptInfo.target ? `有效目标：${attemptInfo.target} 张` : '';
  els.attemptMeter.innerHTML = attemptSegmentsMarkup(job);
  els.attemptMeter.setAttribute(
    'aria-label',
    `最多尝试 ${attemptInfo.maxAttempts} 张，已尝试 ${attemptInfo.attempts} 张，有效 ${attemptInfo.valid} 张`,
  );
  els.candidateCountNote.textContent = candidates.length ? `${candidates.length} 张 · ${attemptInfo.valid} 有效` : '';
  els.detailRecommended.textContent = job.recommended || '暂无';
  els.selectedCandidateLabel.textContent = job.selected
    ? (job.manual_override?.candidate_id === job.selected ? `${job.selected} · 人工捞回` : job.selected)
    : '尚未选择';
  els.approveRecommended.disabled = !job.recommended || job.selected === job.recommended || job.status === 'installed';
  els.installButton.disabled = !job.selected || Boolean(job.is_active);
  els.rerunButton.disabled = Boolean(job.is_active);
  els.validateButton.disabled = false;
  els.applyJobButton.disabled = false;

  if (isNewJob) {
    els.validationResult.hidden = true;
    els.validationResult.innerHTML = '';
    els.installTarget.value = job.installed?.target_root || job.install?.target_root || job.request?.target || '';
  }

  renderWarnings(job);
  renderInstallResult(job);
  els.contactSheetLink.hidden = !job.contact_sheet_url;
  if (job.contact_sheet_url) els.contactSheetLink.href = job.contact_sheet_url;
  renderCandidates(job);
  renderTrace(job);
}

function renderValidation(result) {
  els.validationResult.hidden = false;
  els.validationResult.classList.toggle('is-error', !result.valid);
  const title = result.valid ? '资源包校验通过' : '资源包校验失败';
  const summary = `${title} · ${result.asset_count || 0} 个资产 · ${result.root || ''}`;
  const rows = (result.assets || []).map((item) => {
    const size = item.size ? `${item.size[0]}×${item.size[1]}` : '-';
    const issues = (item.issues || []).join('；');
    return `<div>${item.valid ? 'PASS' : 'FAIL'} · ${esc(item.id)} · ${esc(size)} · ${esc(item.bytes ?? '-')} bytes · ${esc(issues)}</div>`;
  }).join('');
  const errors = (result.errors || []).map((error) => `<div>ERROR · ${esc(error)}</div>`).join('');
  els.validationResult.innerHTML = `<strong>${esc(summary)}</strong><div class="validation-assets">${rows}${errors}</div>`;
}

function traceEndpoint(event) {
  const request = event.request || {};
  const raw = request.endpoint || request.url || request.method || '';
  if (!raw) return event.step || '';
  let endpoint = String(raw);
  try {
    if (endpoint.startsWith('http://') || endpoint.startsWith('https://')) {
      endpoint = new URL(endpoint).pathname;
    }
  } catch {
    // Keep the original endpoint if it is not a parseable absolute URL.
  }
  return [request.method, endpoint].filter(Boolean).join(' ');
}

function renderTrace(job) {
  const events = state.traceEvents || [];
  els.traceCount.textContent = `${events.length} 步`;
  const last = events[events.length - 1];
  const signature = last ? `${events.length}:${last.id}:${last.status}:${job.status}` : `0:${job.status}`;
  if (signature === state.traceSignature) return;
  state.traceSignature = signature;
  if (!events.length) {
    els.traceList.innerHTML = `<div class="inline-empty">${job.status === 'queued' || job.status === 'running'
      ? '等待任务启动，第一步请求参数会显示在这里。'
      : '此任务没有请求追踪记录。'}</div>`;
    return;
  }
  if ((job.status === 'queued' || job.status === 'running') && last) {
    state.openTraceIds.add(last.id);
  }
  els.traceList.innerHTML = events.map((event) => {
    const requestJson = JSON.stringify(event.request ?? null, null, 2);
    const responseJson = JSON.stringify(event.response ?? null, null, 2);
    const endpoint = traceEndpoint(event);
    const duration = event.duration_ms == null ? '' : `${Math.round(Number(event.duration_ms))} ms`;
    const open = state.openTraceIds.has(event.id) ? ' open' : '';
    const error = event.error
      ? `<div class="trace-error"><strong>错误</strong>${esc(event.error)}</div>`
      : '';
    return `
      <details class="trace-item${endpoint ? ' has-endpoint' : ''}" data-trace-id="${esc(event.id)}"${open}>
        <summary>
          <span class="trace-seq">#${String(event.seq || 0).padStart(3, '0')}</span>
          <span class="trace-label" title="${esc(event.step || '')}">${esc(event.label || event.step || '请求步骤')}</span>
          <span class="status-badge ${statusClass(event.status)}">${esc(statusLabel(event.status))}</span>
          <span class="trace-endpoint" title="${esc(endpoint)}">${esc(endpoint || '')}</span>
          <span class="trace-duration">${esc(duration)}</span>
        </summary>
        <div class="trace-body">
          <div class="trace-block"><h4>请求参数</h4><pre>${esc(requestJson)}</pre></div>
          <div class="trace-block"><h4>返回 / 结果</h4><pre>${esc(responseJson)}</pre></div>
          ${error}
        </div>
      </details>`;
  }).join('');
  els.traceList.querySelectorAll('details[data-trace-id]').forEach((detail) => {
    detail.addEventListener('toggle', () => {
      if (detail.open) state.openTraceIds.add(detail.dataset.traceId);
      else state.openTraceIds.delete(detail.dataset.traceId);
    });
  });
}

async function approveCandidate(candidateId, { force = false } = {}) {
  if (!state.selectedJobId) return;
  try {
    const job = await api(`/api/jobs/${encodeURIComponent(state.selectedJobId)}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ candidate: candidateId, force }),
    });
    await loadSelectedJob({ silent: true });
    await refreshJobs({ silent: true });
    markSynced();
    toast(force
      ? `已人工捞回 ${job.approved_candidate || candidateId}，可以安装到资源包`
      : `已批准 ${job.approved_candidate || candidateId}`);
  } catch (error) {
    toast(`批准失败：${error.message}`, true);
  }
}

async function installSelected() {
  if (!state.selectedJobId) return;
  const target = els.installTarget.value.trim();
  els.installButton.disabled = true;
  try {
    const job = await api(`/api/jobs/${encodeURIComponent(state.selectedJobId)}/install`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: target || null }),
    });
    await loadSelectedJob({ silent: true });
    await refreshJobs({ silent: true });
    markSynced();
    toast(`已安装 ${job.asset?.id || ''}`);
  } catch (error) {
    toast(`安装失败：${error.message}`, true);
  } finally {
    if (state.selectedJob) els.installButton.disabled = !state.selectedJob.selected || Boolean(state.selectedJob.is_active);
  }
}

async function rerunSelected() {
  if (!state.selectedJobId) return;
  els.rerunButton.disabled = true;
  try {
    const job = await api(`/api/jobs/${encodeURIComponent(state.selectedJobId)}/rerun`, { method: 'POST' });
    state.selectedJobId = job.id;
    state.selectedJob = job;
    state.renderedJobId = null;
    await refreshJobs({ silent: true });
    await selectJob(job.id);
    markSynced();
    toast('已提交新的生成任务');
  } catch (error) {
    toast(`再次生成失败：${error.message}`, true);
  } finally {
    els.rerunButton.disabled = Boolean(state.selectedJob?.is_active);
  }
}

async function validateCurrentPack() {
  els.validateButton.disabled = true;
  try {
    const root = els.installTarget.value.trim() || state.selectedJob?.installed?.target_root || state.selectedJob?.request?.target || null;
    const result = await api('/api/validate-pack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ root }),
    });
    renderValidation(result);
    toast(result.valid ? '资源包校验通过' : '资源包校验失败', !result.valid);
  } catch (error) {
    toast(`校验失败：${error.message}`, true);
  } finally {
    els.validateButton.disabled = false;
  }
}

async function submitJob(event) {
  event.preventDefault();
  if (state.submitting) return;
  els.formError.hidden = true;
  els.formError.textContent = '';
  const maxAttempts = Math.min(5, Math.max(1, Math.round(Number(els.candidates.value) || 5)));
  const targetValid = Math.min(5, Math.max(1, Math.round(Number(els.minValid.value) || 2)));
  if (targetValid > maxAttempts) {
    els.formError.textContent = `有效目标（${targetValid}）不能大于最多尝试张数（${maxAttempts}）`;
    els.formError.hidden = false;
    return;
  }
  state.submitting = true;
  els.submitButton.disabled = true;
  els.submitButton.textContent = '提交任务中...';
  try {
    const formData = new FormData();
    const isCustom = els.assetSelect.value === '__custom__';
    const category = currentCategory();
    if (isCustom) {
      if (!category) throw new Error('请选择素材分类');
      const overrides = {
        width: numericInputValue(els.specWidth, category.cell[0]),
        height: numericInputValue(els.specHeight, category.cell[1]),
        frames: numericInputValue(els.specFrames, category.frames),
        max_colors: numericInputValue(els.specColors, category.max_colors),
        animation: els.specAnimation.value,
      };
      formData.append('asset_mode', 'custom');
      formData.append('asset', category.id);
      formData.append('asset_category', category.id);
      formData.append('asset_label', els.assetLabelInput.value.trim() || category.label);
      formData.append('asset_id_custom', els.assetIdInput.value.trim());
      formData.append('asset_overrides', JSON.stringify(overrides));
    } else {
      formData.append('asset_mode', 'preset');
      formData.append('asset', els.assetSelect.value);
      formData.append('asset_category', els.assetCategorySelect.value);
    }
    formData.append('idea', els.idea.value.trim());
    formData.append('provider', els.providerSelect.value);
    formData.append('model', els.modelInput.value.trim());
    formData.append('candidates', String(maxAttempts));
    formData.append('min_valid', String(targetValid));
    formData.append('rounds', '1');
    formData.append('use_llm', String(els.useLlm.checked));
    formData.append('use_rembg', String(els.rembg.checked));
    formData.append('auto_install', String(els.autoInstall.checked));
    formData.append('target', els.targetInput.value.trim());
    const referenceIds = [...els.referenceList.querySelectorAll('input[type="checkbox"]:checked')].map((input) => input.value);
    formData.append('reference_ids', JSON.stringify(referenceIds));
    for (const file of els.uploadInput.files) formData.append('uploads', file, file.name);

    const job = await api('/api/jobs', { method: 'POST', body: formData });
    if (isCustom) {
      const latestMeta = await api('/api/meta');
      state.meta.assets = latestMeta.assets;
      state.meta.categories = latestMeta.categories;
      renderCategoryOptions({
        preferredCategory: job.request?.asset_category || category.id,
        preferredAsset: job.asset?.id || null,
      });
    }
    state.selectedJobId = job.id;
    state.selectedJob = job;
    state.renderedJobId = null;
    await refreshJobs({ silent: true });
    await selectJob(job.id);
    markSynced();
    toast('任务已提交，正在后台生成');
  } catch (error) {
    els.formError.textContent = error.message;
    els.formError.hidden = false;
  } finally {
    state.submitting = false;
    els.submitButton.disabled = false;
    els.submitButton.textContent = '开始生成';
  }
}

async function refreshAll({ manual = false } = {}) {
  if (state.polling || state.refreshing) {
    if (manual) toast('正在同步，请稍候');
    return false;
  }
  state.refreshing = true;
  if (manual) {
    els.refresh.disabled = true;
    els.refresh.textContent = '刷新中...';
    setSyncStatus('syncing', '手动刷新中...');
  }
  try {
    const jobsOk = await refreshJobs({ silent: !manual });
    const detailOk = state.selectedJobId ? await loadSelectedJob({ silent: !manual }) : true;
    const ok = jobsOk && detailOk;
    if (ok) markSynced();
    else setSyncStatus('error', '同步失败');
    if (manual) toast(ok ? '任务与详情已刷新' : '刷新失败，请检查本地服务', !ok);
    return ok;
  } catch (error) {
    setSyncStatus('error', '同步失败');
    if (manual) toast(`刷新失败：${error.message}`, true);
    return false;
  } finally {
    state.refreshing = false;
    if (manual) {
      els.refresh.disabled = false;
      els.refresh.textContent = '刷新任务';
    }
  }
}

async function poll({ force = false } = {}) {
  if (state.polling || state.refreshing || document.hidden) return;
  const hasActive = hasActiveJobs();
  const now = Date.now();
  if (!force && !hasActive && now - state.lastPollAt < IDLE_POLL_MS) return;
  state.polling = true;
  state.lastPollAt = now;
  setSyncStatus('syncing', hasActive ? '自动同步中...' : '检查新任务...');
  try {
    const jobsOk = await refreshJobs({ silent: true });
    const detailOk = state.selectedJobId ? await loadSelectedJob({ silent: true }) : true;
    if (jobsOk && detailOk) markSynced();
    else setSyncStatus('error', '同步失败');
  } catch (error) {
    console.error(error);
    setSyncStatus('error', '同步失败');
  } finally {
    state.polling = false;
  }
}

async function loadMeta() {
  const meta = await api('/api/meta');
  state.meta = meta;
  els.version.textContent = `v${meta.version}`;
  renderCategoryOptions();
  renderProviderOptions();
  renderReferences();
  if (meta.llm) {
    const models = `Brief ${meta.llm.brief_model || meta.llm.model} · Judge ${meta.llm.judge_model || meta.llm.model}`;
    els.llmStatusNote.textContent = meta.llm.configured
      ? `${meta.llm.provider} · ${models} · 已就绪`
      : `${meta.llm.provider} · ${models} · 未检测到密钥，将回退模板`;
  }
}

function bindEvents() {
  els.form.addEventListener('submit', submitJob);
  els.assetCategorySelect.addEventListener('change', () => {
    const wasCustom = els.assetSelect.value === '__custom__';
    renderAssetOptions(wasCustom ? '__custom__' : null, { resetCustom: wasCustom });
  });
  els.assetSelect.addEventListener('change', () => {
    applyAssetSelection({ resetCustom: els.assetSelect.value === '__custom__' });
  });
  for (const input of [
    els.assetLabelInput,
    els.assetIdInput,
    els.specWidth,
    els.specHeight,
    els.specFrames,
    els.specColors,
  ]) {
    input.addEventListener('input', updateAssetSpec);
  }
  els.specAnimation.addEventListener('change', updateAssetSpec);
  els.providerSelect.addEventListener('change', () => updateProviderUI(true));
  els.modelTrigger.addEventListener('click', () => {
    if (state.modelMenu.open) closeModelMenu(false);
    else openModelMenu();
  });
  els.modelTrigger.addEventListener('keydown', (event) => {
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !state.modelMenu.open) {
      event.preventDefault();
      openModelMenu();
    }
  });
  els.modelSearch.addEventListener('input', refreshModelSearch);
  els.modelSearch.addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      updateModelActive(state.modelMenu.activeIndex + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      updateModelActive(state.modelMenu.activeIndex - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      updateModelActive(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      updateModelActive(state.modelMenu.options.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const active = state.modelMenu.options[state.modelMenu.activeIndex];
      if (active) {
        chooseModelOption(active);
      } else {
        const customId = els.modelSearch.value.trim();
        if (customId) chooseModelOption(unlistedModelOption(customId, { isCustom: true }));
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeModelMenu(true);
    } else if (event.key === 'Tab') {
      closeModelMenu(false);
    }
  });
  els.modelSearchClear.addEventListener('click', () => {
    els.modelSearch.value = '';
    els.modelSearchClear.hidden = true;
    refreshModelSearch();
    els.modelSearch.focus();
  });
  els.modelOptions.addEventListener('click', (event) => {
    const row = event.target.closest('.model-option');
    if (!row) return;
    chooseModelOption(state.modelMenu.options[Number(row.dataset.index)]);
  });
  els.modelOptions.addEventListener('pointermove', (event) => {
    const row = event.target.closest?.('.model-option');
    if (!row) return;
    const index = Number(row.dataset.index);
    if (index !== state.modelMenu.activeIndex) updateModelActive(index, false);
  });
  document.addEventListener('pointerdown', (event) => {
    if (state.modelMenu.open && !els.modelPicker.contains(event.target)) closeModelMenu(false);
  });
  window.addEventListener('resize', () => {
    if (state.modelMenu.open) positionModelPopover();
  });
  window.addEventListener('scroll', () => {
    if (state.modelMenu.open) positionModelPopover();
  }, true);
  els.uploadInput.addEventListener('change', () => {
    renderUploadList();
    els.referenceHistoryNote.hidden = true;
  });
  els.refresh.addEventListener('click', () => {
    void refreshAll({ manual: true });
  });
  els.applyJobButton.addEventListener('click', () => {
    void applySelectedJobToForm();
  });
  els.jobList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-job-id]');
    if (button) selectJob(button.dataset.jobId, { backfillForm: true });
  });
  els.candidateGrid.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="approve"]');
    if (button && !button.disabled) {
      approveCandidate(button.dataset.candidate, { force: button.dataset.force === 'true' });
    }
  });
  els.approveRecommended.addEventListener('click', () => {
    if (state.selectedJob?.recommended) approveCandidate(state.selectedJob.recommended);
  });
  els.installButton.addEventListener('click', installSelected);
  els.rerunButton.addEventListener('click', rerunSelected);
  els.validateButton.addEventListener('click', validateCurrentPack);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      state.lastPollAt = 0;
      void poll({ force: true });
    }
  });
}

async function boot() {
  bindEvents();
  renderJobList();
  try {
    await loadMeta();
  } catch (error) {
    els.formError.textContent = `加载配置失败：${error.message}`;
    els.formError.hidden = false;
    toast('Web 控制台无法读取项目配置', true);
    return;
  }
  setSyncStatus('syncing', '正在同步...');
  const ok = await refreshJobs();
  if (ok) markSynced();
  else setSyncStatus('error', '同步失败');
  window.setInterval(() => {
    void poll();
  }, ACTIVE_POLL_MS);
  if (hasActiveJobs()) void poll({ force: true });
}

void boot();
