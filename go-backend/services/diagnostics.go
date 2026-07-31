package services

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// BatteryStatus represents the current state of a power supply
type BatteryStatus struct {
	Capacity   int    `json:"capacity"`
	Status     string `json:"status"`
	IsCharging bool   `json:"isCharging"`
	Present    bool   `json:"present"`
}

// ThermalStatus represents a thermal zone temperature
type ThermalStatus struct {
	Type        string  `json:"type"`
	Temperature float64 `json:"temperature"` // in Celsius
}

// GetBatteryStatus parses sysfs to find battery capacity and status
func GetBatteryStatus() (BatteryStatus, error) {
	status := BatteryStatus{}

	// Typical path on Linux
	sysfsPowerPath := "/sys/class/power_supply"
	entries, err := os.ReadDir(sysfsPowerPath)
	if err != nil {
		return status, err
	}

	for _, entry := range entries {
		// Look for batteries, typically named BAT0, BAT1
		if strings.HasPrefix(entry.Name(), "BAT") {
			status.Present = true

			batPath := filepath.Join(sysfsPowerPath, entry.Name())

			// Read Capacity
			if capBytes, err := os.ReadFile(filepath.Join(batPath, "capacity")); err == nil {
				capStr := strings.TrimSpace(string(capBytes))
				if c, err := strconv.Atoi(capStr); err == nil {
					status.Capacity = c
				}
			}

			// Read Status
			if statBytes, err := os.ReadFile(filepath.Join(batPath, "status")); err == nil {
				statStr := strings.TrimSpace(string(statBytes))
				status.Status = statStr
				status.IsCharging = statStr == "Charging"
			}

			// We just take the first battery for simplicity in the scaffold
			break
		}
	}

	return status, nil
}

// GetThermalStatus parses sysfs thermal zones
func GetThermalStatus() ([]ThermalStatus, error) {
	var thermals []ThermalStatus

	sysfsThermalPath := "/sys/class/thermal"
	entries, err := os.ReadDir(sysfsThermalPath)
	if err != nil {
		return thermals, err
	}

	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), "thermal_zone") {
			zonePath := filepath.Join(sysfsThermalPath, entry.Name())

			t := ThermalStatus{}

			// Read type (e.g. x86_pkg_temp)
			if typeBytes, err := os.ReadFile(filepath.Join(zonePath, "type")); err == nil {
				t.Type = strings.TrimSpace(string(typeBytes))
			}

			// Read temp (millidegrees Celsius)
			if tempBytes, err := os.ReadFile(filepath.Join(zonePath, "temp")); err == nil {
				tempStr := strings.TrimSpace(string(tempBytes))
				if tempMilli, err := strconv.Atoi(tempStr); err == nil {
					t.Temperature = float64(tempMilli) / 1000.0
				}
			}

			thermals = append(thermals, t)
		}
	}

	return thermals, nil
}
