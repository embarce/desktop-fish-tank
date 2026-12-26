import { describe, expect, it } from 'vitest';
import { classifyClipboard } from '../src/app/domain/clipboard-quick';

describe('clipboard quick candidate classifier', () => {
  it('classifies errors, English paragraphs and long text', () => {
    expect(classifyClipboard('Traceback (most recent call last): TypeError in module')).toBe('explain');
    expect(classifyClipboard('This is a complete English paragraph about a small quiet tide and the fish that live beneath it.')).toBe('translate');
    expect(classifyClipboard('这是一段很长的中文随笔。'.repeat(50))).toBe('summarize');
  });
  it('skips too short, URL, numeric and secret-like text', () => {
    expect(classifyClipboard('hello')).toBeNull();
    expect(classifyClipboard('https://example.com/' + 'a'.repeat(80))).toBeNull();
    expect(classifyClipboard('api_key = abcdefghijklmnopqrstuvwxyz')).toBeNull();
    expect(classifyClipboard('12345678')).toBeNull();
  });
  it('caps oversized text', () => {
    expect(classifyClipboard('A paragraph about the sea '.repeat(500))).toBeNull();
  });
});
