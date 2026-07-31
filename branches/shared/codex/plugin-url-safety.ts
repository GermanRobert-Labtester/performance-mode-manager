// SSRF-safe plugin URL validation.

function isPrivateIpv4(host: string): boolean {
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return false;
  const [a, b] = host.split('.').map(Number);
  const classAPrivate = a === 10 || a === 127 || a === 0;
  const classBPrivate = a === 172 && b >= 16 && b <= 31;
  const classCPrivate = a === 192 && b === 168;
  const linkLocal = a === 169 && b === 254;
  return classAPrivate || classBPrivate || classCPrivate || linkLocal;
}

function isBlockedHostname(host: string): boolean {
  const loopbackName = !host || host === 'localhost' || host.endsWith('.localhost');
  const loopbackIp6 = host === '::1' || host === '[::1]';
  return loopbackName || loopbackIp6 || isPrivateIpv4(host);
}

function parseHttpsUrl(safeUrl: string): URL | null {
  try {
    return new URL(safeUrl);
  } catch {
    return null;
  }
}

function hasUnsafeUrlParts(parsed: URL): boolean {
  if (parsed.protocol !== 'https:') return true;
  if (parsed.username || parsed.password) return true;
  if (parsed.port && parsed.port !== '443') return true;
  return isBlockedHostname(parsed.hostname.toLowerCase());
}

/** Block SSRF-ish HTTPS URLs (userinfo, literals to loopback/link-local/private). */
export function assertSafePluginUrl(url: string): string | null {
  const safeUrl = String(url ?? '').trim();
  const tooLong = safeUrl.length > 2048;
  const notHttps = !/^https:\/\//i.test(safeUrl);
  if (notHttps || tooLong) return null;

  const parsed = parseHttpsUrl(safeUrl);
  if (!parsed || hasUnsafeUrlParts(parsed)) return null;
  return safeUrl;
}
