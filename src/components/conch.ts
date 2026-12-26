import * as bridge from '../app/domain/bridge';
import type { ConchFailure, ConchMessage, ConchStatus, Settings } from '../app/domain/model';
import { el, ICON } from '../app/lib/dom';
import { conchIconSvg } from '../app/theme/logo';
import { getCurrentWindow } from '@tauri-apps/api/window';

export interface ConchController { focusInput: () => void; close: () => void; }

const ERROR_ACTIONS: Record<string, { label: string; action: 'settings' | 'retry' | 'wait' }> = {
  'invalid-key': { label: '检查密钥', action: 'settings' },
  'invalid-key-format': { label: '检查密钥', action: 'settings' },
  'no-key': { label: '去设置', action: 'settings' },
  'key-required': { label: '去填密钥', action: 'settings' },
  'keychain-unavailable': { label: '去设置', action: 'settings' },
  'model-not-found': { label: '换一个模型', action: 'settings' },
  'invalid-model': { label: '换一个模型', action: 'settings' },
  'empty-models': { label: '手工填模型', action: 'settings' },
  'invalid-base-url': { label: '检查地址', action: 'settings' },
  'bad-image': { label: '换一张图', action: 'wait' },
  'quota-exceeded': { label: '稍后再试', action: 'wait' },
  'rate-limited': { label: '重试', action: 'retry' },
  'timeout': { label: '重试', action: 'retry' },
  'offline': { label: '重试', action: 'retry' },
  'server-error': { label: '稍后再试', action: 'wait' },
  'bad-response': { label: '重试', action: 'retry' },
  'bad-request': { label: '重试', action: 'retry' },
  'api-error': { label: '稍后再试', action: 'wait' },
  'demo-only': { label: '去设置', action: 'settings' },
};

