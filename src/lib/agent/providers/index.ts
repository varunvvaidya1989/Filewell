import "server-only";
import type { ToolProvider } from "../types";
import { builtinProvider } from "./builtin";
import { schedulerProvider } from "./scheduler";

/** Every tool provider. Phase 3 adds Sheets, Phase 4 MCP. */
export const PROVIDERS: ToolProvider[] = [builtinProvider, schedulerProvider];
