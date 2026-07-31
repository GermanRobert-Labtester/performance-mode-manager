// TUI screen mixin: dependencies
import { dependencyDetail, runDependenciesLoop } from './dependencies-loop.js';

export const showDependenciesMixin = {
  async showDependencies() {
    await runDependenciesLoop(this);
  },

  // Detail + actions for one dependency. Returns true if the system may have
  // changed, so the caller knows to re-probe.
  async dependencyDetail(entry: unknown, manager: string | null) {
    return dependencyDetail(this, entry, manager);
  },
};