/** Mount the single 380×500 conch window. `preview` renders the browser demo frame. */
export async function mountConch(root: HTMLElement, options: { preview?: boolean } = {}): Promise<ConchController> {
  const preview = options.preview === true;
  document.documentElement.dataset['view'] = 'conch';
  root.innerHTML = `<style>${css}</style>`;

  const mark = el('span', { class: 'conch-mark', 'aria-hidden': 'true' });
  mark.innerHTML = conchIconSvg(32);
  const dot = el('span', { class: 'conch-dot', 'aria-hidden': 'true' });
  const title = el('div', { class: 'conch-lockup' }, [
    el('strong', {}, ['神奇海螺']),
    el('small', {}, ['TIDE SHELL', preview ? ' · 演示' : '']),
  ]);
  const subtitle = title.querySelector('small')!;
  const newBtn = el('button', { type: 'button', class: 'conch-tool conch-new', hidden: true }, ['新对话']);
  const settingsBtn = el('button', { type: 'button', class: 'conch-icon-btn', 'aria-label': '海螺与模型设置', title: '海螺与模型设置' });
  settingsBtn.innerHTML = ICON('gear');
  const closeBtn = el('button', { type: 'button', class: 'conch-icon-btn conch-close', 'aria-label': '合上海螺窗', title: '合上' });
  closeBtn.innerHTML = ICON('close');
  const titlebar = el('header', { class: 'conch-titlebar' }, [
    mark, dot, title,
    el('div', { class: 'conch-actions' }, [newBtn, settingsBtn, closeBtn]),
  ]);
  const empty = el('p', { class: 'conch-empty' }, ['把想问的话，轻轻放进来。']);
  const guide = el('div', { class: 'conch-guide', hidden: true }, [
    el('span', { class: 'guide-glyph', 'aria-hidden': 'true' }, ['潮']),
    el('p', { class: 'guide-title' }, ['海螺还没连上服务，三步就能开口：']),
    el('ol', { class: 'guide-steps' }, [
      el('li', {}, [el('b', {}, ['填 Base URL']), '——任意 OpenAI 兼容接口，通常到 /v1']),
      el('li', {}, [el('b', {}, ['填 API Key、选模型']), '——密钥可留空，模型可自动获取']),
      el('li', {}, [el('b', {}, ['保存并测试']), '——通过后回来轻点海螺']),
    ]),
    el('button', { type: 'button', class: 'conch-guide-btn' }, ['打开设置']),
  ]);
  const rows = el('div', { class: 'conch-rows' });
  const messages = el('div', { class: 'conch-messages', role: 'log', 'aria-live': 'polite', 'aria-label': '与神奇海螺的对话' }, [empty, guide, rows]);
  const input = el('textarea', { class: 'conch-input', rows: 2, placeholder: '写下想说的话……', 'aria-label': '写下想说的话' });
  const drafts = el('div', { class: 'conch-drafts', 'aria-label': '待发送图片' });
  const attachBtn = el('button', { type: 'button', class: 'conch-attach', 'aria-label': '添加图片（最多 3 张）', title: '添加图片（最多 3 张）' });
  attachBtn.innerHTML = ICON('image');
  const fileInput = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', multiple: true, class: 'sr-only', 'aria-label': '选择要发送的图片' });
  const statusLine = el('span', { class: 'conch-status-line', role: 'status', 'aria-live': 'polite' });
  const cancelBtn = el('button', { type: 'button', class: 'conch-cancel', hidden: true }, ['收回这句话']);
  const count = el('span', { class: 'conch-count' }, ['0 / 500']);
  const sendBtn = el('button', { type: 'button', class: 'conch-send' }, ['问一句']);
  const privacy = el('p', { class: 'conch-privacy' }, ['文字与图片会发送到你设置的 Base URL。']);
  const foot = el('div', { class: 'conch-foot' }, [
    el('div', { class: 'conch-input-wrap' }, [input, drafts]),
    el('div', { class: 'conch-controls' }, [attachBtn, fileInput, statusLine, cancelBtn, count, sendBtn]),
    privacy,
  ]);
  root.append(el('section', { class: `conch-window${preview ? ' conch-preview' : ''}`, role: 'dialog', 'aria-label': '神奇海螺' }, [titlebar, messages, foot]));

  let conchStatus: ConchStatus = bridge.mockConchStatus();
  let settings: Settings = await bridge.readSettings();
  let history: ConchMessage[] = [];
  let busy = false;
  let token = 0;
  let composing = false;
  let lastQuestion = '';
  let pendingBubble: HTMLElement | null = null;
  let pendingImages: string[] = [];
  let draftImages: string[] = [];
  let noticeTimer = 0;
  const reduced = () => settings.reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Dev-terminal diagnostics via web_diagnostics: states and counts only, no message text. */
  const trace = (message: string): void => {
    if (bridge.isTauri()) bridge.reportUiIssue('conch', new Error(message)); else console.info(`[conch] ${message}`);
  };
  const renderDrafts = (): void => {
    drafts.replaceChildren();
    drafts.hidden = draftImages.length === 0;
    draftImages.forEach((src, index) => {
      const remove = el('button', { type: 'button', class: 'conch-draft-x', 'aria-label': `移除第 ${index + 1} 张图片` }, ['×']);
      remove.addEventListener('click', () => {
        draftImages.splice(index, 1);
        renderDrafts();
        sendBtn.disabled = busy;
      });
      drafts.append(el('span', { class: 'conch-draft' }, [el('img', { src, alt: `待发送图片 ${index + 1}` }), remove]));
    });
    attachBtn.disabled = !conchStatus.configured || busy || draftImages.length >= bridge.CONCH_MAX_IMAGES;
  };
  /** Downscale to ≤1024px and JPEG-compress so a single image stays under 1 MB. */
  const compressImage = async (file: File): Promise<string> => {
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) throw new Error('不支持的图片格式');
    if (file.size > 12 * 1024 * 1024) throw new Error('图片太大了');
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale)), h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#0a2128'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bitmap, 0, 0, w, h);
      let data = canvas.toDataURL('image/jpeg', 0.82);
      if (data.length > 1_420_000) data = canvas.toDataURL('image/jpeg', 0.58);
      if (data.length > 1_420_000) throw new Error('图片压缩后仍超过 1 MB');
      return data;
    } finally { bitmap.close(); }
  };
  const addImages = async (files: File[]): Promise<void> => {
    const room = bridge.CONCH_MAX_IMAGES - draftImages.length;
    if (room <= 0) { setNotice(`一次最多带 ${bridge.CONCH_MAX_IMAGES} 张图片。`); return; }
    const skipped = files.length > room;
    let added = 0, failed = 0;
    for (const file of files.slice(0, room)) {
      try { draftImages.push(await compressImage(file)); added++; }
      catch { failed++; }
    }
    renderDrafts();
    sendBtn.disabled = busy;
    if (failed) setNotice('这张图片没能加入，请换一张小于 12 MB 的 PNG/JPEG/WebP/GIF。');
    else if (skipped) setNotice(`一次最多带 ${bridge.CONCH_MAX_IMAGES} 张图片，已添入前 ${added} 张。`);
    else if (added) setNotice(`已添好 ${added} 张图片。`);
  };

  const focusInput = (): void => {
    if (!conchStatus.configured) { guide.querySelector<HTMLButtonElement>('.conch-guide-btn')?.focus({ preventScroll: true }); return; }
    input.focus({ preventScroll: true });
  };
  const close = (): void => {
    token++;
    history = [];
    lastQuestion = '';
    pendingBubble = null;
    pendingImages = [];
    draftImages = [];
    busy = false;
    window.clearTimeout(noticeTimer);
    if (preview) {
      root.remove();
      window.dispatchEvent(new CustomEvent('lantern-conch-closed'));
    }
  };

  const setStatus = (next: ConchStatus): void => {
    conchStatus = next;
    dot.dataset['state'] = next.state;
    dot.setAttribute('aria-label', next.state === 'connected' ? '已连接' : next.state === 'needs-check' ? '需要检查' : '尚未配置');
    if (preview) subtitle.textContent = 'TIDE SHELL · 演示';
    const unconfigured = !next.configured;
    guide.hidden = !unconfigured;
    empty.hidden = unconfigured || history.length > 0;
    input.disabled = unconfigured || busy;
    sendBtn.disabled = busy;
    renderDrafts();
    if (unconfigured) statusLine.textContent = '';
  };
  const setBusy = (next: boolean): void => {
    busy = next;
    input.disabled = !conchStatus.configured || busy;
    sendBtn.disabled = busy;
    renderDrafts();
    cancelBtn.hidden = !busy;
    if (busy) {
      statusLine.replaceChildren(document.createTextNode('海螺在听'));
      if (!reduced()) {
        const dots = el('span', { class: 'conch-dots', 'aria-hidden': 'true' }, [el('i'), el('i'), el('i')]);
        statusLine.append(dots);
      } else {
        statusLine.append(document.createTextNode('……'));
      }
    } else if (conchStatus.configured) {
      statusLine.textContent = '';
    }
  };
  const setNotice = (message: string): void => {
    statusLine.textContent = message;
    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => { if (!busy) statusLine.textContent = ''; }, 3200);
  };
  const scrollBottom = (): void => { messages.scrollTop = messages.scrollHeight; };

  const clearError = (): void => { rows.querySelector('.conch-error')?.remove(); };
  const showError = (failure: ConchFailure): void => {
    const meta = ERROR_ACTIONS[failure.code] ?? { label: '重试', action: 'retry' as const };
    const text = failure.message || '这次没有收到回应，请稍后再试。';
    const detail = failure.retryAfter ? `${text}（约 ${failure.retryAfter} 秒后）` : text;
    const actionBtn = el('button', { type: 'button', class: 'conch-error-btn' }, [meta.label]);
    actionBtn.addEventListener('click', () => {
      if (meta.action === 'settings') void goSettings();
      else if (meta.action === 'retry' && lastQuestion && !busy) void send(lastQuestion);
      else setNotice('等一会儿再问吧。');
    });
    const bar = el('div', { class: 'conch-error', role: 'alert' }, [el('span', {}, [detail]), actionBtn]);
    rows.append(bar);
    scrollBottom();
  };
  const addBubble = (message: ConchMessage, withCopy = false): void => {
    const children: Node[] = [];
    if (message.images?.length) {
      const gallery = el('div', { class: 'conch-bubble-images' });
      for (const src of message.images) gallery.append(el('img', { src, alt: '随消息发送的图片' }));
      children.push(gallery);
    }
    const text = el('p', { class: 'conch-bubble-text' });
    text.textContent = message.text; // plain text only; never HTML or Markdown
    if (message.text) children.push(text);
    const bubble = el('div', { class: `conch-bubble ${message.role === 'user' ? 'from-user' : 'from-conch'}` }, children);
    if (withCopy) {
      const copy = el('button', { type: 'button', class: 'conch-copy', 'aria-label': '复制这段回答' }, ['复制']);
      copy.addEventListener('click', () => {
        void bridge.copyText(message.text).then(() => {
          copy.textContent = '已复制';
          window.setTimeout(() => { if (copy.isConnected) copy.textContent = '复制'; }, 1400);
        }).catch(() => setNotice('没能写入剪贴板。'));
      });
      bubble.append(copy);
    }
    rows.append(bubble);
    scrollBottom();
  };
  /** Shown under an answer the length limit cut short: one tap continues the reply. */
  const truncatedRow = (): HTMLElement => {
    const more = el('button', { type: 'button', class: 'conch-truncated-btn' }, ['继续说下去']);
    more.addEventListener('click', () => {
      more.closest('.conch-truncated')?.remove();
      void send('从刚才断掉的地方，接着说下去。');
    });
    return el('div', { class: 'conch-truncated' }, [el('span', {}, ['这条回答停在了长度上限。']), more]);
  };
  const resetConversation = (): void => {
    token++;
    history = [];
    lastQuestion = '';
    pendingBubble = null;
    pendingImages = [];
    draftImages = [];
    renderDrafts();
    busy = false;
    clearError();
    rows.replaceChildren();
    empty.hidden = !conchStatus.configured;
    newBtn.hidden = true;
    setBusy(false);
    statusLine.textContent = '';
    focusInput();
  };
  const send = async (override?: string): Promise<void> => {
    if (busy) { setNotice('海螺还在回答上一句，点「收回这句话」可以取消。'); return; }
    if (!conchStatus.configured) { setNotice('先去设置连上服务，海螺才能回话。'); return; }
    const text = (override ?? input.value).trim();
    const images = override ? [] : [...draftImages];
    if (!text && !images.length) { setNotice('先写一句话，或放一张图片。'); input.focus(); return; }
    if (text.length > bridge.CONCH_INPUT_LIMIT) { setNotice('一次最多 500 字，先分两句说吧。'); return; }
    clearError();
    if (!override) { input.value = ''; draftImages = []; count.textContent = `0 / ${bridge.CONCH_INPUT_LIMIT}`; renderDrafts(); }
    empty.hidden = true;
    lastQuestion = text;
    pendingImages = images;
    const message: ConchMessage = { role: 'user', text, ...(images.length ? { images } : {}) };
    history.push(message);
    addBubble(message);
    pendingBubble = rows.lastElementChild as HTMLElement;
    scrollBottom();
    newBtn.hidden = history.length < 2;
    const myToken = ++token;
    setBusy(true);
    trace(`send -> text=${text.length} images=${images.length} history=${history.length}`);
    if (preview) window.dispatchEvent(new CustomEvent('lantern-conch-busy', { detail: true }));
    try {
      const answer = await bridge.askConch(history.map(m => ({ ...m })));
      if (myToken !== token) return; // cancelled or closed while in flight
      pendingBubble = null;
      trace(`send <- answered chars=${answer.text.length} truncated=${answer.truncated}`);
      history.push({ role: 'conch', text: answer.text });
      addBubble(history[history.length - 1]!, true);
      if (answer.truncated) rows.append(truncatedRow());
      newBtn.hidden = history.length < 2;
      setBusy(false);
    } catch (error) {
      if (myToken !== token) return;
      pendingBubble = null;
      draftImages = [...pendingImages];
      renderDrafts();
      const failure = (error && typeof error === 'object' && 'code' in error
        ? error as ConchFailure
        : { code: 'api-error', message: '这次没有收到回应，请稍后再试。' });
      setBusy(false);
      trace(`send <- failed code=${failure.code}`);
      showError(failure);
    } finally {
      if (preview) window.dispatchEvent(new CustomEvent('lantern-conch-busy', { detail: false }));
    }
  };
  const cancel = (): void => {
    if (!busy) return;
    token++;
    busy = false;
    pendingBubble?.remove();
    pendingBubble = null;
    if (history.length && history[history.length - 1]!.role === 'user' && history[history.length - 1]!.text === lastQuestion) history.pop();
    draftImages = [...pendingImages];
    pendingImages = [];
    renderDrafts();
    empty.hidden = !conchStatus.configured || history.length > 0;
    newBtn.hidden = history.length < 2;
    void bridge.cancelConch().catch(() => {});
    setBusy(false);
    setNotice('已收回这句话。');
  };
  const goSettings = async (): Promise<void> => {
    if (preview) {
      location.href = '/?view=settings&section=conch';
      return;
    }
    await bridge.hideConchWindow();
    await bridge.openSettingsSection('conch');
  };

  // Titlebar drag (frameless third window), never stealing clicks from action buttons.
  titlebar.addEventListener('pointerdown', event => {
    if ((event.target as HTMLElement).closest('button')) return;
    void bridge.windowAction('drag');
  });
  newBtn.addEventListener('click', resetConversation);
  settingsBtn.addEventListener('click', () => void goSettings());
  guide.querySelector<HTMLButtonElement>('.conch-guide-btn')!.addEventListener('click', () => void goSettings());
  closeBtn.addEventListener('click', () => {
    trace('close clicked');
    if (preview) { close(); return; }
    // Native CloseRequested hides the window and emits conch-closed; the
    // fallback keeps 合上 working even if the close IPC path hiccups.
    getCurrentWindow().close().catch(error => {
      trace(`close fell back to hide: ${String(error)}`);
      void bridge.hideConchWindow().then(() => window.dispatchEvent(new CustomEvent('lantern-conch-closed')));
    });
  });
  cancelBtn.addEventListener('click', cancel);
  sendBtn.addEventListener('click', () => { trace('send clicked'); void send(); });
  attachBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => { void addImages([...fileInput.files ?? []]); fileInput.value = ''; });
  input.addEventListener('paste', event => {
    const files = [...(event.clipboardData?.files ?? [])].filter(file => file.type.startsWith('image/'));
    if (files.length) { event.preventDefault(); void addImages(files); }
  });
  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => {
    composing = false;
    if (input.value.length > bridge.CONCH_INPUT_LIMIT) input.value = input.value.slice(0, bridge.CONCH_INPUT_LIMIT);
    count.textContent = `${input.value.length} / ${bridge.CONCH_INPUT_LIMIT}`;
    sendBtn.disabled = busy;
  });
  input.addEventListener('input', () => {
    if (!composing && input.value.length > bridge.CONCH_INPUT_LIMIT) input.value = input.value.slice(0, bridge.CONCH_INPUT_LIMIT);
    count.textContent = `${input.value.length} / ${bridge.CONCH_INPUT_LIMIT}`;
    sendBtn.disabled = busy;
  });
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey) return;
    // IME safety: the Enter that commits composition must never send. WKWebView
    // additionally reports keyCode 229 on the keydown right after compositionend.
    if (event.isComposing || composing || event.keyCode === 229) {
      trace(`enter swallowed by IME (isComposing=${event.isComposing} composing=${composing} keyCode=${event.keyCode})`);
      return;
    }
    event.preventDefault();
    trace('enter pressed, sending');
    void send();
  });

  // Status is re-read from the native side every time the window is summoned:
  // a missed push event must never leave the conch stuck on a stale state.
  const refreshStatus = async (): Promise<void> => {
    const next = await bridge.getConchStatus().catch((error) => {
      trace(`status read failed: ${String(error)}`);
      return mockStatusFallback();
    });
    setStatus(next);
    trace(`status refreshed state=${next.state} configured=${next.configured}`);
  };
  // A failing listener registration must not abort the mount (that left the
  // window stuck on its initial unconfigured state with no guide and no send).
  const subscribe = async (register: Promise<() => void | Promise<void>>): Promise<void> => {
    try { stops.push(await register); }
    catch (error) { trace(`listener registration failed: ${String(error)}`); }
  };
  const stops: (() => void | Promise<void>)[] = [];
  // Showing the window also fires visibilitychange — an extra catch-all refresh
  // for the first open, where the focus event may race the webview's own load.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { trace('window became visible, refreshing status'); void refreshStatus(); }
  });
  await subscribe(bridge.onConchFocus(() => { trace('window summoned, refreshing status'); void refreshStatus().then(focusInput); }));
  await subscribe(bridge.onConchClosed(() => {
    token++;
    history = []; lastQuestion = ''; busy = false; pendingBubble = null;
    pendingImages = []; draftImages = []; renderDrafts();
    clearError(); rows.replaceChildren();
    setBusy(false); statusLine.textContent = '';
    void refreshStatus();
  }));
  await subscribe(bridge.onConchStatusChanged(setStatus));
  await subscribe(bridge.onSettingsChanged(next => { settings = { ...settings, ...next }; if (!busy) setBusy(false); }));
  window.addEventListener('beforeunload', () => {
    token++; window.clearTimeout(noticeTimer);
    for (const stop of stops) void stop();
  }, { once: true });

  await refreshStatus();
  trace(`mounted state=${conchStatus.state} configured=${conchStatus.configured}`);
  focusInput();
  return { focusInput, close };
}

