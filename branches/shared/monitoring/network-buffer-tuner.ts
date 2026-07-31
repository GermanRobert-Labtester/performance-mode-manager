export interface NetworkBufferInput {
  bandwidthMbps: unknown;
  rttMs: unknown;
}

export type NetworkBufferResult =
  | { available: false; reason: string }
  | {
    available: true;
    bdpBytes: number;
    recommendedBytes: number;
    explanation: string;
  };

export function calculateNetworkBuffers({
  bandwidthMbps,
  rttMs,
}: NetworkBufferInput): NetworkBufferResult {
  const bandwidth = Number(bandwidthMbps); const rtt = Number(rttMs);
  if (!Number.isFinite(bandwidth) || bandwidth <= 0 || !Number.isFinite(rtt) || rtt <= 0) return { available: false, reason: 'Bandwidth and RTT are required.' };
  const bdpBytes = Math.ceil((bandwidth * 1_000_000 / 8) * (rtt / 1000));
  const recommendedBytes = Math.min(64 * 1024 * 1024, Math.max(256 * 1024, 2 ** Math.ceil(Math.log2(bdpBytes * 2))));
  return { available: true, bdpBytes, recommendedBytes, explanation: `BDP is ${bdpBytes} bytes; a 2× window absorbs normal RTT variation.` };
}
