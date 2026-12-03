import "server-only";
import type { ToolProvider } from "../types";
import { builtinProvider } from "./builtin";
import { schedulerProvider } from "./scheduler";
import { sheetsProvider } from "./sheets";

/** Every tool provider. Phase 4 adds MCP. */
export const PROVIDERS: ToolProvider[] = [builtinProvider, schedulerProvider, sheetsProvider];
