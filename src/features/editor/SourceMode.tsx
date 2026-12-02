import { useEffect, useRef } from "react";
import {
  defaultKeymap,
  history,
  historyKeymap,
} from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { EditorState, Prec } from "@codemirror/state";
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { t } from "../../locales/zh-CN";

interface SourceModeProps {
  value: string;
  onChange: (value: string) => void;
  onCursorLine: (line: number) => void;
  onExit: () => void;
}

export function SourceMode({
  value,
  onChange,
  onCursorLine,
  onExit,
}: SourceModeProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const onCursorLineRef = useRef(onCursorLine);
  const onExitRef = useRef(onExit);

  valueRef.current = value;
  onChangeRef.current = onChange;
  onCursorLineRef.current = onCursorLine;
  onExitRef.current = onExit;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return;
    }
    const state = EditorState.create({
      doc: valueRef.current,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        history(),
        drawSelection(),
        highlightActiveLine(),
        EditorView.lineWrapping,
        EditorState.tabSize.of(2),
        markdown(),
        EditorView.contentAttributes.of({
          "aria-label": t("editor.sourceMode"),
          spellcheck: "false",
        }),
        Prec.highest(
          keymap.of([
            {
              key: "Mod-/",
              run: () => {
                onExitRef.current();
                return true;
              },
            },
          ]),
        ),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
          if (update.docChanged || update.selectionSet) {
            const head = update.state.selection.main.head;
            onCursorLineRef.current(
              update.state.doc.lineAt(head).number,
            );
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: host });
    view.focus();
    onCursorLineRef.current(1);

    return () => {
      view.destroy();
    };
  }, []);

  return <div ref={hostRef} className="sujian-source" />;
}
