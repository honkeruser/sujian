import type { NotebookNode } from "../../lib/storage";
import { isSubsequence, pinyinInitials } from "./pinyin";

export interface SearchablePage {
  id: string;
  relPath: string;
  title: string;
  notebookName: string;
  sectionName: string;
  pathLabel: string;
  updated: string;
}

export interface RankedPage extends SearchablePage {
  score: number;
}

/** Flattens the notebook tree into a list suitable for quick switching. */
export function flattenPages(notebooks: NotebookNode[]): SearchablePage[] {
  const pages: SearchablePage[] = [];
  for (const notebook of notebooks) {
    for (const section of notebook.sections) {
      for (const page of section.pages) {
        pages.push({
          id: page.id,
          relPath: page.relPath,
          title: page.title,
          notebookName: notebook.name,
          sectionName: section.name,
          pathLabel: notebook.name + " / " + section.name,
          updated: page.updated,
        });
      }
    }
  }
  return pages;
}

function scorePage(page: SearchablePage, terms: string[]): number | null {
  const title = page.title.toLowerCase();
  const path = (page.pathLabel + " / " + page.title).toLowerCase();
  let score = 0;
  for (const term of terms) {
    const titleIndex = title.indexOf(term);
    if (titleIndex >= 0) {
      score += titleIndex / 100;
      continue;
    }
    if (path.includes(term)) {
      score += 8;
      continue;
    }
    const initials = pinyinInitials(page.title);
    if (initials.length > 0 && isSubsequence(initials, term)) {
      score += 16 + Math.max(0, initials.length - term.length) / 100;
      continue;
    }
    return null;
  }
  return score;
}

/**
 * Ranks pages by title match, path match, then pinyin initials. Ties are
 * broken by the most recently modified page.
 */
export function rankPages(
  pages: SearchablePage[],
  query: string,
  limit = 30,
): RankedPage[] {
  const terms = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((term) => term.length > 0);
  if (terms.length === 0) {
    return [];
  }
  const ranked: RankedPage[] = [];
  for (const page of pages) {
    const score = scorePage(page, terms);
    if (score !== null) {
      ranked.push({ ...page, score });
    }
  }
  ranked.sort(
    (left, right) =>
      left.score - right.score || right.updated.localeCompare(left.updated),
  );
  return ranked.slice(0, limit);
}

