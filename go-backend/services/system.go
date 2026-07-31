package services

import (
	"log"
	"time"

	"github.com/shirou/gopsutil/v3/cpu"
	"github.com/shirou/gopsutil/v3/mem"
)

// SystemStats represents the structure of the system metrics
type SystemStats struct {
	CPU struct {
		Overall float64 `json:"overall"`
	} `json:"cpu"`
	Memory struct {
		UsedPercent float64 `json:"usedPercent"`
	} `json:"memory"`
}

// FetchSystemStats fetches the current system metrics
func FetchSystemStats() SystemStats {
	stats := SystemStats{}

	// Fetch CPU stats (0 time gets average since boot, or provide short interval)
	cpuPercents, err := cpu.Percent(time.Millisecond*100, false)
	if err == nil && len(cpuPercents) > 0 {
		stats.CPU.Overall = cpuPercents[0]
	} else {
		log.Printf("Error fetching CPU stats: %v", err)
	}

	// Fetch Memory stats
	v, err := mem.VirtualMemory()
	if err == nil {
		stats.Memory.UsedPercent = v.UsedPercent
	} else {
		log.Printf("Error fetching memory stats: %v", err)
	}

	return stats
}
