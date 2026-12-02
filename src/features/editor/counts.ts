export interface TextCounts {
  words: number;
  chars: number;
}

const CJK_PATTERN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
const WORD_PATTERN = /[A-Za-z0-9]+(?:['\u2019-][A-Za-z0-9]+)*/g;

export function countText(text: string): TextCounts {
  const words =
    (text.match(CJK_PATTERN)?.length ?? 0) +
    (text.match(WORD_PATTERN)?.length ?? 0);
  const chars = Array.from(text.replace(/\s+/g, "")).length;
  return { words, chars };
}
