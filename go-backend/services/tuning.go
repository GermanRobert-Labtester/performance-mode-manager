package services

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sync"
)

type ProfileApplyResult struct {
	Success  bool     `json:"success"`
	Error    string   `json:"error,omitempty"`
	Warnings []string `json:"warnings"`
}

type TuningService struct {
	persistState bool
	stateFile    string
	mu           sync.Mutex
}

// NewTuningService initializes a new tuning service layer
func NewTuningService() *TuningService {
	homeDir, err := os.UserHomeDir()
	if err != nil {
		homeDir = "/tmp"
	}

	stateDir := filepath.Join(homeDir, ".config", "performance-mode-manager")
	// Ensure config dir exists
	_ = os.MkdirAll(stateDir, 0755)

	return &TuningService{
		persistState: true,
		stateFile:    filepath.Join(stateDir, "active-profile.json"),
	}
}

// ApplyProfile validates and applies the requested performance profile securely
func (t *TuningService) ApplyProfile(profileKey string) ProfileApplyResult {
	t.mu.Lock()
	defer t.mu.Unlock()

	// 1. Validate profile exists
	profiles := GetCoreProfiles()
	var targetProfile *PerformanceProfile
	for _, p := range profiles {
		if p.ID == profileKey {
			targetProfile = &p
			break
		}
	}

	if targetProfile == nil {
		return ProfileApplyResult{
			Success: false,
			Error:   fmt.Sprintf("Invalid profile key: %s", profileKey),
		}
	}

	result := ProfileApplyResult{
		Success:  true,
		Warnings: []string{},
	}
	criticalFailed := false

	// 2. Apply CPU Governor
	if targetProfile.Settings.CPUGovernor != "" {
		if err := t.setCPUGovernor(targetProfile.Settings.CPUGovernor); err != nil {
			result.Warnings = append(result.Warnings, fmt.Sprintf("Failed to set CPU governor: %v", err))
			criticalFailed = true
		}
	}

	// 3. Apply Swappiness
	if targetProfile.Settings.Swappiness != nil {
		if err := t.setSysctl("vm.swappiness", fmt.Sprintf("%d", *targetProfile.Settings.Swappiness)); err != nil {
			result.Warnings = append(result.Warnings, fmt.Sprintf("Failed to set swappiness: %v", err))
			criticalFailed = true
		}
	}

	// 4. Save state (non-critical: applied knobs still took effect)
	if t.persistState {
		if err := t.saveState(profileKey); err != nil {
			result.Warnings = append(result.Warnings, fmt.Sprintf("Failed to save active profile state: %v", err))
		}
	}

	if criticalFailed {
		result.Success = false
		if result.Error == "" {
			result.Error = "One or more critical profile settings failed to apply"
		}
	}

	return result
}

// setCPUGovernor writes to the cpufreq scaling_governor files
func (t *TuningService) setCPUGovernor(governor string) error {
	paths, err := filepath.Glob("/sys/devices/system/cpu/cpu*/cpufreq/scaling_governor")
	if err != nil {
		return err
	}
	for _, path := range paths {
		if err := WritePrivilegedFile(path, governor); err != nil {
			return err
		}
	}
	return nil
}

// setSysctl uses sysctl to apply kernel parameters
func (t *TuningService) setSysctl(key, value string) error {
	_, err := RunPrivileged("sysctl", "-w", fmt.Sprintf("%s=%s", key, value))
	return err
}

// saveState persists the active profile choice to ~/.config/performance-mode-manager/active-profile.json
func (t *TuningService) saveState(profileKey string) error {
	state := map[string]interface{}{
		"profileKey": profileKey,
	}
	b, err := json.MarshalIndent(state, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(t.stateFile, b, 0644)
}
