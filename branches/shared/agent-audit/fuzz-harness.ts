// Typed fuzz testing harness for parsers — must never throw.

export function fuzzString(data: unknown): string {
  if (data == null) return '';
  if (typeof data === 'string') return data;
  try {
    if (ArrayBuffer.isView(data)) {
      return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('utf8');
    }
    if (data instanceof ArrayBuffer) {
      return Buffer.from(data).toString('utf8');
    }
  } catch {
    // fall through
  }
  return '';
}

export async function fuzzParser(
  parser: (input: string) => unknown,
  { seeds = [], randomCases = 500 }: { readonly seeds?: readonly string[]; readonly randomCases?: number } = {},
) {
  const failures: Array<{ input: string; error: string }> = [];
  const cases = [...seeds];
  for (let i = 0; i < randomCases; i += 1) {
    const len = Math.floor(Math.random() * 256);
    const buf = Buffer.alloc(len);
    for (let j = 0; j < len; j += 1) buf[j] = Math.floor(Math.random() * 256);
    cases.push(fuzzString(buf));
  }
  for (const input of cases) {
    try {
      parser(input);
    } catch (error: unknown) {
      failures.push({ input: input.slice(0, 80), error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { cases: cases.length, failures, passed: failures.length === 0 };
}

export default { fuzzParser, fuzzString };
