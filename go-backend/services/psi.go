package services

import (
	"fmt"
	"os"
	"strings"
)

type PsiEntry struct {
	Avg10  float64 `json:"avg10"`
	Avg60  float64 `json:"avg60"`
	Avg300 float64 `json:"avg300"`
	Total  uint64  `json:"total"`
}

type ResourcePsi struct {
	Some *PsiEntry `json:"some"`
	Full *PsiEntry `json:"full"`
}

// ParsePsiFile reads a PSI file (e.g. /proc/pressure/memory)
func ParsePsiFile(path string) (*ResourcePsi, error) {
	bytes, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("failed to read %s: %v", path, err)
	}

	content := string(bytes)
	lines := strings.Split(content, "\n")

	res := &ResourcePsi{}

	for _, line := range lines {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}

		var avg10, avg60, avg300 float64
		var total uint64

		if strings.HasPrefix(line, "some") {
			fmt.Sscanf(line, "some avg10=%f avg60=%f avg300=%f total=%d", &avg10, &avg60, &avg300, &total)
			res.Some = &PsiEntry{Avg10: avg10, Avg60: avg60, Avg300: avg300, Total: total}
		} else if strings.HasPrefix(line, "full") {
			fmt.Sscanf(line, "full avg10=%f avg60=%f avg300=%f total=%d", &avg10, &avg60, &avg300, &total)
			res.Full = &PsiEntry{Avg10: avg10, Avg60: avg60, Avg300: avg300, Total: total}
		}
	}

	return res, nil
}

type SystemPsiSummary struct {
	CPU    *ResourcePsi `json:"cpu"`
	Memory *ResourcePsi `json:"memory"`
	IO     *ResourcePsi `json:"io"`
}

// CollectSystemPsi gathers CPU, Memory, and IO pressure stall information
func CollectSystemPsi() SystemPsiSummary {
	cpu, _ := ParsePsiFile("/proc/pressure/cpu")
	mem, _ := ParsePsiFile("/proc/pressure/memory")
	io, _ := ParsePsiFile("/proc/pressure/io")

	return SystemPsiSummary{
		CPU:    cpu,
		Memory: mem,
		IO:     io,
	}
}
