// Watching where the axes of the connected wheel and pedals are, for binding a
// clutch and showing that the right one was bound.

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

import { REPORT_MS } from './constants.ts';
import { READER_SCRIPT } from './script.ts';
import { withLine } from './utils.ts';
import type { InputDevice } from '../../shared/types/index.ts';

/**
 * Watches every connected device until told to stop.
 *
 * Best-effort: where the reader cannot run, nothing is ever reported, and a
 * clutch can still be copied from Content Manager.
 * @param listener Called with every device whenever one of their axes moves
 * @returns Stops watching
 */
export const watchInputs = (listener: (devices: InputDevice[]) => void): (() => void) => {
  let devices: ReadonlyMap<string, InputDevice> = new Map();
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;
  const reader = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', READER_SCRIPT],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
  );
  reader.on('error', (error) => { console.warn('Could not read the input devices.', error); });

  createInterface({ input: reader.stdout }).on('line', (line) => {
    const next = withLine(devices, line);
    if (stopped || next === devices) return;

    devices = next;
    timer ??= setTimeout(() => {
      timer = null;
      listener([...devices.values()]);
    }, REPORT_MS);
  });

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    reader.kill();
  };
};
