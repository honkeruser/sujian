import { errorMessage } from "../locales/zh-CN";
import type {
  AppError,
  StorageErrorCode,
  StorageErrorPayload,
} from "./ipc/types";

function isStorageError(value: unknown): value is StorageErrorPayload {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.code === "string" &&
    typeof candidate.message === "string" &&
    (candidate.path === null || typeof candidate.path === "string")
  );
}

export function toAppError(error: unknown): AppError {
  if (isStorageError(error)) {
    return {
      code: error.code,
      message: error.message,
      path: error.path,
      userMessage: errorMessage(error.code),
    };
  }
  if (error instanceof Error) {
    return {
      code: "INTERNAL" as StorageErrorCode,
      message: error.message,
      path: null,
      userMessage: errorMessage("INTERNAL"),
    };
  }
  return {
    code: "INTERNAL" as StorageErrorCode,
    message: typeof error === "string" ? error : "Unknown error",
    path: null,
    userMessage: errorMessage("INTERNAL"),
  };
}

