// Command palette list rendering.
import { formatKeySpec, type KeySpec } from '../shared/ui/keybindings.js';
import type { SearchCategory } from '../shared/ui/search-index.js';
import { highlight } from './gui-command-palette-parse.js';
import type { PaletteResult } from './gui-command-palette-parse.js';

export type PaletteRenderHost = {
  list: HTMLUListElement | null;
  results: PaletteResult[];
  index: number;
  bindings: ReadonlyMap<string, KeySpec>;
};

export function renderPaletteList(host: PaletteRenderHost): void {
  if (!host.list) return;
  host.list.textContent = '';
  if (host.results.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'command-palette-empty';
    empty.textContent = 'No matching action';
    host.list.appendChild(empty);
    return;
  }
  let heading: SearchCategory | null = null;
  host.results.forEach((result, index) => {
    const action = result.item;
    if (result.group && result.group !== heading) {
      heading = result.group;
      const label = document.createElement('li');
      label.className = 'command-palette-group';
      label.setAttribute('role', 'presentation');
      label.textContent = result.group;
      host.list?.appendChild(label);
    }
    const item = document.createElement('li');
    item.className = 'command-palette-item';
    item.dataset.actionId = 'actionId' in action ? action.actionId : action.id;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(index === host.index));
    item.classList.toggle('selected', index === host.index);

    const title = document.createElement('span');
    title.className = 'command-palette-title';
    title.appendChild(highlight(action.title, result.positions.filter(position => position < action.title.length)));
    const description = document.createElement('span');
    description.className = 'command-palette-description';
    description.textContent = 'description' in action ? action.description : action.subtitle;
    const key = document.createElement('kbd');
    key.className = 'command-palette-key';
    key.textContent = result.group ? '' : (formatKeySpec(host.bindings.get(action.id)) || ('defaultKey' in action ? action.defaultKey : '') || '');
    item.append(title, description, key);
    host.list?.appendChild(item);
  });
}
