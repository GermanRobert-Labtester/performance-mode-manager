// Global search runs in main because its sources do not exist in the renderer.
//
// The index reads /proc, shells out to journalctl and systemd-analyze, and
// talks to fwupd — none of which the sandbox has. The renderer sends a query
// string and receives grouped rows: titles, subtitles, and an action id to
// navigate to. Nothing live crosses, so a stale group is just stale text.

import type { IpcRegistrar } from './contracts.js';

export type SearchDependencies = Pick<Parameters<IpcRegistrar>[1],
  'getDefaultSearchIndex' | 'asSearchQuery' | 'safeIpc' | 'ipcError'>;

function actionIdFromData(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) return null;
  const actionId = Reflect.get(value, 'actionId');
  if (typeof actionId === 'string') return actionId;
  const navActionId = Reflect.get(value, 'navActionId');
  return typeof navActionId === 'string' ? navActionId : null;
}

export const register = (
  ipcMain: Parameters<IpcRegistrar>[0],
  deps: SearchDependencies,
): void => {
  const { getDefaultSearchIndex, asSearchQuery, safeIpc, ipcError } = deps;

  ipcMain.handle('globalSearch', (_event, query) => safeIpc(async () => {
    // An empty query is legitimate — it lists everything — so this checks for
    // null rather than falsiness.
    const validQuery = asSearchQuery(query);
    if (validQuery === null) return ipcError('Invalid search query');

    const index = await getDefaultSearchIndex();
    const { groups, total } = await index.search(validQuery);

    // Rebuilt rather than forwarded: search results carry a `data` bag whose
    // contents vary by category, and structured-clone would throw on anything
    // in there that is not serialisable. Sending named fields means a provider
    // cannot accidentally break the channel by attaching something exotic.
    return {
      success: true,
      total,
      groups: groups.map((group: {
        category: unknown;
        bestScore: unknown;
        truncated: unknown;
        hidden: unknown;
        results: ReadonlyArray<{
          score: unknown;
          positions: unknown;
          item: {
            id: unknown;
            title: unknown;
            subtitle: unknown;
            category: unknown;
            data?: unknown;
          };
        }>;
      }) => ({
        category: group.category,
        bestScore: group.bestScore,
        truncated: group.truncated,
        hidden: group.hidden,
        results: group.results.map((result) => ({
          score: result.score,
          positions: result.positions,
          item: {
            id: result.item.id,
            title: result.item.title,
            subtitle: result.item.subtitle,
            category: result.item.category,
            actionId: actionIdFromData(result.item.data),
          }
        }))
      }))
    };
  }));
};

export default register;
