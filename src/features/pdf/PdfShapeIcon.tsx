interface PdfShapeIconProps {
  id: string;
  width?: number;
  height?: number;
}

const COMMON =
  'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';

function body(id: string): string {
  switch (id) {
    case "line":
      return '<path d="M5 19 27 5" ' + COMMON + "/>";
    case "double-line":
      return (
        '<path d="M5 21 27 7" ' + COMMON + '/><path d="M5 16 27 2" ' + COMMON + "/>"
      );
    case "dashed":
      return '<path d="M5 19 27 5" ' + COMMON + ' stroke-dasharray="4 3"/>';
    case "wavy":
      return '<path d="M3 14c3-7 6-7 9 0s6 7 9 0 5-5 8-2" ' + COMMON + "/>";
    case "arrow":
      return (
        '<path d="M4 19 24 7" ' +
        COMMON +
        '/><path d="M18 6h7v7z" fill="currentColor" stroke="none"/>'
      );
    case "arrow-open":
      return (
        '<path d="M4 19 26 7" ' +
        COMMON +
        '/><path d="M19 6l7 1-5 5" ' +
        COMMON +
        "/>"
      );
    case "arrow-double":
      return (
        '<path d="M6 17 26 7" ' +
        COMMON +
        '/><path d="M6 17l1-7 6 4z" fill="currentColor" stroke="none"/><path d="M26 7l-1 7-6-4z" fill="currentColor" stroke="none"/>'
      );
    case "arrow-elbow":
      return (
        '<path d="M4 19h21V7" ' +
        COMMON +
        '/><path d="M20 7h6v6z" fill="currentColor" stroke="none"/>'
      );
    case "arrow-curve":
      return (
        '<path d="M4 19Q18 3 26 8" ' +
        COMMON +
        '/><path d="M26 8l-2 7-5-5z" fill="currentColor" stroke="none"/>'
      );
    case "rect":
      return '<rect x="5" y="5" width="22" height="14" rx="1" ' + COMMON + "/>";
    case "square":
      return '<rect x="8" y="4" width="16" height="16" rx="1" ' + COMMON + "/>";
    case "round-rect":
      return '<rect x="5" y="5" width="22" height="14" rx="4" ' + COMMON + "/>";
    case "ellipse":
      return '<ellipse cx="16" cy="12" rx="11" ry="7" ' + COMMON + "/>";
    case "circle":
      return '<circle cx="16" cy="12" r="8" ' + COMMON + "/>";
    case "triangle":
      return '<path d="M16 4 28 20H4z" ' + COMMON + "/>";
    case "diamond":
      return '<path d="M16 3 29 12 16 21 3 12z" ' + COMMON + "/>";
    case "star":
      return (
        '<path d="M16 3l2.5 6.2 6.7.5-5.1 4.4 1.6 6.6-5.7-3.4-5.7 3.4 1.6-6.6-5.1-4.4 6.7-.5z" ' +
        COMMON +
        "/>"
      );
    case "callout":
      return '<path d="M5 4h22v12H15l-5 5v-5H5z" ' + COMMON + "/>";
    case "highlight-box":
      return (
        '<rect x="4" y="7" width="24" height="11" rx="1" fill="currentColor" opacity=".22" stroke="none"/><rect x="4" y="7" width="24" height="11" rx="1" ' +
        COMMON +
        ' stroke-dasharray="3 2"/>'
      );
    default:
      return '<path d="M5 19 27 5" ' + COMMON + "/>";
  }
}

export function PdfShapeIcon({ id, width = 30, height = 24 }: PdfShapeIconProps) {
  return (
    <svg
      viewBox="0 0 32 24"
      width={width}
      height={height}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: body(id) }}
    />
  );
}
