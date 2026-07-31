package services

import (
	"fmt"
	"math"
	"regexp"
	"strings"
)

type BuildParallelism struct {
	Cores       int    `json:"cores"`
	RamMb       int    `json:"ramMb"`
	Recommended int    `json:"recommended"`
	IoBound     bool   `json:"ioBound"`
	Command     string `json:"command"`
	Reason      string `json:"reason"`
}

// AdviseBuildParallelism determines the optimal -j value for make based on cores and RAM
func AdviseBuildParallelism(cores, ramMb int, ioBound bool) BuildParallelism {
	memBased := int(math.Max(1, math.Floor(float64(ramMb)/2048.0)))

	recommended := 1
	if ioBound {
		recommended = int(math.Max(1, math.Floor(float64(cores)/2.0)))
	} else {
		recommended = int(math.Min(float64(cores), float64(memBased)))
	}

	reason := ""
	if ioBound {
		reason = "I/O-bound build — lower parallelism reduces disk contention."
	} else {
		reason = fmt.Sprintf("RAM allows ~%d concurrent link jobs; capped at %d cores.", memBased, cores)
	}

	return BuildParallelism{
		Cores:       cores,
		RamMb:       ramMb,
		Recommended: recommended,
		IoBound:     ioBound,
		Command:     fmt.Sprintf("make -j%d", recommended),
		Reason:      reason,
	}
}

type EnvLeak struct {
	Key     string `json:"key"`
	Preview string `json:"preview"`
	Risk    string `json:"risk"`
}

type EnvLeakAnalysis struct {
	Flagged []EnvLeak `json:"flagged"`
	Count   int       `json:"count"`
	Level   string    `json:"level"`
}

var secretPatterns = []*regexp.Regexp{
	regexp.MustCompile(`(?i)password`),
	regexp.MustCompile(`(?i)secret`),
	regexp.MustCompile(`(?i)token`),
	regexp.MustCompile(`(?i)api[_-]?key`),
	regexp.MustCompile(`(?i)bearer`),
	regexp.MustCompile(`(?i)private[_-]?key`),
}

func secretPreview(value string) string {
	if len(value) > 8 {
		return value[:4] + "…" + value[len(value)-2:]
	}
	return "***"
}

func looksLikeSecret(key, value string) bool {
	checkVal := value
	if len(checkVal) > 20 {
		checkVal = checkVal[:20]
	}
	for _, p := range secretPatterns {
		if p.MatchString(key) || p.MatchString(checkVal) {
			return true
		}
	}
	return false
}

func parseEnvLine(line string) (key, value string, ok bool) {
	parts := strings.SplitN(line, "=", 2)
	if len(parts) < 2 {
		return "", "", false
	}
	return parts[0], parts[1], true
}

// DetectEnvLeaks scans environment variables for leaked secrets
func DetectEnvLeaks(envLines []string) EnvLeakAnalysis {
	var flagged []EnvLeak

	for _, line := range envLines {
		key, value, ok := parseEnvLine(line)
		if !ok || !looksLikeSecret(key, value) {
			continue
		}
		flagged = append(flagged, EnvLeak{
			Key:     key,
			Preview: secretPreview(value),
			Risk:    "high",
		})
	}

	level := "ok"
	if len(flagged) > 0 {
		level = "warning"
	}

	return EnvLeakAnalysis{
		Flagged: flagged,
		Count:   len(flagged),
		Level:   level,
	}
}
