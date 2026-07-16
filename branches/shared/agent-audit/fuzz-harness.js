// Fuzz testing harness for parsers — must never throw.

export function fuzzString(data) {
  if (data == null) return '';
  if (typeof data === 'string') return data;
  try {
    return Buffer.from(data).toString('utf8');
  } catch {
    return '';
  }
}

export async function fuzzParser(parser, { seeds = [], randomCases = 500 } = {}) {
  const failures = [];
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
    } catch (error) {
      failures.push({ input: input.slice(0, 80), error: error?.message });
    }
  }
  return { cases: cases.length, failures, passed: failures.length === 0 };
}

export default { fuzzParser, fuzzString };