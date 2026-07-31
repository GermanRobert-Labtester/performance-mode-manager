package services

import (
	"fmt"
	"regexp"
	"strings"
)

// Hoisted so ValidateServiceName does not recompile per call (L-05 / perf).
var serviceNameRe = regexp.MustCompile(`^[a-zA-Z0-9_.\-]+$`)

// Units that must never be stopped/masked via the Go backend (parity with TS policy).
var protectedSystemdUnits = map[string]bool{
	"sshd":                     true,
	"sshd.service":             true,
	"gdm":                      true,
	"gdm.service":              true,
	"sddm":                     true,
	"sddm.service":             true,
	"lightdm":                  true,
	"lightdm.service":          true,
	"dbus":                     true,
	"dbus.service":             true,
	"dbus.socket":              true,
	"systemd-logind":           true,
	"systemd-logind.service":   true,
	"systemd-networkd":         true,
	"systemd-networkd.service": true,
	"NetworkManager":           true,
	"NetworkManager.service":   true,
}

// destructiveSystemdActions are gated by the protected-unit denylist.
var destructiveSystemdActions = map[string]bool{
	"stop":    true,
	"disable": true,
	"mask":    true,
}

// ValidateServiceName ensures the service name only contains safe characters to prevent injection
func ValidateServiceName(service string) error {
	if !serviceNameRe.MatchString(service) {
		return fmt.Errorf("invalid service name: %s", service)
	}
	return nil
}

func isProtectedSystemdUnit(service string) bool {
	if protectedSystemdUnits[service] {
		return true
	}
	// Block any systemd-* unit from destructive ops (TS parity).
	base := strings.TrimSuffix(service, ".service")
	base = strings.TrimSuffix(base, ".socket")
	base = strings.TrimSuffix(base, ".target")
	if strings.HasPrefix(base, "systemd-") {
		return true
	}
	return protectedSystemdUnits[base]
}

// ManageSystemdService performs an action (start, stop, enable, disable, mask, unmask, restart) on a systemd service
func ManageSystemdService(action, service string) (string, error) {
	validActions := map[string]bool{
		"start":   true,
		"stop":    true,
		"enable":  true,
		"disable": true,
		"mask":    true,
		"unmask":  true,
		"restart": true,
	}

	if !validActions[action] {
		return "", fmt.Errorf("invalid systemd action: %s", action)
	}

	if err := ValidateServiceName(service); err != nil {
		return "", err
	}

	// L-05: refuse destructive ops on protected units.
	if destructiveSystemdActions[action] && isProtectedSystemdUnit(service) {
		return "", fmt.Errorf("refusing %s on protected unit: %s", action, service)
	}

	return RunPrivileged("systemctl", action, service)
}