function mockStatusFallback(): ConchStatus { return { configured: false, baseUrl: null, model: null, maxTokens: 2048, temperature: null, state: 'unconfigured', note: null }; }

const css = `
/* ---- Magic conch: 380×500 deep-sea pixel window, same skin as settings ---- */
html[data-view='conch'], html[data-view='conch'] body { background: var(--sea-900); color-scheme: dark; }
.conch-window { width: 380px; height: 500px; display: flex; flex-direction: column; overflow: hidden; color: var(--cream-100); font-family: var(--font-ui); background-color: var(--sea-900); background-image: linear-gradient(90deg, #ffffff07 1px, transparent 1px), linear-gradient(#ffffff07 1px, transparent 1px); background-size: 16px 16px; border: 2px solid var(--sea-600); border-radius: 0; box-shadow: inset 0 0 0 3px #071a20, 4px 4px 0 var(--sea-950); }
.conch-preview { position: fixed; left: 18px; top: 18px; z-index: 40; }
.conch-titlebar { height: 54px; flex: 0 0 54px; display: flex; align-items: center; gap: 8px; padding: 0 10px 0 12px; border-bottom: 2px solid var(--sea-600); box-shadow: 0 2px 0 #04161b; user-select: none; cursor: grab; }
.conch-titlebar:active { cursor: grabbing; }
.conch-mark { display: block; width: 32px; height: 32px; flex-shrink: 0; line-height: 0; }
.conch-mark svg { display: block; width: 32px; height: 32px; }
.conch-dot { width: 6px; height: 6px; flex-shrink: 0; background: var(--mist-400); box-shadow: 0 0 0 2px #0a2128; }
.conch-dot[data-state='connected'] { background: var(--mint-300); box-shadow: 0 0 0 2px #93e6cd33; }
.conch-dot[data-state='needs-check'] { background: var(--coral-400); box-shadow: 0 0 0 2px #f07a8633; }
.conch-lockup { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.conch-lockup strong { font: 600 14px/1.2 var(--font-ui); letter-spacing: 1.5px; color: var(--cream-100); }
.conch-lockup small { font: 400 7px/1 var(--font-pixel); letter-spacing: 1px; color: var(--mint-300); white-space: nowrap; }
.conch-actions { margin-left: auto; display: flex; align-items: center; gap: 4px; }
.conch-tool, .conch-icon-btn { appearance: none; border: 2px solid var(--sea-600); background: var(--sea-850); color: var(--cream-200); border-radius: 0; box-shadow: 2px 2px 0 var(--sea-950); cursor: pointer; }
.conch-tool { height: 28px; padding: 0 8px; font: 550 10px/1 var(--font-ui); letter-spacing: .4px; white-space: nowrap; }
.conch-tool[hidden] { display: none; }
.conch-icon-btn { width: 28px; height: 28px; padding: 6px; display: grid; place-items: center; }
.conch-icon-btn .icon { width: 14px; height: 14px; display: block; }
.conch-tool:hover, .conch-icon-btn:hover { background: var(--sea-800); border-color: var(--gold-300); color: var(--gold-200); }
.conch-tool:active, .conch-icon-btn:active { transform: translate(1px, 1px); box-shadow: 1px 1px 0 var(--sea-950); }
.conch-close:hover { background: var(--gold-300); color: var(--sea-900); }

.conch-messages { position: relative; flex: 1; min-height: 0; overflow-y: auto; padding: 16px 14px; scrollbar-width: thin; scrollbar-color: var(--sea-500) transparent; }
.conch-empty { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; padding: 0 24px; text-align: center; font: 12px/1.8 var(--font-ui); letter-spacing: .6px; color: var(--mist-400); pointer-events: none; }
.conch-empty[hidden] { display: none; }
.conch-guide { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 0 30px; text-align: center; }
.conch-guide[hidden] { display: none; }
.guide-glyph { width: 42px; height: 42px; display: grid; place-items: center; border: 2px solid var(--gold-300); background: #f2ca8412; color: var(--gold-300); font: 600 20px/1 var(--font-ui); box-shadow: 3px 3px 0 var(--sea-950); }
.conch-guide p { margin: 0; font: 11.5px/1.85 var(--font-ui); color: var(--mist-300); }
.guide-title { color: var(--cream-200) !important; }
.guide-steps { margin: 0; padding: 0 0 0 18px; display: flex; flex-direction: column; gap: 4px; font: 11px/1.7 var(--font-ui); color: var(--mist-300); text-align: left; }
.guide-steps b { color: var(--gold-200); font-weight: 600; }
.conch-truncated { align-self: flex-start; display: flex; align-items: center; gap: 8px; padding: 5px 9px; background: #24343a; border: 1px dashed var(--gold-300); font: 10.5px/1.5 var(--font-ui); color: var(--mist-300); }
.conch-truncated-btn { border: 1px solid var(--gold-300); background: transparent; color: var(--gold-200); padding: 3px 8px; border-radius: 0; font: 10px/1.3 var(--font-ui); cursor: pointer; white-space: nowrap; }
.conch-truncated-btn:hover { background: #f2ca8422; }
.conch-guide-btn { border: 2px solid var(--gold-200); background: var(--gold-300); color: var(--sea-900); border-radius: 0; padding: 7px 16px; font: 600 12px var(--font-ui); letter-spacing: .5px; box-shadow: 3px 3px 0 var(--gold-700); cursor: pointer; }
.conch-guide-btn:hover { background: var(--gold-200); }
.conch-guide-btn:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 var(--gold-700); }
.conch-rows { display: flex; flex-direction: column; gap: 10px; }
.conch-bubble { max-width: 88%; padding: 8px 11px; border: 2px solid var(--sea-700); border-radius: 0; box-shadow: 2px 2px 0 var(--sea-950); font: 12px/1.75 var(--font-ui); overflow-wrap: anywhere; white-space: pre-wrap; }
.conch-bubble.from-user { align-self: flex-end; min-width: 100px; background: var(--sea-800); border-color: var(--sea-500); color: var(--cream-100); }
.conch-bubble.from-conch { align-self: flex-start; background: var(--sea-850); border-color: var(--gold-700); color: var(--cream-200); }
.conch-bubble-text { margin: 0; }
.conch-bubble-images { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 5px; }
.conch-bubble-images img { display: block; width: 72px; height: 72px; object-fit: cover; border: 1px solid var(--sea-600); background: var(--sea-950); }
.conch-drafts { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 8px; }
.conch-drafts[hidden] { display: none; }
.conch-draft { position: relative; display: block; padding-bottom: 6px; }
.conch-draft img { display: block; width: 48px; height: 48px; object-fit: cover; border: 1px solid var(--gold-300); }
.conch-draft-x { position: absolute; right: -4px; top: -4px; width: 18px; height: 18px; padding: 0; border: 1px solid var(--gold-300); background: var(--sea-950); color: var(--gold-200); font: 12px/1 var(--font-ui); cursor: pointer; }
.conch-draft-x:hover { background: var(--coral-400); color: var(--sea-950); }
.conch-attach { flex-shrink: 0; width: 28px; height: 28px; padding: 6px; display: grid; place-items: center; border: 2px solid var(--sea-600); background: var(--sea-850); color: var(--gold-300); border-radius: 0; box-shadow: 2px 2px 0 var(--sea-950); cursor: pointer; }
.conch-attach .icon { width: 14px; height: 14px; display: block; }
.conch-attach:hover:not(:disabled) { background: var(--sea-800); border-color: var(--gold-300); color: var(--gold-200); }
.conch-copy { display: block; margin: 5px 0 0 auto; padding: 2px 0 0; border: 0; border-top: 1px solid #f2ca8440; background: none; color: var(--mist-400); font: 10px/1.4 var(--font-ui); letter-spacing: .3px; cursor: pointer; }
.conch-copy:hover { color: var(--gold-200); }
.conch-error { align-self: stretch; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 9px; background: #2a151a; border: 2px solid var(--coral-400); box-shadow: 2px 2px 0 var(--sea-950); font: 10.5px/1.55 var(--font-ui); color: #f9c9cd; }
.conch-error-btn { flex-shrink: 0; padding: 3px 8px; border: 1px solid var(--coral-400); background: #3d1e25; color: #ffe6ab; border-radius: 0; font: 10px/1.4 var(--font-ui); cursor: pointer; }
.conch-error-btn:hover { background: #5b2b35; }

.conch-foot { flex: 0 0 auto; padding: 10px 12px 11px; border-top: 2px solid var(--sea-600); background: #071d23; }
.conch-input-wrap { border: 2px solid var(--sea-600); background: var(--sea-950); box-shadow: inset 2px 2px 0 #04151a; }
.conch-input-wrap:focus-within { border-color: var(--gold-300); }
.conch-input { display: block; width: 100%; height: 62px; resize: none; border: 0; outline: none; padding: 8px 10px; background: transparent; color: var(--cream-100); font: 12px/1.65 var(--font-ui); }
.conch-input::placeholder { color: #6f9188; }
.conch-input:disabled { opacity: .5; }
.conch-controls { display: flex; align-items: center; gap: 8px; min-height: 38px; }
.conch-status-line { flex: 1; min-width: 0; font: 10.5px/1.4 var(--font-ui); color: var(--mint-300); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.conch-dots { display: inline-flex; gap: 2px; margin-left: 2px; vertical-align: middle; }
.conch-dots i { width: 3px; height: 3px; background: var(--mint-300); animation: conch-dot 1.05s steps(2) infinite; }
.conch-dots i:nth-child(2) { animation-delay: .18s; }
.conch-dots i:nth-child(3) { animation-delay: .36s; }
@keyframes conch-dot { 0%, 60% { opacity: .25; } 61%, 100% { opacity: 1; } }
.conch-cancel { border: 1px solid var(--sea-600); background: transparent; color: var(--mist-300); padding: 4px 7px; border-radius: 0; font: 10px/1.2 var(--font-ui); cursor: pointer; white-space: nowrap; }
.conch-cancel:hover { color: var(--coral-400); border-color: var(--coral-400); }
.conch-cancel[hidden] { display: none; }
.conch-count { font: 400 8px/1 var(--font-pixel); color: var(--mist-400); letter-spacing: .3px; white-space: nowrap; }
.conch-send { border: 2px solid var(--gold-200); background: var(--gold-300); color: var(--sea-900); border-radius: 0; padding: 6px 12px; font: 600 11px/1.2 var(--font-ui); letter-spacing: .5px; box-shadow: 2px 2px 0 var(--gold-700); cursor: pointer; white-space: nowrap; }
.conch-send:hover:not(:disabled) { background: var(--gold-200); }
.conch-send:active:not(:disabled) { transform: translate(1px, 1px); box-shadow: 1px 1px 0 var(--gold-700); }
.conch-privacy { margin: 6px 0 0; font: 9.5px/1.5 var(--font-ui); color: var(--mist-400); letter-spacing: .2px; }
@media (prefers-reduced-motion: reduce) { .conch-dots i { animation: none; } .conch-tool, .conch-icon-btn, .conch-send, .conch-guide-btn { transition: none; } }
`;
