export interface TextSegment {
  text: string;
  marked: boolean;
}

/** Splits an FTS snippet on the backend's "«" and "»" marker characters. */
export function splitSnippet(snippet: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let marked = false;
  let current = "";
  for (const character of snippet) {
    if (character === "«") {
      if (current.length > 0) {
        segments.push({ text: current, marked });
      }
      current = "";
      marked = true;
    } else if (character === "»") {
      if (current.length > 0) {
        segments.push({ text: current, marked });
      }
      current = "";
      marked = false;
    } else {
      current += character;
    }
  }
  if (current.length > 0) {
    segments.push({ text: current, marked });
  }
  return segments;
}

function nextMatch(
  text: string,
  terms: string[],
  from: number,
): { start: number; end: number } | null {
  const lower = text.toLowerCase();
  let best: { start: number; end: number } | null = null;
  for (const term of terms) {
    const index = lower.indexOf(term.toLowerCase(), from);
    if (index < 0) {
      continue;
    }
    if (best === null || index < best.start || (index === best.start && term.length > best.end - best.start)) {
      best = { start: index, end: index + term.length };
    }
  }
  return best;
}

/** Splits plain text into segments whose terms match the query. */
export function highlightTerms(text: string, query: string): TextSegment[] {
  const terms = query
    .trim()
    .split(/\s+/)
    .filter((term) => term.length > 0)
    .sort((left, right) => right.length - left.length);
  if (terms.length === 0) {
    return [{ text, marked: false }];
  }
  const segments: TextSegment[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const match = nextMatch(text, terms, cursor);
    if (match === null) {
      break;
    }
    if (match.start > cursor) {
      segments.push({ text: text.slice(cursor, match.start), marked: false });
    }
    segments.push({ text: text.slice(match.start, match.end), marked: true });
    cursor = match.end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), marked: false });
  }
  return segments;
}

