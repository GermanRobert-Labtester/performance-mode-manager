export function pipewireAudioRule(context) {
  const audio = context.linuxSurface?.audio;
  if (!audio?.available) return [];
  const findings = [];
  if ((audio.xruns?.total ?? 0) >= 3) {
    findings.push({
      id: 'pipewire-xruns',
      severity: 'warning',
      category: 'audio',
      title: 'PipeWire buffer underruns/xruns detected',
      detail: `${audio.xruns.total} xrun(s)/underrun(s) in recent journal. Try quantum ${audio.profile?.quantum ?? 512} and ${(audio.profile?.systemHints ?? []).join('; ')}`,
      metadata: { profile: audio.profile, recordingStack: audio.recordingStack },
    });
  }
  if (audio.governor && audio.governor !== 'performance' && (audio.xruns?.total ?? 0) > 0) {
    findings.push({
      id: 'pipewire-governor-mismatch',
      severity: 'info',
      category: 'audio',
      title: 'CPU governor may affect audio latency',
      detail: `Current governor: ${audio.governor}. Low-latency audio often needs performance governor.`,
      suggestedFix: { type: 'applyContextGovernor', params: {} },
    });
  }
  return findings;
}