#!/usr/bin/env node
// Local dev entry point — runs TypeScript sources directly via tsx.
// This enables runtime auto-compilation for linked ESM plugins (sf plugins link).
// Changes to src/ take effect immediately without a manual `npm run build`.
import 'tsx/esm';
import { execute } from '@oclif/core';

await execute({ development: true, dir: import.meta.url });
