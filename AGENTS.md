# AGENTS.md — Run 3 Endless Runner

## Project Goal
3D endless runner for mobile web browsers. Square tunnel, 4 runnable surfaces, surface-shift as core mechanic.
Cute/silly animal theme. Endless-only, no levels. Priority: replayability, smooth controls, readable obstacles, lightweight performance.

## Technical Constraints
- Three.js + Vite + TypeScript. No other 3D framework.
- No physics engine. Custom on-rails movement system.
- No post-processing, no shadows, no anti-aliasing (mobile performance).
- No Phaser, no matter what.
- Touch input: architecture must support it, but keyboard-first for prototype.

## Architecture Rules
- Each directory = one responsibility boundary.
- `core/` has no game knowledge (generic utilities only).
- `world/` knows nothing about the player object.
- `player/` knows surface math but not rendering.
- `rendering/` is read-only to game state — never modifies it.
- `Game.ts` is the only orchestrator; nothing else wires systems together.
- Never call `new THREE.BufferGeometry()` or `new THREE.Material()` inside the game loop.
  All allocations happen at startup in pool factory functions.
- No singleton patterns. Pass dependencies explicitly.

## Performance-First Rules
- Draw calls: target < 20 total. Use InstancedMesh for tile surfaces (4 draw calls max).
- No allocations in hot path (game loop). Reuse Vector3, Quaternion instances.
- Object pooling for Chunks and Obstacles. releaseAll() on restart — zero GC pressure.
- `renderer.shadowMap.enabled = false` always.
- `renderer.setPixelRatio(Math.min(devicePixelRatio, 2))` always.
- Delta time clamped at 1/20s to prevent spiral-of-death after tab focus loss.
- Chunk despawn runs every frame — never accumulate dead chunks.
- Profile before optimizing. Mark performance-risky code with `// PERF:` comments.

## Coding Style Rules
- TypeScript strict mode. No `any`. No non-null assertions without a comment.
- All magic numbers in `src/config.ts`. Never inline raw numbers.
- Use `const enum` for Surface, GamePhase (zero runtime cost).
- Prefer pure functions for math. SurfaceSystem methods are all static.
- Delta time (dt) must flow through every update call — no `Date.now()` in game logic.
- File names: PascalCase for classes, camelCase for utilities.
- One class per file. One responsibility per class.

## Scope Boundaries (Prototype)
IN SCOPE:
- Auto-run, left/right movement, jump, surface shift
- 4-surface square tunnel, chunk-based generation
- Curated obstacle patterns, difficulty ramp
- Gap/fall detection, game over, fast restart
- Score/distance display (DOM text only)
- Keyboard input + touch architecture stubs

OUT OF SCOPE (do not add):
- Main menu, game over screen design
- Sound system
- Pickup/powerup system
- Real animal asset (placeholder geometry only)
- Heavy VFX, particle systems
- Online features, leaderboard, progression
- Explore mode, level system
- Physics engine integration

## Future Expansion Notes
- Touch input: InputManager has `registerTouchHandlers()` stub ready.
- Animal character: PlayerController exposes `onJump`, `onLand`, `onSurfaceShift` hooks for animation.
- Pattern library: add patterns to `PatternLibrary.ts` array — no other changes needed.
- New obstacle types: add to ObstacleManager's type registry and PatternLibrary references.
- Audio: Game.ts has `// AUDIO HOOK:` comments at key events.
