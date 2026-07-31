// Catalog of 200 Linux V6 desktop/peripheral features (net-new — zero overlap with V1–V5).

const SUBSYSTEMS = Object.freeze([
  "usb-mgmt",
  "thunderbolt-usb4",
  "bluetooth-desktop",
  "libinput-input",
  "tablets",
  "webcam",
  "sensors-env",
  "udev-rules",
  "media-automount",
  "logind-seats",
  "xdg-portals",
  "clipboard",
  "mime-defaults",
  "notifications",
  "a11y-desktop",
  "tokens-fido",
  "secret-services",
  "game-controllers",
  "desktop-search",
  "kiosk-classroom"
] as const);

export type LinuxV6Subsystem = typeof SUBSYSTEMS[number];
export type FeatureComplexity = 'low' | 'medium' | 'high';

export interface LinuxV6FeatureMeta {
  readonly id: number;
  readonly subsystem: LinuxV6Subsystem;
  readonly title: string;
  readonly complexity: FeatureComplexity;
  readonly interfaces: readonly string[];
  readonly moduleKey: LinuxV6Subsystem;
  readonly collector: string;
}

type FeatArgs = {
  readonly id: number;
  readonly subsystem: LinuxV6Subsystem;
  readonly title: string;
  readonly complexity: FeatureComplexity;
  readonly interfaces: readonly string[];
  readonly moduleKey: LinuxV6Subsystem;
  readonly collector: string;
};

function feat({ id, subsystem, title, complexity, interfaces, moduleKey, collector }: FeatArgs): LinuxV6FeatureMeta {
  return { id, subsystem, title, complexity, interfaces, moduleKey, collector };
}

export const IMPLEMENTED_COLLECTORS = Object.freeze(new Set([
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153, 154, 155, 156, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200,
]));

