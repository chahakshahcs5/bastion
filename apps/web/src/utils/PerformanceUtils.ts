import type { GameState } from '../types/game';

/**
 * Concurrency-limited async task queue with optional inter-task macrotask yield.
 * Prevents dozens of simultaneous GLB parses / texture decodes from saturating the
 * browser main thread and freezing the machine on startup or world switch.
 */
export class AsyncConcurrencyQueue {
  private activeCount = 0;
  private readonly pending: Array<() => void> = [];

  constructor(
    private readonly maxConcurrent = 3,
    private readonly yieldMs = 0,
  ) {}

  public enqueue<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const run = () => {
        this.activeCount++;
        task()
          .then(resolve, reject)
          .finally(() => {
            this.activeCount = Math.max(0, this.activeCount - 1);
            this.scheduleNext();
          });
      };

      if (this.activeCount < this.maxConcurrent) {
        run();
      } else {
        this.pending.push(run);
      }
    });
  }

  public getActiveCount(): number {
    return this.activeCount;
  }

  public getPendingCount(): number {
    return this.pending.length;
  }

  private scheduleNext(): void {
    if (this.activeCount >= this.maxConcurrent || this.pending.length === 0) return;
    const next = this.pending.shift();
    if (!next) return;
    if (this.yieldMs > 0) {
      setTimeout(next, this.yieldMs);
    } else {
      next();
    }
  }
}

/**
 * Decides whether the primary 3D world WebGLRenderer should execute a render pass
 * on the current animation frame.
 *
 * - Never renders while the browser tab is hidden (`isDocumentHidden === true`).
 * - Always renders continuously during `'playing'` and `'title'`.
 * - While full-screen/darkened UI modals (`'store'`, `'career'`, `'paused'`,
 *   `'victory'`, `'defeat'`) cover the canvas — especially `'store'` which mounts
 *   its own StorePreviewCanvas WebGL context — only renders on explicit dirty invalidation
 *   (`forceOnce === true`) so two WebGL contexts never thrash the GPU simultaneously.
 */
export function shouldRenderMainScene(
  gameState: GameState,
  isDocumentHidden: boolean,
  forceOnce = false,
): boolean {
  if (isDocumentHidden) return false;
  if (gameState === 'playing' || gameState === 'title') return true;
  return forceOnce;
}

/**
 * Staggers expensive enemy line-of-sight raycasts across frames so each enemy
 * refreshes LOS roughly every `intervalSec` (e.g. 0.12s -> ~8 Hz) rather than
 * running 6-10 full physics raycasts simultaneously every single 60 Hz frame.
 */
export function shouldRefreshEnemyLos(
  enemyIndex: number,
  elapsedSec: number,
  lastCheckSec: number,
  intervalSec = 0.12,
): boolean {
  if (lastCheckSec < 0) return true;
  const staggerOffset = ((enemyIndex % 4) * intervalSec) / 4;
  return elapsedSec - lastCheckSec >= intervalSec + staggerOffset * 0.15;
}
