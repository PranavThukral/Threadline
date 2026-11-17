// All offsets are UTF-16 offsets into the canonical message body.
export type SourceSpan = { start: number; end: number };
export type SourceRegion = SourceSpan & { kind: 'authored' | 'quoted' | 'signature' };

export function sourceRegions(body: string): SourceRegion[] {
  const lines = [...body.matchAll(/[^\n]*(?:\n|$)/g)].filter((line) => line[0].length);
  let history = false;
  let signature = false;
  return lines.map((line, index) => {
    const text = line[0].replace(/\r?\n$/, '');
    const outlook =
      /^\s*From:/i.test(text) &&
      /\bSent:/i.test(
        lines
          .slice(index, index + 5)
          .map((line) => line[0])
          .join(''),
      );
    if (
      /^\s*(?:On\s+.+\bwrote:|-----Original Message-----|Begin forwarded message:)\s*$/i.test(
        text,
      ) ||
      outlook
    )
      history = true;
    if (
      text === '-- ' ||
      text === '--' ||
      /^\s*(?:best(?: regards)?|kind regards|regards|sincerely|cheers)[,!]?\s*$/i.test(text)
    )
      signature = true;
    return {
      start: line.index!,
      end: line.index! + line[0].length,
      kind: history || /^\s*>/.test(text) ? 'quoted' : signature ? 'signature' : 'authored',
    };
  });
}

export function isAuthored(body: string, start: number, end: number) {
  return (
    end > start &&
    sourceRegions(body).every(
      (region) => region.end <= start || region.start >= end || region.kind === 'authored',
    )
  );
}

// The evidence contract has two locations; signatures are non-actionable too.
export function sourceLocation(body: string, start: number, end: number): 'authored' | 'quoted' {
  return isAuthored(body, start, end) ? 'authored' : 'quoted';
}

export function sentenceSpans(body: string): SourceSpan[] {
  return [...body.matchAll(/[^.!?\n]+(?:[.!?]+|(?=\n|$))/g)].flatMap((match) => {
    const text = match[0];
    const leading = text.length - text.trimStart().length;
    const start = match.index! + leading;
    const end = match.index! + text.trimEnd().length;
    return end > start ? [{ start, end }] : [];
  });
}

function normalizeGlyph(text: string) {
  return text
    .normalize('NFKC')
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[‐‑‒–—−]/g, '-')
    .replace(/…/g, '...')
    .toLowerCase();
}

export function normalizedSource(body: string) {
  let text = '';
  const starts: number[] = [],
    ends: number[] = [];
  // Segmentation preserves the original span of composed/expanded Unicode glyphs.
  for (const part of new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(body)) {
    for (const char of normalizeGlyph(part.segment)) {
      if (/\s/u.test(char)) {
        if (text.endsWith(' ')) {
          ends[ends.length - 1] = part.index + part.segment.length;
          continue;
        }
        text += ' ';
      } else text += char;
      for (let index = 0; index < char.length; index++) {
        starts.push(part.index);
        ends.push(part.index + part.segment.length);
      }
    }
  }
  return { text, starts, ends };
}

export const normalizedText = (text: string) => normalizedSource(text).text.trim();

export function findQuote(body: string, quote: string): SourceSpan | null {
  const exact = body.indexOf(quote);
  if (quote.trim() && exact >= 0) return { start: exact, end: exact + quote.length };
  const source = normalizedSource(body);
  const target = normalizedText(quote);
  const locate = (value: string, from = 0) => (value ? source.text.indexOf(value, from) : -1);
  const span = (start: number, length: number) => ({
    start: source.starts[start],
    end: source.ends[start + length - 1],
  });
  let start = locate(target);
  if (start >= 0) return span(start, target.length);
  // A model may append sentence punctuation that is absent from the source.
  const withoutPunctuation = target.replace(/[.,!?;:]+$/, '').trimEnd();
  start = locate(withoutPunctuation);
  if (start >= 0) return span(start, withoutPunctuation.length);
  const fragments = target
    .split(/\.{3,}/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (!/\.{3,}/.test(target) || !fragments.length) return null;
  let first = -1,
    end = 0;
  for (const fragment of fragments) {
    let matched = fragment;
    let position = locate(matched, end);
    if (position < 0) {
      matched = fragment.replace(/[.,!?;:]+$/, '');
      position = locate(matched, end);
    }
    if (position < 0) return null;
    if (first < 0) first = position;
    end = position + matched.length;
  }
  return span(first, end - first);
}

// Ignores braces in JSON strings, including escaped quotes/backslashes.
export function firstJsonObject(text: string): unknown {
  const start = text.indexOf('{');
  let depth = 0,
    string = false,
    escaped = false;
  for (let index = start; start >= 0 && index < text.length; index++) {
    const char = text[index];
    if (string) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') string = false;
    } else if (char === '"') string = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) return JSON.parse(text.slice(start, index + 1));
  }
  throw new Error('INVALID_EXTRACTION');
}
