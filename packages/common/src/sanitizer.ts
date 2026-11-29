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
  let clean = dirty
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
    .replace(/<object\b[^<]*(?:(?!<\/object>)<[^<]*)*<\/object>/gi, '')
    .replace(/<embed\b[^<]*(?:(?!<\/embed>)<[^<]*)*<\/embed>/gi, '');

  // 2. Strip or clean remaining tags
  clean = clean.replace(
    /<\/?([a-zA-Z0-9]+)([^>]*)>/gi,
    (match, rawTagName: string, rawAttrs: string) => {
      const tagName = rawTagName.toLowerCase();
      if (!allowedTags.has(tagName)) {
        return '';
      }

      // For allowed tags (e.g. <a>, <code>), sanitize attributes
      if (match.startsWith('</')) {
        return `</${tagName}>`;
      }

      if (tagName === 'a') {
        const hrefMatch = /href\s*=\s*["']([^"']*)["']/i.exec(rawAttrs);
        if (hrefMatch && hrefMatch[1]) {
          const href = hrefMatch[1].trim();
          // Disallow javascript:, data:, vbscript:
          if (/^(?:javascript|data|vbscript):/i.test(href)) {
            return `<a rel="noopener noreferrer" target="_blank">`;
          }
          return `<a href="${href}" rel="noopener noreferrer" target="_blank">`;
        }
        return `<a rel="noopener noreferrer" target="_blank">`;
      }

      if (tagName === 'code') {
        const classMatch = /class\s*=\s*["']([a-zA-Z0-9_\-\s]+)["']/i.exec(rawAttrs);
        if (classMatch && classMatch[1]) {
          return `<code class="${classMatch[1].trim()}">`;
        }
        return '<code>';
      }

      // For simple formatting tags without attributes
      return `<${tagName}>`;
    },
  );

  const trimmed = clean.trim();
  if (options.maxLength !== undefined && trimmed.length > options.maxLength) {
    return trimmed.slice(0, options.maxLength);
  }
  return trimmed;
}
