// Shared performance profiles for all UI variants

export interface ProfileSettings {
  cpuGovernor?: 'schedutil' | 'powersave' | 'performance';
  turbo?: boolean;
  swappiness?: number;
  cpuFreqMax?: 'max' | '1200MHz';
  disableCStates?: boolean;
  disableEnergyState?: boolean;
  clearSystemCaches?: boolean;
  clearUserCaches?: boolean;
  killBackgroundProcesses?: boolean;
  disableNicPowerSave?: boolean;
  setIoSchedulerPerformance?: boolean;
  vmDirtyRatio?: number;
  vmDirtyBackgroundRatio?: number;
}

export interface PerformanceProfile {
  name: string;
  icon: string;
  description: string;
  services: string[];
  processes: string[];
  settings: ProfileSettings;
  isCustom?: boolean;
}

export interface ProfileConfirmation {
  title: string;
  summary: string;
  actions: string[];
  risks: string[];
}

export interface SafeServiceMetadata {
  safe: boolean;
  impact: 'Low' | 'Medium' | 'High';
  power: string;
  what: string;
}

export const PROFILES: Readonly<Record<string, PerformanceProfile>> = {
  balanced: {
    name: 'Balanced',
    icon: '⚖️',
    description: 'Normal system operation',
    services: [],
    processes: [],
    settings: {
      cpuGovernor: 'schedutil',
      turbo: true,
      swappiness: 60,
      cpuFreqMax: 'max',
    }
  },
  'power-saver': {
    name: 'Power Saver',
    icon: '🔋',
    description: 'Optimized for battery life',
    services: ['bluetooth', 'cups', 'avahi-daemon'],
    processes: [],
    settings: {
      cpuGovernor: 'powersave',
      turbo: false,
      swappiness: 80,
      cpuFreqMax: 'max',
    }
  },
  performance: {
    name: 'Performance',
    icon: '🚀',
    description: 'Maximized gaming/rendering',
    services: ['bluetooth', 'cups', 'avahi-daemon'],
    processes: [],
    settings: {
      cpuGovernor: 'performance',
      turbo: true,
      swappiness: 30,
      cpuFreqMax: 'max',
    }
  },
  'extreme-power': {
    name: 'Extreme Power Saver',
    icon: '🔌',
    description: 'Maximum battery optimization',
    services: [
      'bluetooth', 'cups', 'avahi-daemon', 'ModemManager',
      'irqbalance', 'thermald', 'switcheroo-control'
    ],
    processes: ['firefox', 'chrome', 'evolution', 'spotify'],
    settings: {
      cpuGovernor: 'powersave',
      turbo: false,
      swappiness: 100,
      cpuFreqMax: '1200MHz',
    }
  },
  'extreme-performance': {
    name: 'Extreme Performance',
    icon: '⚡',
    description: 'Maximum system performance',
    services: [
      'bluetooth', 'cups', 'avahi-daemon', 'ModemManager',
      'geoclue', 'colord', 'packagekit', 'tuned', 'power-profiles-daemon',
      'thermald', 'sysstat', 'speech-dispatcher', 'fwupd',
    ],
    processes: [
      'firefox', 'chrome', 'chromium', 'brave', 'spotify', 'slack', 'discord',
      'telegram', 'teams', 'zoom', 'evolution', 'thunderbird', 'rhythmbox',
      'vlc', 'libreoffice', 'dropbox', 'onedrive',
    ],
    settings: {
      cpuGovernor: 'performance',
      turbo: true,
      swappiness: 10,
      cpuFreqMax: 'max',
      disableCStates: true,
      disableEnergyState: true,
      clearSystemCaches: true,
      clearUserCaches: true,
      killBackgroundProcesses: true,
      disableNicPowerSave: true,
      setIoSchedulerPerformance: true,
      vmDirtyRatio: 5,
      vmDirtyBackgroundRatio: 2,
    }
  },
  custom: {
    name: 'Custom',
    icon: '⚙️',
    description: 'User-defined configuration',
    services: [],
    processes: [],
    settings: {},
    isCustom: true,
  }
};

