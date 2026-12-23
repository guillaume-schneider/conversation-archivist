#!/usr/bin/env node
/**
 * Pre-warms the shared Vite bundle cache for the heaviest extension entry points
 * before `node --test` spawns parallel workers, preventing duplicate builds on a cold cache.
 */
import { bundleCode } from "../tests/unit/bundle.mjs";

const CORE_ENTRIES = [
  ["background/service-worker", "iife"],
  ["views/library/library", "iife"],
  ["capture/content-script", "iife"],
  ["views/popup/popup", "iife"]
];

await Promise.all(CORE_ENTRIES.map(([entry, format]) => bundleCode(entry, format)));
