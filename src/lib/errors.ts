import { errorMessage } from "../locales/zh-CN";
import type { AppError, StorageErrorCode } from "./ipc/types";
import { isStorageError } from "./storage";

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

