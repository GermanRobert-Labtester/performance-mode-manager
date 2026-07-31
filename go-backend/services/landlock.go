package services

import (
	"strings"
)

var landlockABILayers = map[int][]string{
	1: {"FS"},
	2: {"FS", "NET_BIND_TCP", "NET_CONNECT_TCP"},
	3: {"FS", "NET_BIND_TCP", "NET_CONNECT_TCP", "IOCTL"},
	4: {"FS", "NET_BIND_TCP", "NET_CONNECT_TCP", "IOCTL", "SIGNAL"},
	5: {"FS", "NET_BIND_TCP", "NET_CONNECT_TCP", "IOCTL", "SIGNAL", "ABSTRACT_UNIX"},
	6: {"FS", "NET_BIND_TCP", "NET_CONNECT_TCP", "IOCTL", "SIGNAL", "ABSTRACT_UNIX", "SCOPED"},
	7: {"FS", "NET_BIND_TCP", "NET_CONNECT_TCP", "IOCTL", "SIGNAL", "ABSTRACT_UNIX", "SCOPED", "EXTRA"},
}

// ParseLandlockABIFromLSM parses the security/lsm kernel parameter to check if landlock is enabled
func ParseLandlockABIFromLSM(lsmText string) (bool, []string) {
	parts := strings.Split(lsmText, ",")
	var lsms []string
	hasLandlock := false
	for _, p := range parts {
		trimmed := strings.TrimSpace(p)
		if trimmed != "" {
			lsms = append(lsms, trimmed)
			if trimmed == "landlock" {
				hasLandlock = true
			}
		}
	}
	return hasLandlock, lsms
}

// LayersForABI returns the capabilities provided by a specific Landlock ABI version
func LayersForABI(abi int) []string {
	if abi < 1 {
		return []string{}
	}
	key := abi
	if key > 7 {
		key = 7
	}
	if layers, ok := landlockABILayers[key]; ok {
		return layers
	}
	return landlockABILayers[1]
}

// SandboxDepth represents the layers of sandboxing applied to a process
type SandboxDepth struct {
	Landlock   bool
	Seccomp    bool
	MAC        bool
	Namespaces bool
	NoNewPrivs bool
}

// ScoreSandboxDepth calculates a score (out of 5) for how deeply a process is sandboxed
func ScoreSandboxDepth(depth SandboxDepth) map[string]interface{} {
	score := 0
	var missing []string
	var active []string

	check := func(name string, isActive bool) {
		if isActive {
			score++
			active = append(active, name)
		} else {
			missing = append(missing, name)
		}
	}

	check("landlock", depth.Landlock)
	check("seccomp", depth.Seccomp)
	check("mac", depth.MAC)
	check("namespaces", depth.Namespaces)
	check("no_new_privs", depth.NoNewPrivs)

	return map[string]interface{}{
		"score":   score,
		"max":     5,
		"active":  active,
		"missing": missing,
	}
}
