// Ansible playbook builders extracted from self-improvement-intelligence.

interface OptimisationExportRow {
  readonly id?: string;
  readonly type?: string;
  readonly key?: string;
  readonly value?: unknown;
  readonly description?: string;
  readonly note?: string;
  readonly when?: string;
}

function formatYamlScalar(value: unknown): string {
  if (typeof value === 'string') return `"${value.replace(/"/g, '\\"')}"`;
  return String(value);
}

function serializeTaskBody(module: string, body: unknown, lines: string[]): void {
  lines.push(`    ${module}:`);
  if (!body || typeof body !== 'object') return;
  for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
    lines.push(`      ${k}: ${formatYamlScalar(v)}`);
  }
}

function serializeTask(task: Readonly<Record<string, unknown>>, lines: string[]): void {
  lines.push(`  - name: ${task.name ?? 'task'}`);
  for (const [module, body] of Object.entries(task)) {
    if (module === 'name' || module === 'when') continue;
    serializeTaskBody(module, body, lines);
  }
  if (task.when) lines.push(`    when: ${task.when}`);
}

export function serializeAnsiblePlaybookYaml(playbook: {
  readonly hosts?: string;
  readonly tasks?: readonly Readonly<Record<string, unknown>>[];
} = {}): string {
  const lines = ['---', `hosts: ${playbook.hosts ?? 'localhost'}`, 'become: true', 'tasks:'];
  for (const task of playbook.tasks ?? []) {
    serializeTask(task, lines);
  }
  return lines.join('\n');
}

function buildSysctlTask(opt: OptimisationExportRow, distro: string) {
  return {
    name: `Set ${opt.key}`,
    'ansible.posix.sysctl': { name: opt.key, value: String(opt.value), state: 'present', reload: true },
    when: opt.when ?? `ansible_distribution | lower == '${distro}'`,
  };
}

function buildGrubTask(opt: OptimisationExportRow, distro: string) {
  const cmd = distro === 'fedora'
    ? `grubby --update-kernel=ALL --args="${opt.key}=${opt.value}"`
    : `sed -i 's/^GRUB_CMDLINE_LINUX=.*/GRUB_CMDLINE_LINUX="${opt.key}=${opt.value}"/' /etc/default/grub`;
  return {
    name: `Kernel param ${opt.key}`,
    'ansible.builtin.command': cmd,
    when: `ansible_distribution | lower == '${distro}'`,
  };
}

function buildManualTask(opt: OptimisationExportRow) {
  return {
    name: opt.description ?? opt.id,
    'ansible.builtin.debug': { msg: opt.note ?? 'manual step required' },
  };
}

export function buildAnsiblePlaybook(optimisations: readonly OptimisationExportRow[] = [], distro = 'fedora') {
  const tasks = optimisations.map(opt => {
    if (opt.type === 'sysctl') return buildSysctlTask(opt, distro);
    if (opt.type === 'grub') return buildGrubTask(opt, distro);
    return buildManualTask(opt);
  });
  return {
    hosts: 'localhost',
    become: true,
    tasks,
  };
}
