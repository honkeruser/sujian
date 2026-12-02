~~~typescript
interface Note {
  id: string;
  title: string;
}

export function label(note: Note): string {
  return note.title + " (" + note.id + ")";
}
~~~
