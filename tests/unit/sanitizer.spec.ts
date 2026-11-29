import { sanitizeContent } from '@nexora/common';

describe('Sanitizer Unit Tests', () => {
  it('should strip script tags and inner javascript content', () => {
    const dirty = 'Hello <script>alert("pwned")</script>World';
    const clean = sanitizeContent(dirty);
    expect(clean).toBe('Hello World');
  });

  it('should strip iframe and style tags and their contents', () => {
    const dirty = '<style>body{display:none}</style><iframe src="evil.com"></iframe>Safe text';
    const clean = sanitizeContent(dirty);
    expect(clean).toBe('Safe text');
  });

  it('should strip javascript: URLs in anchor hrefs', () => {
    const dirty = '<a href="javascript:alert(1)">Click me</a>';
    const clean = sanitizeContent(dirty);
    expect(clean).not.toContain('javascript:');
    expect(clean).toContain('<a rel="noopener noreferrer" target="_blank">Click me</a>');
  });

  it('should keep safe allowed tags like <b>, <code>, <a>', () => {
    const dirty =
      '<b>Bold</b> and <code class="language-js">console.log(1)</code> with <a href="https://example.com">link</a>';
    const clean = sanitizeContent(dirty);
    expect(clean).toBe(
      '<b>Bold</b> and <code class="language-js">console.log(1)</code> with <a href="https://example.com" rel="noopener noreferrer" target="_blank">link</a>',
    );
  });

  it('should enforce maxLength option', () => {
    const dirty = '1234567890';
    const clean = sanitizeContent(dirty, { maxLength: 5 });
    expect(clean).toBe('12345');
  });
});
