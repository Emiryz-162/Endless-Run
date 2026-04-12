import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const indexPath = resolve(process.cwd(), 'index.html');
const html = readFileSync(indexPath, 'utf8');

const inlineScriptRegex = /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
const inlineEventRegex = /\son[a-z]+\s*=/gi;

const inlineScriptMatches = [...html.matchAll(inlineScriptRegex)];
const hasInlineScript = inlineScriptMatches.some((match) => match[1].trim().length > 0);
const hasInlineEventHandlers = inlineEventRegex.test(html);

if (hasInlineScript || hasInlineEventHandlers) {
  console.error('[check-index-html] FAILED');
  if (hasInlineScript) {
    console.error('  - Inline <script> content detected in index.html');
  }
  if (hasInlineEventHandlers) {
    console.error('  - Inline event handler attributes detected (on*=');
  }
  process.exit(1);
}

console.log('[check-index-html] OK (no inline JS in index.html)');
