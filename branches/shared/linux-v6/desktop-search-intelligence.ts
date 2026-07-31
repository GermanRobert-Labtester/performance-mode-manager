// desktop-search intelligence — features 181–190.
import {
  cmd, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';

export async function collectDesktopSearchIntelligence() {
  try {
  const tracker = await cmd('which', ['tracker3'], 2_000) || await cmd('which', ['localsearch'], 2_000);
  const baloo = await cmd('which', ['balooctl'], 2_000) || await cmd('which', ['balooctl6'], 2_000);
  const recoll = await cmd('which', ['recollq'], 2_000);
  let status = null;
  if (baloo) status = await cmd(baloo.trim().split('/').pop() === 'balooctl6' ? 'balooctl6' : 'balooctl', ['status'], 5_000);
  if (tracker && !status) status = await cmd('tracker3', ['status'], 5_000);
  const features: ReturnType<typeof emptyCollector>['features'] = {};
  features[181] = makeFeature(tracker || baloo || recoll ? 'ok' : 'info',
    { tracker: Boolean(tracker), baloo: Boolean(baloo), recoll: Boolean(recoll), status: (status ?? '').slice(0, 800) },
    tracker || baloo || recoll ? 'Indexer status dashboard — desktop search backends present' : 'No desktop indexer CLI detected', []);
  features[182] = guidanceFeature('info', {}, 'Indexing exclusion manager (guidance)', []);
  features[183] = guidanceFeature('info', {}, 'Indexer resource budget (guidance)', []);
  features[184] = guidanceFeature('info', {}, 'Stale search result detector (guidance)', []);
  features[185] = guidanceFeature('info', { sensitive: ['~/.ssh', '~/.gnupg', 'passwords'] },
    'Content index privacy auditor (guidance)', []);
  features[186] = guidanceFeature('info', {}, 'Indexer failure timeline (guidance)', []);
  features[187] = makeFeature([tracker, baloo, recoll].filter(Boolean).length > 1 ? 'warning' : 'ok',
    { backends: { tracker: Boolean(tracker), baloo: Boolean(baloo), recoll: Boolean(recoll) } },
    [tracker, baloo, recoll].filter(Boolean).length > 1 ? 'Multiple search backends active — compare results carefully' : 'Search backend comparator inventory', []);
  features[188] = guidanceFeature('info', {}, 'Index database rebuild assistant (guidance)', []);
  features[189] = guidanceFeature('info', {}, 'File extraction plugin inspector (guidance)', []);
  features[190] = guidanceFeature('info', {}, 'Index coverage report (guidance)', []);
  return { available: Boolean(tracker || baloo || recoll), features };
  } catch {
    return emptyCollector();
  }
}
