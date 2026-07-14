// Compatibility barrel — monitor input lives in monitor-input.js.
import {
  createTerminalInput,
  hitTest,
  plainWidth,
  enableMouse,
  disableMouse
} from './monitor-input.js';

export {
  createTerminalInput,
  hitTest,
  plainWidth,
  enableMouse,
  disableMouse
};

export const createMouseParser = createTerminalInput;

export function isMouseSequence(sequence) {
  return typeof sequence === 'string' && sequence.includes('\x1b[<');
}

export function parseClicks(chunk) {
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
  hitTest
};