import { getCurrentWindow } from "@tauri-apps/api/window";

export interface CloseRequest {
  preventDefault: () => void;
}

export type CloseHandler = (request: CloseRequest) => void | Promise<void>;

export function onWindowCloseRequested(
  handler: CloseHandler,
): Promise<() => void> {
  return getCurrentWindow().onCloseRequested((event) => {
    return handler({
      preventDefault: () => {
        event.preventDefault();
      },
    });
  });
}

export async function destroyCurrentWindow(): Promise<void> {
  await getCurrentWindow().destroy();
}
