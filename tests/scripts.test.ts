import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const packages = ['.', 'apps/client', 'apps/server', 'packages/shared'];
type Scripts = Record<string, Record<string, string>>;
const real: Scripts = Object.fromEntries(packages.map((dir) => [
  dir, (JSON.parse(readFileSync(path.join(root, dir, 'package.json'), 'utf8')) as { scripts?: Record<string, string> }).scripts ?? {},
]));

/**
 * Follows `npm run x` from script to script and reports the first loop or dead end.
 *
 * `bun run` turns a nested `npm run x -w package` into `bun run x` and drops the
 * `-w`, so it starts the script in the current folder. A `dev` script written that way
 * starts itself without end and freezes the computer. Flags are ignored here
 * for the same reason: only `cd` counts as moving to another package.
 */
function follow(scripts: Scripts, dir: string, name: string, trail: string[] = []): string | null {
  const here = `${dir}:${name}`;
  if (trail.includes(here)) return `loop: ${[...trail, here].join(' > ')}`;
  const text = scripts[dir]?.[name];
  if (text === undefined) return `missing: ${[...trail, here].join(' > ')}`;
  const quoted = [...text.matchAll(/"([^"]*)"/g)].map((m) => m[1]!);
  for (const command of [text.replace(/"[^"]*"/g, ''), ...quoted]) {
    let at = dir;
    for (const step of command.split('&&').map((s) => s.trim())) {
      const cd = /^cd (\S+)$/.exec(step);
      const run = /^(?:npm|bun) run (\S+)/.exec(step);
      if (cd) at = path.posix.normalize(path.posix.join(at, cd[1]!));
      const problem = run && follow(scripts, at, run[1]!, [...trail, here]);
      if (problem) return problem;
    }
  }
  return null;
}

describe('package scripts', () => {
  it.each(packages.flatMap((dir) => Object.keys(real[dir]!).map((name) => [dir, name])))('%s: %s ends under both npm and Bun', (dir, name) => {
    expect(follow(real, dir!, name!)).toBeNull();
  });

  it('would catch a script that starts itself', () => {
    const old = { ...real, '.': { dev: 'concurrently "npm run dev -w @spotlight/server" "npm run dev -w @spotlight/client"' } };
    expect(follow(old, '.', 'dev')).toBe('loop: .:dev > .:dev');
  });
});
