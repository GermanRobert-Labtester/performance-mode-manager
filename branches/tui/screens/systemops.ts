// TUI screen mixin: systemops
import { runSystemOpsScreen } from './systemops-run.js';

export const showSystemOpsMixin = {
  showSystemOps() {
    return runSystemOpsScreen(this);
  },
};
