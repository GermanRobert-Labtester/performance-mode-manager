package services

import (
	"fmt"
	"os/exec"
	"strings"
	"sync"
)

// SchedulerPreset defines values for kernel CPU scheduler latency
type SchedulerPreset struct {
	Label                    string
	SchedLatencyNs           int
	SchedMinGranularityNs    int
	SchedWakeupGranularityNs int
	SchedMigrationCostNs     int
}

var SchedulerPresets = map[string]SchedulerPreset{
	"balanced": {
		Label:                    "Balanced",
		SchedLatencyNs:           24000000,
		SchedMinGranularityNs:    3000000,
		SchedWakeupGranularityNs: 4000000,
		SchedMigrationCostNs:     500000,
	},
	"zen-desktop": {
		Label:                    "Zen Desktop",
		SchedLatencyNs:           12000000,
		SchedMinGranularityNs:    1500000,
		SchedWakeupGranularityNs: 2000000,
		SchedMigrationCostNs:     200000,
	},
	"server-throughput": {
		Label:                    "Server Throughput",
		SchedLatencyNs:           36000000,
		SchedMinGranularityNs:    6000000,
		SchedWakeupGranularityNs: 8000000,
		SchedMigrationCostNs:     500000,
	},
}

// ApplySchedulerPreset applies the given preset by writing to /proc/sys/kernel/
func ApplySchedulerPreset(presetID string) error {
	preset, ok := SchedulerPresets[presetID]
	if !ok {
		return fmt.Errorf("unknown scheduler preset: %s", presetID)
	}

	params := map[string]int{
		"kernel.sched_latency_ns":            preset.SchedLatencyNs,
		"kernel.sched_min_granularity_ns":    preset.SchedMinGranularityNs,
		"kernel.sched_wakeup_granularity_ns": preset.SchedWakeupGranularityNs,
		"kernel.sched_migration_cost_ns":     preset.SchedMigrationCostNs,
	}

	var errs []error
	for key, val := range params {
		valStr := fmt.Sprintf("%d", val)
		_, err := RunPrivileged("sysctl", "-w", fmt.Sprintf("%s=%s", key, valStr))
		if err != nil {
			errs = append(errs, err)
		}
	}

	if len(errs) > 0 {
		return fmt.Errorf("failed to apply some scheduler params: %v", errs)
	}
	return nil
}

// PowerDaemon represents a power management daemon and its known conflicts
type PowerDaemon struct {
	Name      string   `json:"name"`
	Service   string   `json:"service"`
	Conflicts []string `json:"conflicts"`
}

var PowerDaemons = []PowerDaemon{
	{Name: "tlp", Service: "tlp.service", Conflicts: []string{"auto-cpufreq", "power-profiles-daemon"}},
	{Name: "auto-cpufreq", Service: "auto-cpufreq.service", Conflicts: []string{"tlp", "power-profiles-daemon"}},
	{Name: "power-profiles-daemon", Service: "power-profiles-daemon.service", Conflicts: []string{"tlp", "auto-cpufreq"}},
	{Name: "tuned", Service: "tuned.service", Conflicts: []string{"tlp"}},
}

type DaemonStatus struct {
	Name   string `json:"name"`
	Active bool   `json:"active"`
}

func probeDaemonActive(daemon PowerDaemon) DaemonStatus {
	cmd := exec.Command("systemctl", "is-active", daemon.Service)
	out, _ := cmd.CombinedOutput()
	return DaemonStatus{
		Name:   daemon.Name,
		Active: strings.TrimSpace(string(out)) == "active",
	}
}

func probeAllDaemons() ([]DaemonStatus, []string) {
	statuses := make([]DaemonStatus, 0, len(PowerDaemons))
	activeDaemons := make([]string, 0, len(PowerDaemons))

	var mu sync.Mutex
	var wg sync.WaitGroup

	for _, d := range PowerDaemons {
		wg.Add(1)
		go func(daemon PowerDaemon) {
			defer wg.Done()
			status := probeDaemonActive(daemon)
			mu.Lock()
			statuses = append(statuses, status)
			if status.Active {
				activeDaemons = append(activeDaemons, daemon.Name)
			}
			mu.Unlock()
		}(d)
	}
	wg.Wait()
	return statuses, activeDaemons
}

func conflictPairKey(a, b string) string {
	if a > b {
		a, b = b, a
	}
	return a + ":" + b
}

func daemonConflictsByName() map[string][]string {
	out := make(map[string][]string, len(PowerDaemons))
	for _, d := range PowerDaemons {
		out[d.Name] = d.Conflicts
	}
	return out
}

func findActiveConflicts(activeDaemons []string) []string {
	if len(activeDaemons) < 2 {
		return nil
	}
	activeSet := make(map[string]bool, len(activeDaemons))
	for _, name := range activeDaemons {
		activeSet[name] = true
	}
	conflictsByName := daemonConflictsByName()
	seen := make(map[string]bool)
	var conflictsFound []string

	for _, name := range activeDaemons {
		for _, other := range conflictsByName[name] {
			if !activeSet[other] {
				continue
			}
			key := conflictPairKey(name, other)
			if seen[key] {
				continue
			}
			seen[key] = true
			a, b := name, other
			if a > b {
				a, b = b, a
			}
			conflictsFound = append(conflictsFound,
				fmt.Sprintf("Conflict detected: %s and %s are both active", a, b))
		}
	}
	return conflictsFound
}

// CheckPowerConflicts scans systemd for conflicting power daemons
func CheckPowerConflicts() ([]DaemonStatus, []string) {
	statuses, activeDaemons := probeAllDaemons()
	return statuses, findActiveConflicts(activeDaemons)
}