// Profiles that show a confirmation step before applying (aggressive changes).
export const PROFILES_REQUIRING_CONFIRMATION: Readonly<Record<string, ProfileConfirmation>> = {
  'extreme-performance': {
    title: 'Extreme Performance Mode',
    summary: 'This applies aggressive optimizations for maximum throughput.',
    actions: [
      'Stop non-essential services (Bluetooth, printing, updates, thermal daemon, etc.)',
      'Terminate background apps (browsers, chat, media players, office suites)',
      'Kill other high-CPU background processes (excluding desktop/session essentials)',
      'Clear system page cache and common user caches',
      'Set CPU governor to performance, enable turbo, minimize swap usage',
      'Disable NIC power saving and tune I/O scheduler for responsiveness',
    ],
    risks: [
      'Higher power draw and heat',
      'Stopped services stay off until you restart them or switch profiles',
      'Unsaved work in closed applications may be lost',
    ],
  },
};

export const PROFILE_RECOMMENDATIONS: Readonly<Record<string, string>> = {
  gaming: 'extreme-performance',
  rendering: 'extreme-performance',
  videoCall: 'performance',
  browsing: 'balanced',
  battery: 'extreme-power',
  coding: 'performance',
  idle: 'power-saver',
};

export const SAFE_SERVICES: Readonly<Record<string, SafeServiceMetadata>> = {
  bluetooth: { safe: true, impact: 'Low', power: '0.3W', what: 'Manages Bluetooth adapters and device pairing. Safe to stop if you don\'t use Bluetooth peripherals.' },
  cups: { safe: true, impact: 'Low', power: '0.1W', what: 'Print server (CUPS). Safe to stop if you never print.' },
  'cups-browsed': { safe: true, impact: 'Low', power: '0.1W', what: 'Auto-discovers network printers for CUPS. Safe to stop if you use a fixed/local printer or none at all.' },
  'avahi-daemon': { safe: true, impact: 'Low', power: '0.2W', what: 'Zeroconf/mDNS network discovery (finds printers, file shares, Chromecasts on the LAN). Safe to stop on a simple home network.' },
  ModemManager: { safe: true, impact: 'Low', power: '0.5W', what: 'Manages mobile broadband/cellular modems. Safe to stop if you have no SIM/WWAN hardware.' },
  irqbalance: { safe: true, impact: 'Low', power: '0.1W', what: 'Distributes hardware interrupts across CPU cores. Usually fine to stop on desktops; keep it running on servers under heavy I/O.' },
  thermald: { safe: true, impact: 'Medium', power: '0.4W', what: 'Intel thermal daemon that throttles CPU to prevent overheating. Stopping it removes a safety layer on Intel laptops — only disable if you have another thermal management solution.' },
  'switcheroo-control': { safe: true, impact: 'Low', power: '0.2W', what: 'Enables hybrid GPU (dGPU/iGPU) switching on laptops. Safe to stop on single-GPU systems.' },
  'geoclue': { safe: true, impact: 'Low', power: '0.1W', what: 'Location services used by apps like weather/maps. Safe to stop if you don\'t use location-aware apps.' },
  'colord': { safe: true, impact: 'Low', power: '0.1W', what: 'Manages ICC color profiles for monitors/printers. Safe to stop unless you rely on color-calibrated displays.' },
  'fwupd': { safe: true, impact: 'Low', power: '0.2W', what: 'Firmware update service (LVFS). Safe to stop; just remember to start it again before checking for firmware updates.' },
  'packagekit': { safe: true, impact: 'Medium', power: '0.4W', what: 'Background package-management/update-checking service. Safe to stop; you can still update manually via dnf.' },
  'sssd': { safe: true, impact: 'Low', power: '0.2W', what: 'System Security Services Daemon — handles centralized/enterprise login (LDAP, AD, Kerberos). Only relevant on domain-joined machines; safe to stop on standalone systems.' },
  'smartd': { safe: true, impact: 'Low', power: '0.1W', what: 'Monitors disk S.M.A.R.T. health and warns of impending drive failure. Safe to stop, but you lose early failure warnings.' },
  'iio-sensor-proxy': { safe: true, impact: 'Low', power: '0.1W', what: 'Exposes accelerometer/ambient-light sensors (auto screen rotation/brightness). Safe to stop on desktops or laptops without these sensors.' },
  'upower': { safe: true, impact: 'Low', power: '0.1W', what: 'Reports battery/power status to the desktop. Stopping it removes battery percentage/notifications — not recommended on laptops.' },
  'wpa_supplicant': { safe: true, impact: 'Medium', power: '0.3W', what: 'Manages Wi-Fi authentication (WPA/WPA2/WPA3). Required for Wi-Fi — only stop if you\'re on a wired connection.' },
  'rtkit-daemon': { safe: true, impact: 'Low', power: '0.1W', what: 'Grants real-time scheduling priority to audio processes (via PipeWire/PulseAudio) to prevent crackling. Stopping it can cause audio glitches under load.' },
  'accounts-daemon': { safe: true, impact: 'Low', power: '0.1W', what: 'Manages user account metadata (avatars, login screen info) for the desktop greeter. Safe to stop; login screen may lose some user details.' },
  bolt: { safe: true, impact: 'Low', power: '0.1W', what: 'Manages Thunderbolt device authorization. Safe to stop if you have no Thunderbolt devices.' },
  'boltd': { safe: true, impact: 'Low', power: '0.1W', what: 'Alias/alternate unit name for the Thunderbolt device manager. Safe to stop if you have no Thunderbolt devices.' },
  'ModemManager-inhibit': { safe: true, impact: 'Low', power: '0.1W', what: 'Helper unit for ModemManager suspend/resume handling. Safe to stop alongside ModemManager.' },
  'speech-dispatcher': { safe: true, impact: 'Low', power: '0.1W', what: 'Text-to-speech backend for accessibility features. Safe to stop if you don\'t use screen-reader/speech features.' },
  'gpm': { safe: true, impact: 'Low', power: '0.1W', what: 'Console (non-X11) mouse support daemon. Safe to stop on a graphical-only desktop system.' },
  'nfs-client.target': { safe: true, impact: 'Low', power: '0.1W', what: 'Enables mounting NFS network shares. Safe to stop if you don\'t use NFS.' },
  'rpcbind': { safe: true, impact: 'Low', power: '0.1W', what: 'RPC port-mapping service used by NFS/NIS. Safe to stop if you don\'t use NFS or legacy RPC services.' },
  'nfs-server': { safe: true, impact: 'Low', power: '0.1W', what: 'Serves NFS shares to other machines. Safe to stop if you don\'t host network file shares.' },
  'nfs-mountd': { safe: true, impact: 'Low', power: '0.1W', what: 'Handles mount requests for NFS shares you\'re hosting. Safe to stop alongside nfs-server.' },
  'nfs-idmapd': { safe: true, impact: 'Low', power: '0.1W', what: 'Maps NFSv4 user/group IDs. Safe to stop if you don\'t use NFSv4.' },
  'rpc-statd': { safe: true, impact: 'Low', power: '0.1W', what: 'NFS file-locking status daemon. Safe to stop if you don\'t use NFS.' },
  firewalld: { safe: false, impact: 'High', power: '0.3W', what: 'Dynamic firewall manager. Stopping it removes network protection — only disable temporarily for troubleshooting, and prefer a replacement firewall if disabling permanently.' },
  docker: { safe: true, impact: 'Medium', power: '0.6W', what: 'Docker container runtime. Safe to stop if you\'re not running containers right now; restart before your next `docker` command.' },
  libvirtd: { safe: true, impact: 'Medium', power: '0.5W', what: 'Virtualization management daemon (libvirt/KVM/QEMU). Safe to stop if you don\'t run virtual machines.' },
  virtqemud: { safe: true, impact: 'Low', power: '0.2W', what: 'Modular libvirt QEMU driver daemon. Safe to stop alongside libvirtd if you don\'t use VMs.' },
  virtnetworkd: { safe: true, impact: 'Low', power: '0.1W', what: 'Modular libvirt network driver daemon. Safe to stop alongside libvirtd if you don\'t use VMs.' },
  virtstoraged: { safe: true, impact: 'Low', power: '0.1W', what: 'Modular libvirt storage driver daemon. Safe to stop alongside libvirtd if you don\'t use VMs.' },
  earlyoom: { safe: true, impact: 'Low', power: '0.1W', what: 'Kills memory-hogging processes before the kernel OOM-killer triggers, keeping the desktop responsive under memory pressure. Recommended to keep running.' },
  cpupower: { safe: true, impact: 'Low', power: '0.1W', what: 'Applies a one-shot CPU frequency/governor policy at boot. Safe to stop; this app manages CPU governor directly via profiles.' },
  'auto-cpufreq': { safe: false, impact: 'High', power: '0.2W', what: 'Automatic CPU speed/power optimizer. Conflicts with this app\'s own governor control — disable one or the other, not both simultaneously by accident.' },
  tlp: { safe: false, impact: 'High', power: '0.2W', what: 'Advanced power-management tool (battery charge thresholds, runtime PM). Conflicts with this app\'s power profiles — running both can fight over settings.' },
  tuned: { safe: false, impact: 'High', power: '0.2W', what: 'Red Hat/Fedora\'s adaptive tuning daemon (applies performance/power profiles). Conflicts with this app\'s own profiles — pick one tuning tool at a time.' },
  'tuned-ppd': { safe: false, impact: 'Medium', power: '0.1W', what: 'power-profiles-daemon compatibility shim for tuned. Safe to stop only if tuned itself is also stopped.' },
  'power-profiles-daemon': { safe: false, impact: 'Medium', power: '0.1W', what: 'GNOME/KDE power profile switcher (Balanced/Performance/Power Saver). Overlaps with this app\'s profiles — stopping it prevents the two from fighting over CPU governor settings.' },
  sysstat: { safe: true, impact: 'Low', power: '0.1W', what: 'Collects historical system performance statistics (sar). Safe to stop if you don\'t need long-term performance history.' },
  lm_sensors: { safe: true, impact: 'Low', power: '0.1W', what: 'Initializes hardware sensor modules at boot (temps, fan speeds). Safe to stop after boot; sensor readings may become stale.' },
  fancontrol: { safe: false, impact: 'Medium', power: '0W', what: 'Custom fan-speed control based on a manual configuration. Stopping it returns fans to firmware/BIOS control — usually safe, but verify cooling behavior after disabling.' },
  crond: { safe: false, impact: 'Medium', power: '0.1W', what: 'Runs scheduled cron jobs (backups, maintenance scripts, timers). Stopping it silently breaks anything relying on cron — check for important jobs first.' },
  logrotate: { safe: false, impact: 'Low', power: '0W', what: 'Rotates and compresses log files on a timer. Safe to stop short-term; leaving it off long-term lets logs grow unbounded.' },
  fstrim: { safe: true, impact: 'Low', power: '0W', what: 'Periodic SSD TRIM maintenance timer. Safe to stop temporarily; disabling long-term can slowly degrade SSD write performance.' },
  'NetworkManager-wait-online': { safe: true, impact: 'Low', power: '0W', what: 'Blocks boot until NetworkManager reports connectivity. Mask on laptops if you do not need network before login.' },
  'dnf-makecache': { safe: true, impact: 'Low', power: '0W', what: 'Refreshes DNF metadata at boot. Mask to shorten boot; first manual dnf may be slower.' },
  mcelog: { safe: true, impact: 'Low', power: '0.1W', what: 'Logs hardware machine-check (CPU/memory error) events. Safe to stop; you lose early hardware-fault logging.' },
};

export const CRITICAL_SERVICES: readonly string[] = [
  'NetworkManager',
  'systemd-journald',
  'systemd-logind',
  'pulseaudio',
  'dbus',
];
