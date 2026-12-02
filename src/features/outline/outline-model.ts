export interface OutlineHeading {
  pos: number;
  level: number;
  text: string;
}

export interface OutlineNode extends OutlineHeading {
  id: string;
  children: OutlineNode[];
}

export interface FlatOutlineNode extends OutlineHeading {
  id: string;
  depth: number;
  hasChildren: boolean;
}

/** Builds a nested outline from a flat, document-ordered heading list. */
export function buildOutlineTree(headings: OutlineHeading[]): OutlineNode[] {
  const roots: OutlineNode[] = [];
  const stack: OutlineNode[] = [];
  for (const heading of [...headings].sort((left, right) => left.pos - right.pos)) {
    if (
      heading.level < 1 ||
      heading.level > 4 ||
      heading.text.trim().length === 0
    ) {
      continue;
    }
    const node: OutlineNode = {
      ...heading,
      text: heading.text.trim(),
      id: "h-" + heading.pos,
      children: [],
    };
    while (true) {
      const top = stack.at(-1);
      if (!top || top.level < node.level) {
        break;
      }
      stack.pop();
    }
    const parent = stack[stack.length - 1];
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
    stack.push(node);
  }
  return roots;
}

/** Flattens visible outline nodes, skipping children of collapsed nodes. */
export function flattenOutline(
  nodes: OutlineNode[],
  collapsed: ReadonlySet<string>,
  depth = 0,
): FlatOutlineNode[] {
  const output: FlatOutlineNode[] = [];
  for (const node of nodes) {
    output.push({
      pos: node.pos,
      level: node.level,
      text: node.text,
      id: node.id,
      depth,
      hasChildren: node.children.length > 0,
    });
    if (node.children.length > 0 && !collapsed.has(node.id)) {
      output.push(...flattenOutline(node.children, collapsed, depth + 1));
    }
  }
  return output;
}

export function collectParentIds(nodes: OutlineNode[]): string[] {
  const ids: string[] = [];
  for (const node of nodes) {
    if (node.children.length > 0) {
      ids.push(node.id);
      ids.push(...collectParentIds(node.children));
    }
  }
  return ids;
}

