package services

import (
	"fmt"
	"os"
	"strings"
	"sync"
	"time"
)

type CPUStats struct {
	Overall float64 `json:"overall"`
}

var cpuMu sync.Mutex
var lastIdle uint64
var lastTotal uint64

func readCPUTicks() (total, idle uint64, err error) {
	bytes, err := os.ReadFile("/proc/stat")
	if err != nil {
		return 0, 0, fmt.Errorf("failed to read /proc/stat: %v", err)
	}

	lines := strings.Split(string(bytes), "\n")
	if len(lines) == 0 {
		return 0, 0, fmt.Errorf("empty /proc/stat")
	}

	fields := strings.Fields(lines[0])
	if len(fields) < 5 {
		return 0, 0, fmt.Errorf("malformed /proc/stat")
	}

	var user, nice, system, idleRaw, iowait, irq, softirq, steal uint64
	fmt.Sscanf(fields[1], "%d", &user)
	fmt.Sscanf(fields[2], "%d", &nice)
	fmt.Sscanf(fields[3], "%d", &system)
	fmt.Sscanf(fields[4], "%d", &idleRaw)
	if len(fields) > 5 {
		fmt.Sscanf(fields[5], "%d", &iowait)
	}
	if len(fields) > 6 {
		fmt.Sscanf(fields[6], "%d", &irq)
	}
	if len(fields) > 7 {
		fmt.Sscanf(fields[7], "%d", &softirq)
	}
	if len(fields) > 8 {
		fmt.Sscanf(fields[8], "%d", &steal)
	}

	idle = idleRaw + iowait
	total = user + nice + system + idleRaw + iowait + irq + softirq + steal
	return total, idle, nil
}

func usageBetween(prevTotal, prevIdle, total, idle uint64) float64 {
	totalDiff := float64(total - prevTotal)
	idleDiff := float64(idle - prevIdle)
	if totalDiff <= 0 {
		return 0
	}
	return 100.0 * (totalDiff - idleDiff) / totalDiff
}

// GetCPUStats reads /proc/stat to calculate CPU usage without recursive locking.
func GetCPUStats() (*CPUStats, error) {
	total, idle, err := readCPUTicks()
	if err != nil {
		return nil, err
	}

	cpuMu.Lock()
	prevTotal, prevIdle := lastTotal, lastIdle
	havePrev := lastTotal > 0
	lastTotal, lastIdle = total, idle
	cpuMu.Unlock()

	if havePrev {
		return &CPUStats{Overall: usageBetween(prevTotal, prevIdle, total, idle)}, nil
	}

	// First call: take a second sample after a short window so callers get a real figure.
	time.Sleep(100 * time.Millisecond)
	total2, idle2, err := readCPUTicks()
	if err != nil {
		return nil, err
	}

	cpuMu.Lock()
	lastTotal, lastIdle = total2, idle2
	cpuMu.Unlock()

	return &CPUStats{Overall: usageBetween(total, idle, total2, idle2)}, nil
}
