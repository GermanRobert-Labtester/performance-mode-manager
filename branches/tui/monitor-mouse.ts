// Compatibility barrel — monitor input lives in monitor-input.ts.
import {
  createTerminalInput,
  hitTest,
  plainWidth,
  enableMouse,
  disableMouse,
} from './monitor-input.js';

export {
  createTerminalInput,
  hitTest,
  plainWidth,
  enableMouse,
  disableMouse,
};

export const createMouseParser = createTerminalInput;

export function isMouseSequence(sequence: unknown): boolean {
  return typeof sequence === 'string' && sequence.includes('\x1b[<');
}

export function parseClicks(chunk: string | Buffer) {
  return createTerminalInput().feed(chunk).clicks;
}

export default {
  enableMouse,
  disableMouse,
  plainWidth,
  isMouseSequence,
  createMouseParser,
  createTerminalInput,
  parseClicks,
  hitTest,
};
