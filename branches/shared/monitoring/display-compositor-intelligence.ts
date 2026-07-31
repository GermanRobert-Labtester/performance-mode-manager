// Display server detection, VRR, compositor frame health, Wayland protocols.

export function detectDisplayServer(
  env: Readonly<Record<string, string | undefined>> = {},
) {
  const sessionType = env.XDG_SESSION_TYPE ?? (env.WAYLAND_DISPLAY ? 'wayland' : env.DISPLAY ? 'x11' : 'unknown');
  let compositor = 'unknown';
  if (/kde|kwin/i.test(env.XDG_CURRENT_DESKTOP ?? '') || env.KDE_FULL_SESSION) compositor = 'kwin';
  else if (/gnome/i.test(env.XDG_CURRENT_DESKTOP ?? '')) compositor = 'mutter';
  else if (env.SWAYSOCK) compositor = 'sway';
  else if (env.HYPRLAND_INSTANCE_SIGNATURE) compositor = 'hyprland';
  return { sessionType, compositor, wayland: sessionType === 'wayland', x11: sessionType === 'x11' };
}

export function parseVrrCapability(text: unknown) {
  const supported = /vrr|variable.*refresh|adaptive_sync/i.test(String(text ?? ''));
  const enabled = /vrr.*enabled|active.*vrr/i.test(String(text ?? ''));
  return {
    supported,
    enabled,
    hint: supported && !enabled
      ? 'VRR capable but disabled — enable in compositor settings (KWin: Allow variable refresh rate).'
      : null,
  };
}

export function parseWaylandProtocols(text: unknown) {
  const protocols = String(text ?? '').split('\n').filter((line) => /:\s*zw?wl_/.test(line));
  const names = protocols.flatMap((line) => {
    const name = line.split(':')[1]?.trim();
    return name ? [name] : [];
  });
  const missing: string[] = [];
  if (!names.some((name) => /xdg_shell/i.test(name))) missing.push('xdg_shell');
  if (!names.some((name) => /gtk_shell/i.test(name))) missing.push('optional: gtk_shell');
  return { protocols: names.slice(0, 30), count: names.length, missing };
}

export function parseKwinFrameStats(text: unknown) {
  const drops = Number.parseInt(/dropped.*?(\d+)/i.exec(String(text ?? ''))?.[1] ?? '0', 10);
  return {
    frameDrops: drops,
    degraded: drops > 10,
    message: drops > 10 ? 'Compositor dropping frames — check GPU load and VRR settings.' : null,
  };
}
