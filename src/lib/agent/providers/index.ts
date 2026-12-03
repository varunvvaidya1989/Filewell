import "server-only";
import type { ToolProvider } from "../types";
import { builtinProvider } from "./builtin";
import { schedulerProvider } from "./scheduler";
import { sheetsProvider } from "./sheets";
import { mcpProvider } from "./mcp";

/** Every tool provider. */
export const PROVIDERS: ToolProvider[] = [builtinProvider, schedulerProvider, sheetsProvider, mcpProvider];
