import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const audioManagerPath = path.join(rootDir, 'src', 'audio', 'AudioManager.ts');
const publicDir = path.join(rootDir, 'public');

function toPublicPath(assetPath) {
  if (assetPath.startsWith('/assets/')) {
    return path.join(publicDir, assetPath.slice(1).replaceAll('/', path.sep));
  }
  if (assetPath.startsWith('assets/')) {
    return path.join(publicDir, assetPath.replaceAll('/', path.sep));
  }
  return null;
}

function collectAudioPaths(sourceText) {
  const result = [];
  const pathPattern = /path:\s*'([^']+)'/g;
  for (const match of sourceText.matchAll(pathPattern)) {
    result.push(match[1]);
  }
  return result;
}

const source = fs.readFileSync(audioManagerPath, 'utf8');
const audioPaths = collectAudioPaths(source);
const missing = [];

for (const audioPath of audioPaths) {
  const diskPath = toPublicPath(audioPath);
  if (!diskPath) continue;
  if (!fs.existsSync(diskPath)) {
    missing.push(audioPath);
  }
}

if (missing.length > 0) {
  console.error('[check-audio-assets] Missing audio assets:');
  for (const missingPath of missing) {
    console.error(` - ${missingPath}`);
  }
  process.exit(1);
}

console.log(`[check-audio-assets] OK (${audioPaths.length} paths verified)`);
