export function collectVolumeLabels(lsblkJson: string | null): string[] {
  const labels: string[] = [];
  if (!lsblkJson) return labels;
  try {
    const j: unknown = JSON.parse(lsblkJson);
    const walk = (nodes: unknown): void => {
      if (!Array.isArray(nodes)) return;
      for (const node of nodes as unknown[]) {
        if (typeof node !== 'object' || node === null) continue;
        const label = Reflect.get(node, 'label');
        if (typeof label === 'string' && label) labels.push(label);
        walk(Reflect.get(node, 'children'));
      }
    };
    walk(typeof j === 'object' && j !== null ? Reflect.get(j, 'blockdevices') : null);
  } catch { /* ignore */ }
  return labels;
}

export function duplicateLabels(labels: readonly string[]): string[] {
  return labels.filter((l, i) => labels.indexOf(l) !== i);
}
