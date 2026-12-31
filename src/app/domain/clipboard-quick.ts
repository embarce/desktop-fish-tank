export type ClipboardTask = 'translate' | 'explain' | 'summarize';

const ERROR = /\b(error|exception|traceback|panic|failed|fatal|uncaught|stack trace)\b|报错|异常|堆栈/i;
const URL_ONLY = /^(https?:\/\/\S+|www\.\S+)$/i;
const SECRET = /\b(api[_ -]?key|secret|password|authorization)\b\s*[:=]/i;

export type ClipboardPromptTask = ClipboardTask | 'ask';

/**
 * Broad invitation check for the conch bubble: any real copied passage counts,
 * while secrets, bare URLs, bare numbers and one-word tokens stay private.
 */
export function clipboardInvites(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 8 || trimmed.length > 6000) return false;
  if (URL_ONLY.test(trimmed) || SECRET.test(trimmed) || /^\d{4,8}$/.test(trimmed)) return false;
  return (trimmed.match(/[\u3400-\u9fffA-Za-z0-9]/g) ?? []).length >= 4;
}

/** Task for the clipboard prompt; arbitrary text falls back to a free-form `ask`. */
export function classifyClipboardPrompt(text: string): ClipboardPromptTask | null {
  return classifyClipboard(text) ?? (clipboardInvites(text) ? 'ask' : null);
}

export function classifyClipboard(text: string): ClipboardTask | null {
  const trimmed = text.trim();
  if (trimmed.length < 32 || trimmed.length > 6000) return null;
  if (URL_ONLY.test(trimmed) || SECRET.test(trimmed) || /^\d{4,8}$/.test(trimmed)) return null;
  if (ERROR.test(trimmed)) return 'explain';
  const cjk = (trimmed.match(/[\u3400-\u9fff]/g) ?? []).length;
  const latin = (trimmed.match(/[A-Za-z]/g) ?? []).length;
  if (cjk < 12 && latin >= 48 && trimmed.split(/\s+/).length >= 8) return 'translate';
  if (trimmed.length >= 400) return 'summarize';
  return null;
}
