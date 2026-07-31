// TUI screen mixin: amd
import { runAmdScreen } from './amd-run.js';

export const showAmdMixin = {
  showAmd() {
    return runAmdScreen(this);
  },
};
