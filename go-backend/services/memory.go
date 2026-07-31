package services

import (
	"fmt"
	"os"
	"strings"
)

type MemInfo struct {
	MemTotal     uint64 `json:"memTotal"`
	MemFree      uint64 `json:"memFree"`
	MemAvailable uint64 `json:"memAvailable"`
	Buffers      uint64 `json:"buffers"`
	Cached       uint64 `json:"cached"`
	SwapTotal    uint64 `json:"swapTotal"`
	SwapFree     uint64 `json:"swapFree"`
	AnonPages    uint64 `json:"anonPages"`
	Mapped       uint64 `json:"mapped"`
	Shmem        uint64 `json:"shmem"`
	Slab         uint64 `json:"slab"`
}

// GetMemInfo reads and parses /proc/meminfo natively
func GetMemInfo() (*MemInfo, error) {
	bytes, err := os.ReadFile("/proc/meminfo")
	if err != nil {
		return nil, fmt.Errorf("failed to read meminfo: %v", err)
	}

	content := string(bytes)
	lines := strings.Split(content, "\n")
	info := &MemInfo{}

	for _, line := range lines {
		parts := strings.Split(line, ":")
		if len(parts) != 2 {
			continue
		}
		key := strings.TrimSpace(parts[0])
		valStr := strings.TrimSpace(strings.Replace(parts[1], "kB", "", 1))

		var val uint64
		fmt.Sscanf(valStr, "%d", &val)
		// Convert kB to Bytes for consistency
		val *= 1024

		switch key {
		case "MemTotal":
			info.MemTotal = val
		case "MemFree":
			info.MemFree = val
		case "MemAvailable":
			info.MemAvailable = val
		case "Buffers":
			info.Buffers = val
		case "Cached":
			info.Cached = val
		case "SwapTotal":
			info.SwapTotal = val
		case "SwapFree":
			info.SwapFree = val
		case "AnonPages":
			info.AnonPages = val
		case "Mapped":
			info.Mapped = val
		case "Shmem":
			info.Shmem = val
		case "Slab":
			info.Slab = val
		}
	}

	return info, nil
}
