import { Fragment, useMemo } from "react";
import { diffLines, type Change } from "diff";

import { cn } from "../../lib/format";

interface DiffViewProps {
  leftLabel: string;
  rightLabel: string;
  leftText: string;
  rightText: string;
}

type Tone = "equal" | "added" | "removed" | "empty";

interface Cell {
  number: number | null;
  text: string;
  tone: Tone;
}

interface Row {
  left: Cell;
  right: Cell;
}

function splitLines(value: string): string[] {
  if (value.length === 0) {
    return [];
  }
  const lines = value.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines;
}

function buildRows(changes: Change[]): Row[] {
  const rows: Row[] = [];
  let leftNumber = 1;
  let rightNumber = 1;
  let index = 0;

  while (index < changes.length) {
    const change = changes[index];
    if (!change) {
      break;
    }

    if (change.added) {
      for (const text of splitLines(change.value)) {
        rows.push({
          left: { number: null, text: "", tone: "empty" },
          right: { number: rightNumber, text, tone: "added" },
        });
        rightNumber += 1;
      }
      index += 1;
      continue;
    }

    if (change.removed) {
      const removed = splitLines(change.value);
      const next = changes[index + 1];
      if (next?.added) {
        const added = splitLines(next.value);
        const count = Math.max(removed.length, added.length);
        for (let line = 0; line < count; line += 1) {
          const leftText = removed[line];
          const rightText = added[line];
          rows.push({
            left:
              leftText === undefined
                ? { number: null, text: "", tone: "empty" }
                : { number: leftNumber, text: leftText, tone: "removed" },
            right:
              rightText === undefined
                ? { number: null, text: "", tone: "empty" }
                : { number: rightNumber, text: rightText, tone: "added" },
          });
          if (leftText !== undefined) {
            leftNumber += 1;
          }
          if (rightText !== undefined) {
            rightNumber += 1;
          }
        }
        index += 2;
        continue;
      }
      for (const text of removed) {
        rows.push({
          left: { number: leftNumber, text, tone: "removed" },
          right: { number: null, text: "", tone: "empty" },
        });
        leftNumber += 1;
      }
      index += 1;
      continue;
    }

    for (const text of splitLines(change.value)) {
      rows.push({
        left: { number: leftNumber, text, tone: "equal" },
        right: { number: rightNumber, text, tone: "equal" },
      });
      leftNumber += 1;
      rightNumber += 1;
    }
    index += 1;
  }

  return rows;
}

function toneClass(tone: Tone): string {
  switch (tone) {
    case "added":
      return "diff-added";
    case "removed":
      return "diff-removed";
    case "empty":
      return "diff-empty";
    default:
      return "";
  }
}

export function DiffView({
  leftLabel,
  rightLabel,
  leftText,
  rightText,
}: DiffViewProps) {
  const rows = useMemo(
    () => buildRows(diffLines(leftText, rightText)),
    [leftText, rightText],
  );

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="grid min-w-[720px] grid-cols-[3rem_minmax(0,1fr)_3rem_minmax(0,1fr)] font-mono text-[11px] leading-5">
        <div className="sticky top-0 z-10 border-b border-line bg-surface" />
        <div className="sticky top-0 z-10 truncate border-b border-l border-line bg-surface px-2 py-1.5 font-sans font-medium text-secondary">
          {leftLabel}
        </div>
        <div className="sticky top-0 z-10 border-b border-line bg-surface" />
        <div className="sticky top-0 z-10 truncate border-b border-l border-line bg-surface px-2 py-1.5 font-sans font-medium text-secondary">
          {rightLabel}
        </div>
        {rows.map((row, index) => (
          <Fragment key={index}>
            <span className="select-none border-b border-line/40 px-2 text-right text-tertiary">
              {row.left.number ?? ""}
            </span>
            <pre
              className={cn(
                "m-0 whitespace-pre border-b border-l border-line/40 px-2 text-primary",
                toneClass(row.left.tone),
              )}
            >
              {row.left.text || " "}
            </pre>
            <span className="select-none border-b border-line/40 px-2 text-right text-tertiary">
              {row.right.number ?? ""}
            </span>
            <pre
              className={cn(
                "m-0 whitespace-pre border-b border-l border-line/40 px-2 text-primary",
                toneClass(row.right.tone),
              )}
            >
              {row.right.text || " "}
            </pre>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

