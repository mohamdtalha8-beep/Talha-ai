export function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

function safeUrl(raw) {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    // Reject malformed or dangerous schemes (e.g. javascript:)
  }
  return null;
}

function renderInline(escaped) {
  let out = escaped;
  const codeTokens = [];

  out = out.replace(/`([^`\n]+)`/g, (_, code) => {
    const idx = codeTokens.push(`<code>${code}</code>`) - 1;
    return `\u0000CODE${idx}\u0000`;
  });

  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => {
    const href = safeUrl(url.replace(/&amp;/g, '&'));
    if (!href) return label;
    return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });

  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');

  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeTokens[Number(idx)]);
  return out;
}

export function renderMarkdown(md) {
  const blocks = [];
  const src = String(md || '').replace(/\r\n/g, '\n');

  // Extract fenced code blocks before escaping text
  const textWithPlaceholders = src.replace(/```([^\n`]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    const cleanLang = escapeHtml((lang || '').trim() || 'code');
    const cleanCode = escapeHtml(code.replace(/\n$/, ''));
    const html =
      `<div class="code-block">` +
        `<div class="code-head">` +
          `<span>${cleanLang}</span>` +
          `<button type="button" class="copy-code-btn" data-copy-code>` +
            `<svg class="ic"><use href="#copyI"/></svg>` +
            `<span>نسخ</span>` +
          `</button>` +
        `</div>` +
        `<pre><code>${cleanCode}</code></pre>` +
      `</div>`;
    const idx = blocks.push(html) - 1;
    return `\n\n\u0000BLK${idx}\u0000\n\n`;
  });

  const parts = textWithPlaceholders.split(/\n{2,}/);
  const rendered = [];

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;

    const blkMatch = trimmed.match(/^\u0000BLK(\d+)\u0000$/);
    if (blkMatch) {
      rendered.push(blocks[Number(blkMatch[1])]);
      continue;
    }

    const lines = trimmed.split('\n');

    if (lines.every((l) => /^\s*[-*•]\s+/.test(l))) {
      const items = lines
        .map((l) => `<li>${renderInline(escapeHtml(l.replace(/^\s*[-*•]\s+/, '')))}</li>`)
        .join('');
      rendered.push(`<ul>${items}</ul>`);
      continue;
    }

    if (lines.every((l) => /^\s*\d+\.\s+/.test(l))) {
      const items = lines
        .map((l) => `<li>${renderInline(escapeHtml(l.replace(/^\s*\d+\.\s+/, '')))}</li>`)
        .join('');
      rendered.push(`<ol>${items}</ol>`);
      continue;
    }

    if (lines.every((l) => /^\s*>\s?/.test(l))) {
      const inner = lines
        .map((l) => renderInline(escapeHtml(l.replace(/^\s*>\s?/, ''))))
        .join('<br>');
      rendered.push(`<blockquote>${inner}</blockquote>`);
      continue;
    }

    const hMatch = lines.length === 1 && trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      rendered.push(`<h${level}>${renderInline(escapeHtml(hMatch[2]))}</h${level}>`);
      continue;
    }

    const para = lines
      .map((l) => {
        const inlineH = l.match(/^(#{1,3})\s+(.+)$/);
        if (inlineH) {
          return `<h${inlineH[1].length}>${renderInline(escapeHtml(inlineH[2]))}</h${inlineH[1].length}>`;
        }
        return renderInline(escapeHtml(l));
      })
      .join('<br>');
    rendered.push(`<p>${para}</p>`);
  }

  return rendered.join('');
}
