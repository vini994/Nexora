export interface SanitizeContentOptions {
  allowedTags?: string[];
  maxLength?: number;
}

const DEFAULT_ALLOWED_TAGS = new Set([
  'b',
  'i',
  'em',
  'strong',
  'a',
  'p',
  'ul',
  'ol',
  'li',
  'code',
  'pre',
  'blockquote',
  'br',
]);

/**
 * Robust, dependency-free HTML / content sanitizer:
 * - Completely strips dangerous tags and their contents: <script>...</script>, <style>...</style>, <iframe>...</iframe>, <object>, <embed>, <applet>
 * - Strips any tag not in the whitelist
 * - Strips inline event handlers (onerror, onload, onclick, etc.)
 * - Neutralizes dangerous protocols like javascript:, vbscript:, data:
 * - Trims whitespace and enforces optional maxLength
 */
export function sanitizeContent(dirty: string, options: SanitizeContentOptions = {}): string {
  if (typeof dirty !== 'string') {
    return '';
  }

  const allowedTags = options.allowedTags
    ? new Set(options.allowedTags.map((t) => t.toLowerCase()))
    : DEFAULT_ALLOWED_TAGS;

  // 1. Strip blacklisted block elements and their inner content entirely
  const clean = dirty
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
    .replace(/<object\b[^<]*(?:(?!<\/object>)<[^<]*)*<\/object>/gi, '')
    .replace(/<embed\b[^<]*(?:(?!<\/embed>)<[^<]*)*<\/embed>/gi, '');

  // Emit only reconstructed tags. Escape unmatched delimiters before concatenating.
  const tags = /<(\/?)([a-zA-Z0-9]+)((?:[^"'<>]|"[^"]*"|'[^']*')*)>/g;
  const safeText = (value: string) => value.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let result = '';
  let cursor = 0;
  for (const token of clean.matchAll(tags)) {
    result += safeText(clean.slice(cursor, token.index));
    cursor = token.index + token[0].length;
    const tag = token[2]?.toLowerCase() ?? '';
    if (!DEFAULT_ALLOWED_TAGS.has(tag) || !allowedTags.has(tag)) continue;
    const attrs = token[3] ?? '';
    if (token[1]) {
      if (tag !== 'br') result += `</${tag}>`;
    } else if (tag === 'a') {
      const captured = /(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
      const url = captured?.[1] ?? captured?.[2];
      const href = safeHref(url);
      result += href
        ? `<a href="${href}" rel="noopener noreferrer" target="_blank">`
        : '<a rel="noopener noreferrer" target="_blank">';
    } else if (tag === 'code') {
      const cls = /(?:^|\s)class\s*=\s*["']([a-zA-Z0-9_\- ]+)["']/i.exec(attrs)?.[1];
      result += cls ? `<code class="${cls.trim()}">` : '<code>';
    } else {
      result += `<${tag}>`;
    }
  }
  const trimmed = (result + safeText(clean.slice(cursor))).trim();
  if (options.maxLength === undefined || trimmed.length <= options.maxLength) return trimmed;
  return safeText(trimmed.slice(0, options.maxLength));
}

function safeHref(value?: string) {
  if (
    !value ||
    !/^https?:\/\//i.test(value) ||
    /[<>"']/.test(value) ||
    Array.from(value).some((character) => character.charCodeAt(0) <= 32)
  )
    return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || !['http:', 'https:'].includes(url.protocol)) return null;
    return value.replace(/&(?!amp;)/g, '&amp;');
  } catch {
    return null;
  }
}
