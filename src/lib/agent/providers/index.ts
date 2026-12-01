import "server-only";
import type { ToolProvider } from "../types";
import { builtinProvider } from "./builtin";

/** Every tool provider. Phase 2 adds the scheduler, Phase 3 Sheets, Phase 4 MCP. */
export const PROVIDERS: ToolProvider[] = [builtinProvider];