export const LINUX_V6_FEATURES: readonly LinuxV6FeatureMeta[] = Object.freeze([
  feat({ id: 1, subsystem: "usb-mgmt", title: "USB Connection Timeline", complexity: "medium", interfaces: ["lsusb","sysfs","journalctl","udevadm"], moduleKey: "usb-mgmt", collector: "usb-connection-timeline" }),
  feat({ id: 2, subsystem: "usb-mgmt", title: "USB Descriptor Explorer", complexity: "medium", interfaces: ["lsusb","sysfs","journalctl","udevadm"], moduleKey: "usb-mgmt", collector: "usb-descriptor-explorer" }),
  feat({ id: 3, subsystem: "usb-mgmt", title: "USB Power Budget Viewer", complexity: "medium", interfaces: ["lsusb","sysfs","journalctl","udevadm"], moduleKey: "usb-mgmt", collector: "usb-power-budget-viewer" }),
  feat({ id: 4, subsystem: "usb-mgmt", title: "Flapping USB Detector", complexity: "medium", interfaces: ["lsusb","sysfs","journalctl","udevadm"], moduleKey: "usb-mgmt", collector: "flapping-usb-detector" }),
  feat({ id: 5, subsystem: "usb-mgmt", title: "USB Port Topology Map", complexity: "medium", interfaces: ["lsusb","sysfs","journalctl","udevadm"], moduleKey: "usb-mgmt", collector: "usb-port-topology-map" }),
  feat({ id: 6, subsystem: "usb-mgmt", title: "USB Speed Downgrade Alert", complexity: "medium", interfaces: ["lsusb","sysfs","journalctl","udevadm"], moduleKey: "usb-mgmt", collector: "usb-speed-downgrade-alert" }),
  feat({ id: 7, subsystem: "usb-mgmt", title: "USB Autosuspend Exceptions", complexity: "high", interfaces: ["lsusb","sysfs","journalctl","udevadm"], moduleKey: "usb-mgmt", collector: "usb-autosuspend-exceptions" }),
  feat({ id: 8, subsystem: "usb-mgmt", title: "USB Driver Rebind Tool", complexity: "high", interfaces: ["lsusb","sysfs","journalctl","udevadm"], moduleKey: "usb-mgmt", collector: "usb-driver-rebind-tool" }),
  feat({ id: 9, subsystem: "usb-mgmt", title: "Unknown USB Device Advisor", complexity: "medium", interfaces: ["lsusb","sysfs","journalctl","udevadm"], moduleKey: "usb-mgmt", collector: "unknown-usb-device-advisor" }),
  feat({ id: 10, subsystem: "usb-mgmt", title: "USB Evidence Snapshot", complexity: "medium", interfaces: ["lsusb","sysfs","journalctl","udevadm"], moduleKey: "usb-mgmt", collector: "usb-evidence-snapshot" }),
  feat({ id: 11, subsystem: "thunderbolt-usb4", title: "Thunderbolt Authorization Center", complexity: "high", interfaces: ["boltctl","sysfs","fwupd","journalctl"], moduleKey: "thunderbolt-usb4", collector: "thunderbolt-authorization-center" }),
  feat({ id: 12, subsystem: "thunderbolt-usb4", title: "Thunderbolt Security-Level Inspector", complexity: "medium", interfaces: ["boltctl","sysfs","fwupd","journalctl"], moduleKey: "thunderbolt-usb4", collector: "thunderbolt-security-level-inspector" }),
  feat({ id: 13, subsystem: "thunderbolt-usb4", title: "USB4 Tunnel Viewer", complexity: "medium", interfaces: ["boltctl","sysfs","fwupd","journalctl"], moduleKey: "thunderbolt-usb4", collector: "usb4-tunnel-viewer" }),
  feat({ id: 14, subsystem: "thunderbolt-usb4", title: "Dock Capability Matrix", complexity: "medium", interfaces: ["boltctl","sysfs","fwupd","journalctl"], moduleKey: "thunderbolt-usb4", collector: "dock-capability-matrix" }),
  feat({ id: 15, subsystem: "thunderbolt-usb4", title: "Dock Firmware Watcher", complexity: "medium", interfaces: ["boltctl","sysfs","fwupd","journalctl"], moduleKey: "thunderbolt-usb4", collector: "dock-firmware-watcher" }),
  feat({ id: 16, subsystem: "thunderbolt-usb4", title: "Thunderbolt Device Trust History", complexity: "medium", interfaces: ["boltctl","sysfs","fwupd","journalctl"], moduleKey: "thunderbolt-usb4", collector: "thunderbolt-device-trust-history" }),
  feat({ id: 17, subsystem: "thunderbolt-usb4", title: "Dock Resume Failure Detector", complexity: "medium", interfaces: ["boltctl","sysfs","fwupd","journalctl"], moduleKey: "thunderbolt-usb4", collector: "dock-resume-failure-detector" }),
  feat({ id: 18, subsystem: "thunderbolt-usb4", title: "External PCIe Risk Warning", complexity: "medium", interfaces: ["boltctl","sysfs","fwupd","journalctl"], moduleKey: "thunderbolt-usb4", collector: "external-pcie-risk-warning" }),
  feat({ id: 19, subsystem: "thunderbolt-usb4", title: "Dock Bandwidth Estimator", complexity: "medium", interfaces: ["boltctl","sysfs","fwupd","journalctl"], moduleKey: "thunderbolt-usb4", collector: "dock-bandwidth-estimator" }),
  feat({ id: 20, subsystem: "thunderbolt-usb4", title: "Thunderbolt Recovery Assistant", complexity: "high", interfaces: ["boltctl","sysfs","fwupd","journalctl"], moduleKey: "thunderbolt-usb4", collector: "thunderbolt-recovery-assistant" }),
  feat({ id: 21, subsystem: "bluetooth-desktop", title: "Bluetooth Connection History", complexity: "medium", interfaces: ["bluetoothctl","btmgmt","BlueZ","journalctl"], moduleKey: "bluetooth-desktop", collector: "bluetooth-connection-history" }),
  feat({ id: 22, subsystem: "bluetooth-desktop", title: "Bluetooth Codec Inspector", complexity: "medium", interfaces: ["bluetoothctl","btmgmt","BlueZ","journalctl"], moduleKey: "bluetooth-desktop", collector: "bluetooth-codec-inspector" }),
  feat({ id: 23, subsystem: "bluetooth-desktop", title: "Bluetooth Profile Switcher", complexity: "high", interfaces: ["bluetoothctl","btmgmt","BlueZ","journalctl"], moduleKey: "bluetooth-desktop", collector: "bluetooth-profile-switcher" }),
  feat({ id: 24, subsystem: "bluetooth-desktop", title: "Bluetooth Interference Advisor", complexity: "medium", interfaces: ["bluetoothctl","btmgmt","BlueZ","journalctl"], moduleKey: "bluetooth-desktop", collector: "bluetooth-interference-advisor" }),
  feat({ id: 25, subsystem: "bluetooth-desktop", title: "Stale Pairing Cleaner", complexity: "high", interfaces: ["bluetoothctl","btmgmt","BlueZ","journalctl"], moduleKey: "bluetooth-desktop", collector: "stale-pairing-cleaner" }),
  feat({ id: 26, subsystem: "bluetooth-desktop", title: "Bluetooth Battery Dashboard", complexity: "medium", interfaces: ["bluetoothctl","btmgmt","BlueZ","journalctl"], moduleKey: "bluetooth-desktop", collector: "bluetooth-battery-dashboard" }),
  feat({ id: 27, subsystem: "bluetooth-desktop", title: "Bluetooth Wake Controller", complexity: "high", interfaces: ["bluetoothctl","btmgmt","BlueZ","journalctl"], moduleKey: "bluetooth-desktop", collector: "bluetooth-wake-controller" }),
  feat({ id: 28, subsystem: "bluetooth-desktop", title: "Bluetooth Latency Tester", complexity: "medium", interfaces: ["bluetoothctl","btmgmt","BlueZ","journalctl"], moduleKey: "bluetooth-desktop", collector: "bluetooth-latency-tester" }),
  feat({ id: 29, subsystem: "bluetooth-desktop", title: "Bluetooth Adapter Comparison", complexity: "medium", interfaces: ["bluetoothctl","btmgmt","BlueZ","journalctl"], moduleKey: "bluetooth-desktop", collector: "bluetooth-adapter-comparison" }),
  feat({ id: 30, subsystem: "bluetooth-desktop", title: "Bluetooth Service Browser", complexity: "medium", interfaces: ["bluetoothctl","btmgmt","BlueZ","journalctl"], moduleKey: "bluetooth-desktop", collector: "bluetooth-service-browser" }),
  feat({ id: 31, subsystem: "libinput-input", title: "Input Device Event Viewer", complexity: "medium", interfaces: ["libinput","/dev/input","evdev","xinput"], moduleKey: "libinput-input", collector: "input-device-event-viewer" }),
  feat({ id: 32, subsystem: "libinput-input", title: "Touchpad Gesture Studio", complexity: "high", interfaces: ["libinput","/dev/input","evdev","xinput"], moduleKey: "libinput-input", collector: "touchpad-gesture-studio" }),
  feat({ id: 33, subsystem: "libinput-input", title: "Palm-Rejection Tester", complexity: "medium", interfaces: ["libinput","/dev/input","evdev","xinput"], moduleKey: "libinput-input", collector: "palm-rejection-tester" }),
  feat({ id: 34, subsystem: "libinput-input", title: "Pointer Acceleration Visualizer", complexity: "medium", interfaces: ["libinput","/dev/input","evdev","xinput"], moduleKey: "libinput-input", collector: "pointer-acceleration-visualizer" }),
  feat({ id: 35, subsystem: "libinput-input", title: "Mouse Polling-Rate Monitor", complexity: "medium", interfaces: ["libinput","/dev/input","evdev","xinput"], moduleKey: "libinput-input", collector: "mouse-polling-rate-monitor" }),
  feat({ id: 36, subsystem: "libinput-input", title: "Keyboard Rollover Tester", complexity: "medium", interfaces: ["libinput","/dev/input","evdev","xinput"], moduleKey: "libinput-input", collector: "keyboard-rollover-tester" }),
  feat({ id: 37, subsystem: "libinput-input", title: "Stuck-Key Detector", complexity: "medium", interfaces: ["libinput","/dev/input","evdev","xinput"], moduleKey: "libinput-input", collector: "stuck-key-detector" }),
  feat({ id: 38, subsystem: "libinput-input", title: "Per-Device Input Profiles", complexity: "high", interfaces: ["libinput","/dev/input","evdev","xinput"], moduleKey: "libinput-input", collector: "per-device-input-profiles" }),
  feat({ id: 39, subsystem: "libinput-input", title: "Input Remapping Conflict Checker", complexity: "medium", interfaces: ["libinput","/dev/input","evdev","xinput"], moduleKey: "libinput-input", collector: "input-remapping-conflict-checker" }),
  feat({ id: 40, subsystem: "libinput-input", title: "Input Device Health Report", complexity: "medium", interfaces: ["libinput","/dev/input","evdev","xinput"], moduleKey: "libinput-input", collector: "input-device-health-report" }),
  feat({ id: 41, subsystem: "tablets", title: "Tablet Mapping Calibrator", complexity: "high", interfaces: ["libwacom","OpenTabletDriver","udev","X11"], moduleKey: "tablets", collector: "tablet-mapping-calibrator" }),
  feat({ id: 42, subsystem: "tablets", title: "Stylus Pressure Visualizer", complexity: "medium", interfaces: ["libwacom","OpenTabletDriver","udev","X11"], moduleKey: "tablets", collector: "stylus-pressure-visualizer" }),
  feat({ id: 43, subsystem: "tablets", title: "Stylus Button Mapper", complexity: "high", interfaces: ["libwacom","OpenTabletDriver","udev","X11"], moduleKey: "tablets", collector: "stylus-button-mapper" }),
  feat({ id: 44, subsystem: "tablets", title: "Tablet Profile Auto-Switching", complexity: "high", interfaces: ["libwacom","OpenTabletDriver","udev","X11"], moduleKey: "tablets", collector: "tablet-profile-auto-switching" }),
  feat({ id: 45, subsystem: "tablets", title: "Tablet Rotation Synchronizer", complexity: "medium", interfaces: ["libwacom","OpenTabletDriver","udev","X11"], moduleKey: "tablets", collector: "tablet-rotation-synchronizer" }),
  feat({ id: 46, subsystem: "tablets", title: "Multi-Stylus Identity Manager", complexity: "medium", interfaces: ["libwacom","OpenTabletDriver","udev","X11"], moduleKey: "tablets", collector: "multi-stylus-identity-manager" }),
  feat({ id: 47, subsystem: "tablets", title: "Express-Key Layout Editor", complexity: "high", interfaces: ["libwacom","OpenTabletDriver","udev","X11"], moduleKey: "tablets", collector: "express-key-layout-editor" }),
  feat({ id: 48, subsystem: "tablets", title: "Tablet Latency Monitor", complexity: "medium", interfaces: ["libwacom","OpenTabletDriver","udev","X11"], moduleKey: "tablets", collector: "tablet-latency-monitor" }),
  feat({ id: 49, subsystem: "tablets", title: "Creative Device Compatibility Report", complexity: "medium", interfaces: ["libwacom","OpenTabletDriver","udev","X11"], moduleKey: "tablets", collector: "creative-device-compatibility-report" }),
  feat({ id: 50, subsystem: "tablets", title: "Tablet Configuration Backup", complexity: "medium", interfaces: ["libwacom","OpenTabletDriver","udev","X11"], moduleKey: "tablets", collector: "tablet-configuration-backup" }),
  feat({ id: 51, subsystem: "webcam", title: "Camera Capability Explorer", complexity: "medium", interfaces: ["v4l2-ctl","/dev/video","PipeWire","portal"], moduleKey: "webcam", collector: "camera-capability-explorer" }),
  feat({ id: 52, subsystem: "webcam", title: "Webcam Preview Lab", complexity: "medium", interfaces: ["v4l2-ctl","/dev/video","PipeWire","portal"], moduleKey: "webcam", collector: "webcam-preview-lab" }),
  feat({ id: 53, subsystem: "webcam", title: "Camera Privacy Activity Log", complexity: "medium", interfaces: ["v4l2-ctl","/dev/video","PipeWire","portal"], moduleKey: "webcam", collector: "camera-privacy-activity-log" }),
  feat({ id: 54, subsystem: "webcam", title: "Camera Device Reservation Alert", complexity: "medium", interfaces: ["v4l2-ctl","/dev/video","PipeWire","portal"], moduleKey: "webcam", collector: "camera-device-reservation-alert" }),
  feat({ id: 55, subsystem: "webcam", title: "Webcam Frame-Drop Monitor", complexity: "medium", interfaces: ["v4l2-ctl","/dev/video","PipeWire","portal"], moduleKey: "webcam", collector: "webcam-frame-drop-monitor" }),
  feat({ id: 56, subsystem: "webcam", title: "Virtual Camera Manager", complexity: "high", interfaces: ["v4l2-ctl","/dev/video","PipeWire","portal"], moduleKey: "webcam", collector: "virtual-camera-manager" }),
  feat({ id: 57, subsystem: "webcam", title: "Camera Format Optimizer", complexity: "medium", interfaces: ["v4l2-ctl","/dev/video","PipeWire","portal"], moduleKey: "webcam", collector: "camera-format-optimizer" }),
  feat({ id: 58, subsystem: "webcam", title: "Multi-Camera Naming Tool", complexity: "medium", interfaces: ["v4l2-ctl","/dev/video","PipeWire","portal"], moduleKey: "webcam", collector: "multi-camera-naming-tool" }),
  feat({ id: 59, subsystem: "webcam", title: "Camera Permission Tester", complexity: "medium", interfaces: ["v4l2-ctl","/dev/video","PipeWire","portal"], moduleKey: "webcam", collector: "camera-permission-tester" }),
  feat({ id: 60, subsystem: "webcam", title: "Webcam Diagnostic Bundle", complexity: "medium", interfaces: ["v4l2-ctl","/dev/video","PipeWire","portal"], moduleKey: "webcam", collector: "webcam-diagnostic-bundle" }),
  feat({ id: 61, subsystem: "sensors-env", title: "Ambient-Light Sensor Monitor", complexity: "medium", interfaces: ["iio","iio-sensor-proxy","sysfs","journalctl"], moduleKey: "sensors-env", collector: "ambient-light-sensor-monitor" }),
  feat({ id: 62, subsystem: "sensors-env", title: "Orientation Sensor Tester", complexity: "medium", interfaces: ["iio","iio-sensor-proxy","sysfs","journalctl"], moduleKey: "sensors-env", collector: "orientation-sensor-tester" }),
  feat({ id: 63, subsystem: "sensors-env", title: "Hinge-Angle Inspector", complexity: "medium", interfaces: ["iio","iio-sensor-proxy","sysfs","journalctl"], moduleKey: "sensors-env", collector: "hinge-angle-inspector" }),
  feat({ id: 64, subsystem: "sensors-env", title: "Proximity Sensor Viewer", complexity: "medium", interfaces: ["iio","iio-sensor-proxy","sysfs","journalctl"], moduleKey: "sensors-env", collector: "proximity-sensor-viewer" }),
  feat({ id: 65, subsystem: "sensors-env", title: "Sensor Calibration Assistant", complexity: "high", interfaces: ["iio","iio-sensor-proxy","sysfs","journalctl"], moduleKey: "sensors-env", collector: "sensor-calibration-assistant" }),
  feat({ id: 66, subsystem: "sensors-env", title: "Sensor Event Timeline", complexity: "medium", interfaces: ["iio","iio-sensor-proxy","sysfs","journalctl"], moduleKey: "sensors-env", collector: "sensor-event-timeline" }),
  feat({ id: 67, subsystem: "sensors-env", title: "Automatic Rotation Debugger", complexity: "medium", interfaces: ["iio","iio-sensor-proxy","sysfs","journalctl"], moduleKey: "sensors-env", collector: "automatic-rotation-debugger" }),
  feat({ id: 68, subsystem: "sensors-env", title: "IIO Device Explorer", complexity: "medium", interfaces: ["iio","iio-sensor-proxy","sysfs","journalctl"], moduleKey: "sensors-env", collector: "iio-device-explorer" }),
  feat({ id: 69, subsystem: "sensors-env", title: "Sensor Sampling Profiler", complexity: "medium", interfaces: ["iio","iio-sensor-proxy","sysfs","journalctl"], moduleKey: "sensors-env", collector: "sensor-sampling-profiler" }),
  feat({ id: 70, subsystem: "sensors-env", title: "Sensor Privacy Toggle", complexity: "high", interfaces: ["iio","iio-sensor-proxy","sysfs","journalctl"], moduleKey: "sensors-env", collector: "sensor-privacy-toggle" }),
  feat({ id: 71, subsystem: "udev-rules", title: "Udev Rule Builder", complexity: "high", interfaces: ["udevadm","/etc/udev/rules.d","systemd-udevd"], moduleKey: "udev-rules", collector: "udev-rule-builder" }),
  feat({ id: 72, subsystem: "udev-rules", title: "Udev Rule Simulator", complexity: "medium", interfaces: ["udevadm","/etc/udev/rules.d","systemd-udevd"], moduleKey: "udev-rules", collector: "udev-rule-simulator" }),
  feat({ id: 73, subsystem: "udev-rules", title: "Udev Property Diff Viewer", complexity: "medium", interfaces: ["udevadm","/etc/udev/rules.d","systemd-udevd"], moduleKey: "udev-rules", collector: "udev-property-diff-viewer" }),
  feat({ id: 74, subsystem: "udev-rules", title: "Conflicting Udev Rule Detector", complexity: "medium", interfaces: ["udevadm","/etc/udev/rules.d","systemd-udevd"], moduleKey: "udev-rules", collector: "conflicting-udev-rule-detector" }),
  feat({ id: 75, subsystem: "udev-rules", title: "Persistent Device Naming Wizard", complexity: "high", interfaces: ["udevadm","/etc/udev/rules.d","systemd-udevd"], moduleKey: "udev-rules", collector: "persistent-device-naming-wizard" }),
  feat({ id: 76, subsystem: "udev-rules", title: "Udev Event Storm Detector", complexity: "medium", interfaces: ["udevadm","/etc/udev/rules.d","systemd-udevd"], moduleKey: "udev-rules", collector: "udev-event-storm-detector" }),
  feat({ id: 77, subsystem: "udev-rules", title: "Device Permission Rule Auditor", complexity: "medium", interfaces: ["udevadm","/etc/udev/rules.d","systemd-udevd"], moduleKey: "udev-rules", collector: "device-permission-rule-auditor" }),
  feat({ id: 78, subsystem: "udev-rules", title: "Udev Execution Profiler", complexity: "medium", interfaces: ["udevadm","/etc/udev/rules.d","systemd-udevd"], moduleKey: "udev-rules", collector: "udev-execution-profiler" }),
  feat({ id: 79, subsystem: "udev-rules", title: "Rule Provenance Viewer", complexity: "medium", interfaces: ["udevadm","/etc/udev/rules.d","systemd-udevd"], moduleKey: "udev-rules", collector: "rule-provenance-viewer" }),
  feat({ id: 80, subsystem: "udev-rules", title: "Safe Udev Reload Workflow", complexity: "high", interfaces: ["udevadm","/etc/udev/rules.d","systemd-udevd"], moduleKey: "udev-rules", collector: "safe-udev-reload-workflow" }),
  feat({ id: 81, subsystem: "media-automount", title: "Removable Media Policy Manager", complexity: "high", interfaces: ["udisks2","findmnt","lsblk","journalctl"], moduleKey: "media-automount", collector: "removable-media-policy-manager" }),
  feat({ id: 82, subsystem: "media-automount", title: "Unsafe Removal Risk Indicator", complexity: "medium", interfaces: ["udisks2","findmnt","lsblk","journalctl"], moduleKey: "media-automount", collector: "unsafe-removal-risk-indicator" }),
  feat({ id: 83, subsystem: "media-automount", title: "Automount Failure Explainer", complexity: "medium", interfaces: ["udisks2","findmnt","lsblk","journalctl"], moduleKey: "media-automount", collector: "automount-failure-explainer" }),
  feat({ id: 84, subsystem: "media-automount", title: "Stable Mount-Point Manager", complexity: "medium", interfaces: ["udisks2","findmnt","lsblk","journalctl"], moduleKey: "media-automount", collector: "stable-mount-point-manager" }),
  feat({ id: 85, subsystem: "media-automount", title: "Read-Only Mount Shortcut", complexity: "medium", interfaces: ["udisks2","findmnt","lsblk","journalctl"], moduleKey: "media-automount", collector: "read-only-mount-shortcut" }),
  feat({ id: 86, subsystem: "media-automount", title: "Foreign Filesystem Compatibility Check", complexity: "medium", interfaces: ["udisks2","findmnt","lsblk","journalctl"], moduleKey: "media-automount", collector: "foreign-filesystem-compatibility-check" }),
  feat({ id: 87, subsystem: "media-automount", title: "Removable Media Performance Test", complexity: "medium", interfaces: ["udisks2","findmnt","lsblk","journalctl"], moduleKey: "media-automount", collector: "removable-media-performance-test" }),
  feat({ id: 88, subsystem: "media-automount", title: "Duplicate Volume Label Detector", complexity: "medium", interfaces: ["udisks2","findmnt","lsblk","journalctl"], moduleKey: "media-automount", collector: "duplicate-volume-label-detector" }),
  feat({ id: 89, subsystem: "media-automount", title: "Media Usage History", complexity: "medium", interfaces: ["udisks2","findmnt","lsblk","journalctl"], moduleKey: "media-automount", collector: "media-usage-history" }),
  feat({ id: 90, subsystem: "media-automount", title: "Device Ejection Orchestrator", complexity: "high", interfaces: ["udisks2","findmnt","lsblk","journalctl"], moduleKey: "media-automount", collector: "device-ejection-orchestrator" }),
  feat({ id: 91, subsystem: "logind-seats", title: "Session Topology Viewer", complexity: "medium", interfaces: ["loginctl","systemd-logind","D-Bus"], moduleKey: "logind-seats", collector: "session-topology-viewer" }),
  feat({ id: 92, subsystem: "logind-seats", title: "Seat Assignment Manager", complexity: "high", interfaces: ["loginctl","systemd-logind","D-Bus"], moduleKey: "logind-seats", collector: "seat-assignment-manager" }),
  feat({ id: 93, subsystem: "logind-seats", title: "Session Inhibitor Inspector", complexity: "medium", interfaces: ["loginctl","systemd-logind","D-Bus"], moduleKey: "logind-seats", collector: "session-inhibitor-inspector" }),
  feat({ id: 94, subsystem: "logind-seats", title: "Orphaned Session Detector", complexity: "medium", interfaces: ["loginctl","systemd-logind","D-Bus"], moduleKey: "logind-seats", collector: "orphaned-session-detector" }),
  feat({ id: 95, subsystem: "logind-seats", title: "User Lingering Manager", complexity: "high", interfaces: ["loginctl","systemd-logind","D-Bus"], moduleKey: "logind-seats", collector: "user-lingering-manager" }),
  feat({ id: 96, subsystem: "logind-seats", title: "Fast User-Switch Health Check", complexity: "medium", interfaces: ["loginctl","systemd-logind","D-Bus"], moduleKey: "logind-seats", collector: "fast-user-switch-health-check" }),
  feat({ id: 97, subsystem: "logind-seats", title: "Session Environment Diff", complexity: "medium", interfaces: ["loginctl","systemd-logind","D-Bus"], moduleKey: "logind-seats", collector: "session-environment-diff" }),
  feat({ id: 98, subsystem: "logind-seats", title: "Login Session Timeline", complexity: "medium", interfaces: ["loginctl","systemd-logind","D-Bus"], moduleKey: "logind-seats", collector: "login-session-timeline" }),
  feat({ id: 99, subsystem: "logind-seats", title: "Multi-Seat Setup Wizard", complexity: "high", interfaces: ["loginctl","systemd-logind","D-Bus"], moduleKey: "logind-seats", collector: "multi-seat-setup-wizard" }),
  feat({ id: 100, subsystem: "logind-seats", title: "Session Cleanup Assistant", complexity: "high", interfaces: ["loginctl","systemd-logind","D-Bus"], moduleKey: "logind-seats", collector: "session-cleanup-assistant" }),
  feat({ id: 101, subsystem: "xdg-portals", title: "Portal Backend Inspector", complexity: "medium", interfaces: ["xdg-desktop-portal","D-Bus","flatpak"], moduleKey: "xdg-portals", collector: "portal-backend-inspector" }),
  feat({ id: 102, subsystem: "xdg-portals", title: "Portal Request Timeline", complexity: "medium", interfaces: ["xdg-desktop-portal","D-Bus","flatpak"], moduleKey: "xdg-portals", collector: "portal-request-timeline" }),
  feat({ id: 103, subsystem: "xdg-portals", title: "Portal Permission Reset Tool", complexity: "high", interfaces: ["xdg-desktop-portal","D-Bus","flatpak"], moduleKey: "xdg-portals", collector: "portal-permission-reset-tool" }),
  feat({ id: 104, subsystem: "xdg-portals", title: "Screen-Capture Portal Tester", complexity: "medium", interfaces: ["xdg-desktop-portal","D-Bus","flatpak"], moduleKey: "xdg-portals", collector: "screen-capture-portal-tester" }),
  feat({ id: 105, subsystem: "xdg-portals", title: "File-Chooser Portal Debugger", complexity: "medium", interfaces: ["xdg-desktop-portal","D-Bus","flatpak"], moduleKey: "xdg-portals", collector: "file-chooser-portal-debugger" }),
  feat({ id: 106, subsystem: "xdg-portals", title: "Portal Backend Conflict Detector", complexity: "medium", interfaces: ["xdg-desktop-portal","D-Bus","flatpak"], moduleKey: "xdg-portals", collector: "portal-backend-conflict-detector" }),
  feat({ id: 107, subsystem: "xdg-portals", title: "Application Portal Compatibility Score", complexity: "medium", interfaces: ["xdg-desktop-portal","D-Bus","flatpak"], moduleKey: "xdg-portals", collector: "application-portal-compatibility-score" }),
  feat({ id: 108, subsystem: "xdg-portals", title: "Background Portal Manager", complexity: "medium", interfaces: ["xdg-desktop-portal","D-Bus","flatpak"], moduleKey: "xdg-portals", collector: "background-portal-manager" }),
  feat({ id: 109, subsystem: "xdg-portals", title: "OpenURI Portal Tester", complexity: "medium", interfaces: ["xdg-desktop-portal","D-Bus","flatpak"], moduleKey: "xdg-portals", collector: "openuri-portal-tester" }),
  feat({ id: 110, subsystem: "xdg-portals", title: "Portal Diagnostic Export", complexity: "medium", interfaces: ["xdg-desktop-portal","D-Bus","flatpak"], moduleKey: "xdg-portals", collector: "portal-diagnostic-export" }),
  feat({ id: 111, subsystem: "clipboard", title: "Clipboard History with Secret Filtering", complexity: "medium", interfaces: ["wl-clipboard","xclip","Wayland","X11"], moduleKey: "clipboard", collector: "clipboard-history-with-secret-filtering" }),
  feat({ id: 112, subsystem: "clipboard", title: "Clipboard Format Inspector", complexity: "medium", interfaces: ["wl-clipboard","xclip","Wayland","X11"], moduleKey: "clipboard", collector: "clipboard-format-inspector" }),
  feat({ id: 113, subsystem: "clipboard", title: "Clipboard Ownership Monitor", complexity: "medium", interfaces: ["wl-clipboard","xclip","Wayland","X11"], moduleKey: "clipboard", collector: "clipboard-ownership-monitor" }),
  feat({ id: 114, subsystem: "clipboard", title: "Large Clipboard Warning", complexity: "medium", interfaces: ["wl-clipboard","xclip","Wayland","X11"], moduleKey: "clipboard", collector: "large-clipboard-warning" }),
  feat({ id: 115, subsystem: "clipboard", title: "Clipboard Loop Detector", complexity: "medium", interfaces: ["wl-clipboard","xclip","Wayland","X11"], moduleKey: "clipboard", collector: "clipboard-loop-detector" }),
  feat({ id: 116, subsystem: "clipboard", title: "Per-Application Clipboard Rules", complexity: "high", interfaces: ["wl-clipboard","xclip","Wayland","X11"], moduleKey: "clipboard", collector: "per-application-clipboard-rules" }),
  feat({ id: 117, subsystem: "clipboard", title: "Clipboard Sanitizer", complexity: "medium", interfaces: ["wl-clipboard","xclip","Wayland","X11"], moduleKey: "clipboard", collector: "clipboard-sanitizer" }),
  feat({ id: 118, subsystem: "clipboard", title: "Clipboard Expiration Policies", complexity: "medium", interfaces: ["wl-clipboard","xclip","Wayland","X11"], moduleKey: "clipboard", collector: "clipboard-expiration-policies" }),
  feat({ id: 119, subsystem: "clipboard", title: "Primary Selection Controller", complexity: "medium", interfaces: ["wl-clipboard","xclip","Wayland","X11"], moduleKey: "clipboard", collector: "primary-selection-controller" }),
  feat({ id: 120, subsystem: "clipboard", title: "Clipboard Diagnostic Recorder", complexity: "medium", interfaces: ["wl-clipboard","xclip","Wayland","X11"], moduleKey: "clipboard", collector: "clipboard-diagnostic-recorder" }),
  feat({ id: 121, subsystem: "mime-defaults", title: "Default Application Resolver", complexity: "medium", interfaces: ["xdg-mime","update-desktop-database","desktop-file"], moduleKey: "mime-defaults", collector: "default-application-resolver" }),
  feat({ id: 122, subsystem: "mime-defaults", title: "MIME Association Conflict Detector", complexity: "medium", interfaces: ["xdg-mime","update-desktop-database","desktop-file"], moduleKey: "mime-defaults", collector: "mime-association-conflict-detector" }),
  feat({ id: 123, subsystem: "mime-defaults", title: "MIME Database Refresh Assistant", complexity: "medium", interfaces: ["xdg-mime","update-desktop-database","desktop-file"], moduleKey: "mime-defaults", collector: "mime-database-refresh-assistant" }),
  feat({ id: 124, subsystem: "mime-defaults", title: "Unknown File-Type Analyzer", complexity: "medium", interfaces: ["xdg-mime","update-desktop-database","desktop-file"], moduleKey: "mime-defaults", collector: "unknown-file-type-analyzer" }),
  feat({ id: 125, subsystem: "mime-defaults", title: "Per-Desktop Default Comparator", complexity: "medium", interfaces: ["xdg-mime","update-desktop-database","desktop-file"], moduleKey: "mime-defaults", collector: "per-desktop-default-comparator" }),
  feat({ id: 126, subsystem: "mime-defaults", title: "Protocol Handler Manager", complexity: "high", interfaces: ["xdg-mime","update-desktop-database","desktop-file"], moduleKey: "mime-defaults", collector: "protocol-handler-manager" }),
  feat({ id: 127, subsystem: "mime-defaults", title: "Broken Desktop Entry Scanner", complexity: "medium", interfaces: ["xdg-mime","update-desktop-database","desktop-file"], moduleKey: "mime-defaults", collector: "broken-desktop-entry-scanner" }),
  feat({ id: 128, subsystem: "mime-defaults", title: "Duplicate Application Entry Cleaner", complexity: "high", interfaces: ["xdg-mime","update-desktop-database","desktop-file"], moduleKey: "mime-defaults", collector: "duplicate-application-entry-cleaner" }),
  feat({ id: 129, subsystem: "mime-defaults", title: "Default Application Backup", complexity: "medium", interfaces: ["xdg-mime","update-desktop-database","desktop-file"], moduleKey: "mime-defaults", collector: "default-application-backup" }),
  feat({ id: 130, subsystem: "mime-defaults", title: "File-Opening Trace", complexity: "medium", interfaces: ["xdg-mime","update-desktop-database","desktop-file"], moduleKey: "mime-defaults", collector: "file-opening-trace" }),
  feat({ id: 131, subsystem: "notifications", title: "Notification History Center", complexity: "medium", interfaces: ["org.freedesktop.Notifications","D-Bus"], moduleKey: "notifications", collector: "notification-history-center" }),
  feat({ id: 132, subsystem: "notifications", title: "Notification Flood Detector", complexity: "medium", interfaces: ["org.freedesktop.Notifications","D-Bus"], moduleKey: "notifications", collector: "notification-flood-detector" }),
  feat({ id: 133, subsystem: "notifications", title: "Per-Application Quiet Hours", complexity: "high", interfaces: ["org.freedesktop.Notifications","D-Bus"], moduleKey: "notifications", collector: "per-application-quiet-hours" }),
  feat({ id: 134, subsystem: "notifications", title: "Notification Action Tester", complexity: "medium", interfaces: ["org.freedesktop.Notifications","D-Bus"], moduleKey: "notifications", collector: "notification-action-tester" }),
  feat({ id: 135, subsystem: "notifications", title: "Notification Server Inspector", complexity: "medium", interfaces: ["org.freedesktop.Notifications","D-Bus"], moduleKey: "notifications", collector: "notification-server-inspector" }),
  feat({ id: 136, subsystem: "notifications", title: "Critical Notification Auditor", complexity: "medium", interfaces: ["org.freedesktop.Notifications","D-Bus"], moduleKey: "notifications", collector: "critical-notification-auditor" }),
  feat({ id: 137, subsystem: "notifications", title: "Notification Routing Rules", complexity: "high", interfaces: ["org.freedesktop.Notifications","D-Bus"], moduleKey: "notifications", collector: "notification-routing-rules" }),
  feat({ id: 138, subsystem: "notifications", title: "Notification Latency Monitor", complexity: "medium", interfaces: ["org.freedesktop.Notifications","D-Bus"], moduleKey: "notifications", collector: "notification-latency-monitor" }),
  feat({ id: 139, subsystem: "notifications", title: "Stale Notification Cleaner", complexity: "medium", interfaces: ["org.freedesktop.Notifications","D-Bus"], moduleKey: "notifications", collector: "stale-notification-cleaner" }),
  feat({ id: 140, subsystem: "notifications", title: "Notification Diagnostic Timeline", complexity: "medium", interfaces: ["org.freedesktop.Notifications","D-Bus"], moduleKey: "notifications", collector: "notification-diagnostic-timeline" }),
  feat({ id: 141, subsystem: "a11y-desktop", title: "Accessibility Readiness Dashboard", complexity: "medium", interfaces: ["AT-SPI","orca","settings"], moduleKey: "a11y-desktop", collector: "accessibility-readiness-dashboard" }),
  feat({ id: 142, subsystem: "a11y-desktop", title: "Screen-Reader Event Tester", complexity: "medium", interfaces: ["AT-SPI","orca","settings"], moduleKey: "a11y-desktop", collector: "screen-reader-event-tester" }),
  feat({ id: 143, subsystem: "a11y-desktop", title: "Keyboard-Only Navigation Auditor", complexity: "medium", interfaces: ["AT-SPI","orca","settings"], moduleKey: "a11y-desktop", collector: "keyboard-only-navigation-auditor" }),
  feat({ id: 144, subsystem: "a11y-desktop", title: "High-Contrast Compatibility Checker", complexity: "medium", interfaces: ["AT-SPI","orca","settings"], moduleKey: "a11y-desktop", collector: "high-contrast-compatibility-checker" }),
  feat({ id: 145, subsystem: "a11y-desktop", title: "Text Scaling Consistency Scanner", complexity: "medium", interfaces: ["AT-SPI","orca","settings"], moduleKey: "a11y-desktop", collector: "text-scaling-consistency-scanner" }),
  feat({ id: 146, subsystem: "a11y-desktop", title: "Focus Visibility Tester", complexity: "medium", interfaces: ["AT-SPI","orca","settings"], moduleKey: "a11y-desktop", collector: "focus-visibility-tester" }),
  feat({ id: 147, subsystem: "a11y-desktop", title: "Sticky and Slow Keys Profile Manager", complexity: "high", interfaces: ["AT-SPI","orca","settings"], moduleKey: "a11y-desktop", collector: "sticky-and-slow-keys-profile-manager" }),
  feat({ id: 148, subsystem: "a11y-desktop", title: "Reduced-Motion Policy Controller", complexity: "medium", interfaces: ["AT-SPI","orca","settings"], moduleKey: "a11y-desktop", collector: "reduced-motion-policy-controller" }),
  feat({ id: 149, subsystem: "a11y-desktop", title: "Accessibility Bus Health Check", complexity: "medium", interfaces: ["AT-SPI","orca","settings"], moduleKey: "a11y-desktop", collector: "accessibility-bus-health-check" }),
  feat({ id: 150, subsystem: "a11y-desktop", title: "Accessible Login Verification", complexity: "medium", interfaces: ["AT-SPI","orca","settings"], moduleKey: "a11y-desktop", collector: "accessible-login-verification" }),
  feat({ id: 151, subsystem: "tokens-fido", title: "Security Token Inventory", complexity: "medium", interfaces: ["fido2-token","pcscd","p11-kit"], moduleKey: "tokens-fido", collector: "security-token-inventory" }),
  feat({ id: 152, subsystem: "tokens-fido", title: "FIDO2 Credential Explorer", complexity: "medium", interfaces: ["fido2-token","pcscd","p11-kit"], moduleKey: "tokens-fido", collector: "fido2-credential-explorer" }),
  feat({ id: 153, subsystem: "tokens-fido", title: "Token Touch Tester", complexity: "medium", interfaces: ["fido2-token","pcscd","p11-kit"], moduleKey: "tokens-fido", collector: "token-touch-tester" }),
  feat({ id: 154, subsystem: "tokens-fido", title: "PIN Retry Warning", complexity: "medium", interfaces: ["fido2-token","pcscd","p11-kit"], moduleKey: "tokens-fido", collector: "pin-retry-warning" }),
  feat({ id: 155, subsystem: "tokens-fido", title: "Smart-Card Reader Diagnostic", complexity: "medium", interfaces: ["fido2-token","pcscd","p11-kit"], moduleKey: "tokens-fido", collector: "smart-card-reader-diagnostic" }),
  feat({ id: 156, subsystem: "tokens-fido", title: "Hardware Token Application Map", complexity: "medium", interfaces: ["fido2-token","pcscd","p11-kit"], moduleKey: "tokens-fido", collector: "hardware-token-application-map" }),
  feat({ id: 157, subsystem: "tokens-fido", title: "Token Removal Lock Action", complexity: "high", interfaces: ["fido2-token","pcscd","p11-kit"], moduleKey: "tokens-fido", collector: "token-removal-lock-action" }),
  feat({ id: 158, subsystem: "tokens-fido", title: "FIDO Transport Inspector", complexity: "medium", interfaces: ["fido2-token","pcscd","p11-kit"], moduleKey: "tokens-fido", collector: "fido-transport-inspector" }),
  feat({ id: 159, subsystem: "tokens-fido", title: "Token Enrollment Checklist", complexity: "medium", interfaces: ["fido2-token","pcscd","p11-kit"], moduleKey: "tokens-fido", collector: "token-enrollment-checklist" }),
  feat({ id: 160, subsystem: "tokens-fido", title: "Hardware Credential Recovery Planner", complexity: "medium", interfaces: ["fido2-token","pcscd","p11-kit"], moduleKey: "tokens-fido", collector: "hardware-credential-recovery-planner" }),
  feat({ id: 161, subsystem: "secret-services", title: "Secret-Service Backend Inspector", complexity: "medium", interfaces: ["Secret Service","gnome-keyring","kwallet","keyctl"], moduleKey: "secret-services", collector: "secret-service-backend-inspector" }),
  feat({ id: 162, subsystem: "secret-services", title: "Locked Keyring Detector", complexity: "medium", interfaces: ["Secret Service","gnome-keyring","kwallet","keyctl"], moduleKey: "secret-services", collector: "locked-keyring-detector" }),
  feat({ id: 163, subsystem: "secret-services", title: "Orphaned Secret Finder", complexity: "medium", interfaces: ["Secret Service","gnome-keyring","kwallet","keyctl"], moduleKey: "secret-services", collector: "orphaned-secret-finder" }),
  feat({ id: 164, subsystem: "secret-services", title: "Keyring Unlock Path Tester", complexity: "medium", interfaces: ["Secret Service","gnome-keyring","kwallet","keyctl"], moduleKey: "secret-services", collector: "keyring-unlock-path-tester" }),
  feat({ id: 165, subsystem: "secret-services", title: "Secret Access Timeline", complexity: "medium", interfaces: ["Secret Service","gnome-keyring","kwallet","keyctl"], moduleKey: "secret-services", collector: "secret-access-timeline" }),
  feat({ id: 166, subsystem: "secret-services", title: "Duplicate Credential Cleaner", complexity: "high", interfaces: ["Secret Service","gnome-keyring","kwallet","keyctl"], moduleKey: "secret-services", collector: "duplicate-credential-cleaner" }),
  feat({ id: 167, subsystem: "secret-services", title: "Keyring Migration Assistant", complexity: "high", interfaces: ["Secret Service","gnome-keyring","kwallet","keyctl"], moduleKey: "secret-services", collector: "keyring-migration-assistant" }),
  feat({ id: 168, subsystem: "secret-services", title: "Session Keyring Explorer", complexity: "medium", interfaces: ["Secret Service","gnome-keyring","kwallet","keyctl"], moduleKey: "secret-services", collector: "session-keyring-explorer" }),
  feat({ id: 169, subsystem: "secret-services", title: "Credential Storage Policy Auditor", complexity: "medium", interfaces: ["Secret Service","gnome-keyring","kwallet","keyctl"], moduleKey: "secret-services", collector: "credential-storage-policy-auditor" }),
  feat({ id: 170, subsystem: "secret-services", title: "Keyring Backup Readiness Check", complexity: "medium", interfaces: ["Secret Service","gnome-keyring","kwallet","keyctl"], moduleKey: "secret-services", collector: "keyring-backup-readiness-check" }),
  feat({ id: 171, subsystem: "game-controllers", title: "Game Controller Input Tester", complexity: "medium", interfaces: ["evdev","Steam","Proton","SDL"], moduleKey: "game-controllers", collector: "game-controller-input-tester" }),
  feat({ id: 172, subsystem: "game-controllers", title: "Controller Calibration Profiles", complexity: "medium", interfaces: ["evdev","Steam","Proton","SDL"], moduleKey: "game-controllers", collector: "controller-calibration-profiles" }),
  feat({ id: 173, subsystem: "game-controllers", title: "Controller Mapping Conflict Detector", complexity: "medium", interfaces: ["evdev","Steam","Proton","SDL"], moduleKey: "game-controllers", collector: "controller-mapping-conflict-detector" }),
  feat({ id: 174, subsystem: "game-controllers", title: "Game Compatibility Prefix Manager", complexity: "medium", interfaces: ["evdev","Steam","Proton","SDL"], moduleKey: "game-controllers", collector: "game-compatibility-prefix-manager" }),
  feat({ id: 175, subsystem: "game-controllers", title: "Runtime Library Override Viewer", complexity: "medium", interfaces: ["evdev","Steam","Proton","SDL"], moduleKey: "game-controllers", collector: "runtime-library-override-viewer" }),
  feat({ id: 176, subsystem: "game-controllers", title: "Shader Cache Inventory", complexity: "medium", interfaces: ["evdev","Steam","Proton","SDL"], moduleKey: "game-controllers", collector: "shader-cache-inventory" }),
  feat({ id: 177, subsystem: "game-controllers", title: "Game Launch Environment Diff", complexity: "medium", interfaces: ["evdev","Steam","Proton","SDL"], moduleKey: "game-controllers", collector: "game-launch-environment-diff" }),
  feat({ id: 178, subsystem: "game-controllers", title: "Frame-Pacing Diagnostic Capture", complexity: "medium", interfaces: ["evdev","Steam","Proton","SDL"], moduleKey: "game-controllers", collector: "frame-pacing-diagnostic-capture" }),
  feat({ id: 179, subsystem: "game-controllers", title: "Game Device Permission Checker", complexity: "medium", interfaces: ["evdev","Steam","Proton","SDL"], moduleKey: "game-controllers", collector: "game-device-permission-checker" }),
  feat({ id: 180, subsystem: "game-controllers", title: "Compatibility Regression Notebook", complexity: "medium", interfaces: ["evdev","Steam","Proton","SDL"], moduleKey: "game-controllers", collector: "compatibility-regression-notebook" }),
  feat({ id: 181, subsystem: "desktop-search", title: "Indexer Status Dashboard", complexity: "medium", interfaces: ["tracker3","baloo","recoll"], moduleKey: "desktop-search", collector: "indexer-status-dashboard" }),
  feat({ id: 182, subsystem: "desktop-search", title: "Indexing Exclusion Manager", complexity: "high", interfaces: ["tracker3","baloo","recoll"], moduleKey: "desktop-search", collector: "indexing-exclusion-manager" }),
  feat({ id: 183, subsystem: "desktop-search", title: "Indexer Resource Budget", complexity: "medium", interfaces: ["tracker3","baloo","recoll"], moduleKey: "desktop-search", collector: "indexer-resource-budget" }),
  feat({ id: 184, subsystem: "desktop-search", title: "Stale Search Result Detector", complexity: "medium", interfaces: ["tracker3","baloo","recoll"], moduleKey: "desktop-search", collector: "stale-search-result-detector" }),
  feat({ id: 185, subsystem: "desktop-search", title: "Content Index Privacy Auditor", complexity: "medium", interfaces: ["tracker3","baloo","recoll"], moduleKey: "desktop-search", collector: "content-index-privacy-auditor" }),
  feat({ id: 186, subsystem: "desktop-search", title: "Indexer Failure Timeline", complexity: "medium", interfaces: ["tracker3","baloo","recoll"], moduleKey: "desktop-search", collector: "indexer-failure-timeline" }),
  feat({ id: 187, subsystem: "desktop-search", title: "Search Backend Comparator", complexity: "medium", interfaces: ["tracker3","baloo","recoll"], moduleKey: "desktop-search", collector: "search-backend-comparator" }),
  feat({ id: 188, subsystem: "desktop-search", title: "Index Database Rebuild Assistant", complexity: "high", interfaces: ["tracker3","baloo","recoll"], moduleKey: "desktop-search", collector: "index-database-rebuild-assistant" }),
  feat({ id: 189, subsystem: "desktop-search", title: "File Extraction Plugin Inspector", complexity: "medium", interfaces: ["tracker3","baloo","recoll"], moduleKey: "desktop-search", collector: "file-extraction-plugin-inspector" }),
  feat({ id: 190, subsystem: "desktop-search", title: "Index Coverage Report", complexity: "medium", interfaces: ["tracker3","baloo","recoll"], moduleKey: "desktop-search", collector: "index-coverage-report" }),
  feat({ id: 191, subsystem: "kiosk-classroom", title: "Temporary Student Session Manager", complexity: "high", interfaces: ["logind","polkit","usbguard","systemd"], moduleKey: "kiosk-classroom", collector: "temporary-student-session-manager" }),
  feat({ id: 192, subsystem: "kiosk-classroom", title: "Kiosk Application Watchdog", complexity: "high", interfaces: ["logind","polkit","usbguard","systemd"], moduleKey: "kiosk-classroom", collector: "kiosk-application-watchdog" }),
  feat({ id: 193, subsystem: "kiosk-classroom", title: "Shared-Device Cleanup Policy", complexity: "high", interfaces: ["logind","polkit","usbguard","systemd"], moduleKey: "kiosk-classroom", collector: "shared-device-cleanup-policy" }),
  feat({ id: 194, subsystem: "kiosk-classroom", title: "Classroom Device Lock Profile", complexity: "high", interfaces: ["logind","polkit","usbguard","systemd"], moduleKey: "kiosk-classroom", collector: "classroom-device-lock-profile" }),
  feat({ id: 195, subsystem: "kiosk-classroom", title: "Exam Session Network Profile", complexity: "high", interfaces: ["logind","polkit","usbguard","systemd"], moduleKey: "kiosk-classroom", collector: "exam-session-network-profile" }),
  feat({ id: 196, subsystem: "kiosk-classroom", title: "Per-Session Storage Quota", complexity: "high", interfaces: ["logind","polkit","usbguard","systemd"], moduleKey: "kiosk-classroom", collector: "per-session-storage-quota" }),
  feat({ id: 197, subsystem: "kiosk-classroom", title: "Guest Session Privacy Audit", complexity: "medium", interfaces: ["logind","polkit","usbguard","systemd"], moduleKey: "kiosk-classroom", collector: "guest-session-privacy-audit" }),
  feat({ id: 198, subsystem: "kiosk-classroom", title: "Classroom Peripheral Allowlist", complexity: "high", interfaces: ["logind","polkit","usbguard","systemd"], moduleKey: "kiosk-classroom", collector: "classroom-peripheral-allowlist" }),
  feat({ id: 199, subsystem: "kiosk-classroom", title: "Kiosk Escape-Path Tester", complexity: "medium", interfaces: ["logind","polkit","usbguard","systemd"], moduleKey: "kiosk-classroom", collector: "kiosk-escape-path-tester" }),
  feat({ id: 200, subsystem: "kiosk-classroom", title: "Shared Workstation Reset Verification", complexity: "medium", interfaces: ["logind","polkit","usbguard","systemd"], moduleKey: "kiosk-classroom", collector: "shared-workstation-reset-verification" }),
]);

export function getFeatureById(id: unknown): LinuxV6FeatureMeta | null {
  return LINUX_V6_FEATURES.find(f => f.id === Number(id)) ?? null;
}

export function listBySubsystem(subsystem: unknown): LinuxV6FeatureMeta[] {
  return LINUX_V6_FEATURES.filter(f => f.subsystem === subsystem);
}

export function countImplemented() {
  const total = LINUX_V6_FEATURES.length;
  const implemented = LINUX_V6_FEATURES.filter(f => IMPLEMENTED_COLLECTORS.has(f.id)).length;
  return { total, implemented, pending: total - implemented, subsystems: SUBSYSTEMS.length };
}

export { SUBSYSTEMS };
export default LINUX_V6_FEATURES;
