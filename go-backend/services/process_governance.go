package services

import (
	"math"
	"sort"
)

const (
	HiddenTaxCpuMax   = 5.0
	HiddenTaxScoreMin = 25.0
)

type ProcessImpactMetrics struct {
	PID              int     `json:"pid"`
	CPU              float64 `json:"cpu"`
	RssBytes         float64 `json:"rssBytes"`
	ReadBytes        float64 `json:"readBytes"`
	WriteBytes       float64 `json:"writeBytes"`
	VoluntaryCtxt    float64 `json:"voluntaryCtxt"`
	NonvoluntaryCtxt float64 `json:"nonvoluntaryCtxt"`
}

type RankedProcess struct {
	ProcessImpactMetrics
	ImpactScore float64 `json:"impactScore"`
	HiddenTax   bool    `json:"hiddenTax"`
}

// ComputeImpactScore calculates an artificial impact score based on CPU, RAM, I/O, and context switches.
// This is used to find "hidden tax" background processes.
func ComputeImpactScore(m ProcessImpactMetrics) float64 {
	ioBytes := m.ReadBytes + m.WriteBytes
	rssGb := m.RssBytes / math.Pow(1024, 3)

	ctxtTax := math.Log10(m.NonvoluntaryCtxt+10.0) * 8.0
	ioTax := math.Log10(ioBytes+1.0) * 3.0
	memTax := rssGb * 12.0
	cpuPart := math.Max(0, m.CPU)

	score := cpuPart + memTax + ioTax + ctxtTax + math.Log10(m.VoluntaryCtxt+10.0)

	if math.IsNaN(score) || math.IsInf(score, 0) {
		return 0
	}
	return score
}

// RankProcessesByImpact takes a list of process metrics and ranks them by their computed impact score.
func RankProcessesByImpact(metrics []ProcessImpactMetrics) []RankedProcess {
	var ranked []RankedProcess

	for _, m := range metrics {
		score := ComputeImpactScore(m)
		ranked = append(ranked, RankedProcess{
			ProcessImpactMetrics: m,
			ImpactScore:          score,
			HiddenTax:            m.CPU <= HiddenTaxCpuMax && score >= HiddenTaxScoreMin,
		})
	}

	// Sort by impact score descending
	sort.Slice(ranked, func(i, j int) bool {
		return ranked[i].ImpactScore > ranked[j].ImpactScore
	})

	return ranked
}
