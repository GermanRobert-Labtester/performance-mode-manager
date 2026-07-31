// Network Filesystems intelligence — features 11–20.
import {
  cmd, readSys, makeFeature, guidanceFeature, emptyCollector,
} from './helpers.js';


export async function collectNetfsIntelligence() {
  try {
    
    const exports = await cmd('exportfs', ['-v'], 5_000);
    const mounts = await cmd('findmnt', ['-t', 'nfs,nfs4,cifs,fuse.sshfs', '-n'], 5_000);
    const fscache = await readSys('/proc/fs/fscache/stats');
    const cifs = await readSys('/proc/fs/cifs/DebugData');
    const locks = await readSys('/proc/locks');
    const autoFiles = await cmd('ls', ['/etc'], 3_000);
    const hasAuto = /auto\./.test(autoFiles ?? '');
    const nfsMounts = (mounts ?? '').split('\n').filter(Boolean);
    const features: ReturnType<typeof emptyCollector>['features'] = {};
    features[11] = makeFeature(exports != null ? 'ok' : 'info', { exports: exports?.slice(0, 800) ?? null },
      exports ? 'NFS export policy sample available' : 'exportfs unavailable or no exports', []);
    features[12] = makeFeature(nfsMounts.length ? 'ok' : 'info', { mounts: nfsMounts.slice(0, 12) },
      nfsMounts.length ? `${nfsMounts.length} remote FS mount(s)` : 'No nfs/cifs mounts', []);
    features[13] = makeFeature(locks != null ? 'ok' : 'info', { lockSample: locks?.split('\n').slice(0, 15) ?? [] },
      locks ? 'Kernel lock table sampled for NFS lock recovery' : 'Could not read /proc/locks', []);
    features[14] = guidanceFeature('info', { tools: ['rpc.gssd', 'klist'] }, 'NFS Kerberos security validator (guidance)', []);
    features[15] = makeFeature(fscache != null ? 'ok' : 'info', { present: fscache != null },
      fscache ? 'FS-Cache stats present' : 'FS-Cache not active', []);
    features[16] = makeFeature(cifs != null ? 'ok' : 'info', { sample: cifs?.slice(0, 500) ?? null },
      cifs ? 'CIFS DebugData available for dialect/signing audit' : 'No CIFS DebugData', []);
    features[17] = guidanceFeature('info', {}, 'SMB multichannel path monitor (guidance)', []);
    features[18] = guidanceFeature('info', { pattern: 'credentials= file mode 0600' }, 'CIFS credential isolation wizard (guidance)', []);
    features[19] = makeFeature(hasAuto ? 'ok' : 'info', { hasAuto }, hasAuto ? 'autofs map files present under /etc' : 'No auto.* maps detected', []);
    features[20] = guidanceFeature('info', { tools: ['findmnt', 'fuser', 'umount -l'] }, 'Stale remote mount recovery orchestrator (guidance)', []);
    return { available: Boolean(exports || mounts || fscache || cifs), features };

  } catch {
    return emptyCollector();
  }
}
