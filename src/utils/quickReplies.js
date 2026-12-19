/**
 * Extracts clickable clarification/substitution quick-reply options from Emma's message.
 * Supports explicit `<QUICK_REPLIES>["..."]</QUICK_REPLIES>` tags as well as a smart
 * fallback for numbered/bulleted bold options when Emma asks a clarifying question.
 */
export function extractQuickReplies(rawText = '') {
  const source = String(rawText || '');
  if (!source) return { cleanText: '', options: [] };

  const tagRegex = /<QUICK_REPLIES>\s*([\s\S]*?)\s*<\/QUICK_REPLIES>/i;
  const tagMatch = source.match(tagRegex);

  if (tagMatch) {
    const cleanText = source.replace(tagRegex, '').trim();
    let options = [];
    try {
      const parsed = JSON.parse(tagMatch[1].trim());
      if (Array.isArray(parsed)) {
        options = parsed
          .map((item) => String(item || '').trim())
          .filter((item) => item.length > 0 && item.length <= 70)
          .slice(0, 5);
      }
    } catch {
      // Ignore malformed JSON inside tag
    }
    return { cleanText, options };
  }

  // Fallback: detect numbered or bulleted options when Emma is asking a question
  if (/\?/.test(source) && !/^#\s+/m.test(source)) {
    const lines = source.split(/\r?\n/);
    const extracted = [];
    for (const line of lines) {
      const m = line.match(/^\s*(?:\d+[.)]|[-*•])\s+\*\*([^*]{2,60}?)\*\*(?:\s*[:\-—–]|\s|$)/);
      if (m && m[1]) {
        const label = m[1].replace(/[:\-—–]+$/, '').trim();
        if (label && !extracted.some((x) => x.toLowerCase() === label.toLowerCase())) {
          extracted.push(label);
        }
      }
    }
    if (extracted.length >= 2 && extracted.length <= 5) {
      return { cleanText: source.trim(), options: extracted };
    }
  }

  return { cleanText: source.trim(), options: [] };
}
