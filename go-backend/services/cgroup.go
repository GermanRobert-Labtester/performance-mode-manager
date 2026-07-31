package services

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// CgroupLimits defines CPU and memory limitations for a process
type CgroupLimits struct {
	PID      int      `json:"pid"`
	CPUCores *float64 `json:"cpuCores,omitempty"`
	MemoryMB *float64 `json:"memoryMb,omitempty"`
}

func currentUID() int {
	return os.Getuid()
}

func userCgroupBase(uid int) string {
	return fmt.Sprintf("/sys/fs/cgroup/user.slice/user-%d.slice/user@%d.service", uid, uid)
}

func limitCgroupPath(pid, uid int) string {
	return fmt.Sprintf("%s/pmm-limit-%d", userCgroupBase(uid), pid)
}

// assertUserCgroupPath mirrors TS assertUserCgroupPath: writes must stay under
// the current user's delegated slice and never escape via .. or alternate roots.
func assertUserCgroupPath(filePath string, uid int) (string, error) {
	if filePath == "" || !filepath.IsAbs(filePath) {
		return "", fmt.Errorf("cgroup path must be absolute")
	}
	if strings.Contains(filePath, "\x00") || strings.Contains(filePath, "..") {
		return "", fmt.Errorf("refusing unsafe cgroup path")
	}
	cleaned := filepath.Clean(filePath)
	if cleaned != filePath {
		return "", fmt.Errorf("cgroup path must be normalized")
	}
	base := userCgroupBase(uid) + "/"
	if !strings.HasPrefix(cleaned, base) && cleaned != strings.TrimSuffix(base, "/") {
		return "", fmt.Errorf("refusing cgroup path outside user delegation slice")
	}
	return cleaned, nil
}

func writeCgroupFile(cgroupPath, name, content string, uid int) error {
	path, err := assertUserCgroupPath(filepath.Join(cgroupPath, name), uid)
	if err != nil {
		return err
	}
	if err := os.WriteFile(path, []byte(content), 0644); err != nil {
		return fmt.Errorf("failed to write %s: %v", name, err)
	}
	return nil
}

func applyCPULimit(cgroupPath string, cores float64, uid int) error {
	if cores < 0.1 || cores > 64 {
		return fmt.Errorf("cpuCores must be between 0.1 and 64")
	}
	quota := int(cores * 100000)
	return writeCgroupFile(cgroupPath, "cpu.max", fmt.Sprintf("%d 100000", quota), uid)
}

func applyMemoryLimit(cgroupPath string, mem float64, uid int) error {
	if mem < 64 || mem > 1048576 {
		return fmt.Errorf("memoryMb must be between 64 and 1048576")
	}
	return writeCgroupFile(cgroupPath, "memory.max", fmt.Sprintf("%dM", int(mem)), uid)
}

func validateProcessLimits(limits CgroupLimits) error {
	if limits.PID <= 1 {
		return fmt.Errorf("invalid PID")
	}
	if limits.CPUCores == nil && limits.MemoryMB == nil {
		return fmt.Errorf("at least one limit (cpuCores or memoryMb) is required")
	}
	return nil
}

func ensureLimitCgroup(pid, uid int) (string, error) {
	cgroupPath, err := assertUserCgroupPath(limitCgroupPath(pid, uid), uid)
	if err != nil {
		return "", err
	}
	// In Go, since we are doing this for the current user, we can try to MkdirAll and write directly.
	// If permissions fail, we would use RunPrivileged (or just rely on systemd delegation).
	if err := os.MkdirAll(cgroupPath, 0755); err != nil {
		return "", fmt.Errorf("failed to create cgroup: %v", err)
	}
	return cgroupPath, nil
}

func applyOptionalLimits(cgroupPath string, limits CgroupLimits, uid int) error {
	if limits.CPUCores != nil {
		if err := applyCPULimit(cgroupPath, *limits.CPUCores, uid); err != nil {
			return err
		}
	}
	if limits.MemoryMB != nil {
		if err := applyMemoryLimit(cgroupPath, *limits.MemoryMB, uid); err != nil {
			return err
		}
	}
	return nil
}

func attachProcessToCgroup(cgroupPath string, pid, uid int) error {
	pidStr := strconv.Itoa(pid) + "\n"
	procsPath, err := assertUserCgroupPath(filepath.Join(cgroupPath, "cgroup.procs"), uid)
	if err != nil {
		return err
	}
	if err := os.WriteFile(procsPath, []byte(pidStr), 0644); err != nil {
		return fmt.Errorf("failed to attach process to cgroup: %v", err)
	}
	return nil
}

// ApplyProcessLimits creates a cgroup and assigns limits to a specific process
func ApplyProcessLimits(limits CgroupLimits) error {
	if err := validateProcessLimits(limits); err != nil {
		return err
	}

	uid := currentUID()
	cgroupPath, err := ensureLimitCgroup(limits.PID, uid)
	if err != nil {
		return err
	}
	if err := applyOptionalLimits(cgroupPath, limits, uid); err != nil {
		return err
	}
	return attachProcessToCgroup(cgroupPath, limits.PID, uid)
}
