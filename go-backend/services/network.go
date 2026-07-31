package services

import (
	"fmt"
	"os"
	"strings"
)

type NetworkInterfaceStats struct {
	Name      string `json:"name"`
	RxBytes   uint64 `json:"rxBytes"`
	RxPackets uint64 `json:"rxPackets"`
	RxErrors  uint64 `json:"rxErrors"`
	RxDrops   uint64 `json:"rxDrops"`
	TxBytes   uint64 `json:"txBytes"`
	TxPackets uint64 `json:"txPackets"`
	TxErrors  uint64 `json:"txErrors"`
	TxDrops   uint64 `json:"txDrops"`
}

// GetNetworkStats reads and parses /proc/net/dev natively
func GetNetworkStats() ([]NetworkInterfaceStats, error) {
	bytes, err := os.ReadFile("/proc/net/dev")
	if err != nil {
		return nil, fmt.Errorf("failed to read /proc/net/dev: %v", err)
	}

	content := string(bytes)
	lines := strings.Split(content, "\n")
	var stats []NetworkInterfaceStats

	for i, line := range lines {
		// Skip first two header lines
		if i < 2 || strings.TrimSpace(line) == "" {
			continue
		}

		parts := strings.SplitN(line, ":", 2)
		if len(parts) != 2 {
			continue
		}

		name := strings.TrimSpace(parts[0])
		fields := strings.Fields(parts[1])

		if len(fields) >= 16 {
			var rxBytes, rxPkts, rxErrs, rxDrops uint64
			var txBytes, txPkts, txErrs, txDrops uint64

			fmt.Sscanf(fields[0], "%d", &rxBytes)
			fmt.Sscanf(fields[1], "%d", &rxPkts)
			fmt.Sscanf(fields[2], "%d", &rxErrs)
			fmt.Sscanf(fields[3], "%d", &rxDrops)
			fmt.Sscanf(fields[8], "%d", &txBytes)
			fmt.Sscanf(fields[9], "%d", &txPkts)
			fmt.Sscanf(fields[10], "%d", &txErrs)
			fmt.Sscanf(fields[11], "%d", &txDrops)

			stats = append(stats, NetworkInterfaceStats{
				Name:      name,
				RxBytes:   rxBytes,
				RxPackets: rxPkts,
				RxErrors:  rxErrs,
				RxDrops:   rxDrops,
				TxBytes:   txBytes,
				TxPackets: txPkts,
				TxErrors:  txErrs,
				TxDrops:   txDrops,
			})
		}
	}

	return stats, nil
}
