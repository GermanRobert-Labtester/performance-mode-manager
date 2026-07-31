package services

import (
	"fmt"
	"os"
	"strconv"
	"strings"
)

type OomRiskBand struct {
	ID          string `json:"id"`
	MinScore    int    `json:"minScore"`
	MaxScore    int    `json:"maxScore"`
	Label       string `json:"label"`
	OomScoreAdj *int   `json:"oomScoreAdj,omitempty"`
}

func getOomRiskBands() []OomRiskBand {
	adjImmune := -1000
	adjProtected := -500
	adjNormal := 0
	return []OomRiskBand{
		{ID: "immune", MinScore: 0, MaxScore: 0, Label: "Immune", OomScoreAdj: &adjImmune},
		{ID: "protected", MinScore: 1, MaxScore: 200, Label: "Protected", OomScoreAdj: &adjProtected},
		{ID: "normal", MinScore: 201, MaxScore: 600, Label: "Normal", OomScoreAdj: &adjNormal},
		{ID: "elevated", MinScore: 601, MaxScore: 800, Label: "Elevated risk", OomScoreAdj: nil},
		{ID: "critical", MinScore: 801, MaxScore: 1000, Label: "Kill likely", OomScoreAdj: nil},
	}
}

// ClassifyOomRiskBand categorizes an OOM score into a risk band
func ClassifyOomRiskBand(score int) OomRiskBand {
	bands := getOomRiskBands()
	if score < 0 || score > 1000 {
		return OomRiskBand{ID: "unknown", Label: "Unknown"}
	}
	for _, b := range bands {
		if score >= b.MinScore && score <= b.MaxScore {
			return b
		}
	}
	return bands[len(bands)-1]
}

type ProcessOomStats struct {
	PID         int         `json:"pid"`
	Name        string      `json:"name"`
	OomScore    int         `json:"oomScore"`
	OomScoreAdj int         `json:"oomScoreAdj"`
	Band        OomRiskBand `json:"band"`
}

// GetProcessOomStats retrieves OOM score info for a given process
func GetProcessOomStats(pid int) (*ProcessOomStats, error) {
	if pid <= 1 {
		return nil, fmt.Errorf("invalid PID")
	}

	scorePath := fmt.Sprintf("/proc/%d/oom_score", pid)
	adjPath := fmt.Sprintf("/proc/%d/oom_score_adj", pid)
	commPath := fmt.Sprintf("/proc/%d/comm", pid)

	scoreBytes, err := os.ReadFile(scorePath)
	if err != nil {
		return nil, fmt.Errorf("could not read oom_score: %v", err)
	}
	score, _ := strconv.Atoi(strings.TrimSpace(string(scoreBytes)))

	adjBytes, _ := os.ReadFile(adjPath) // May be restricted for non-owners
	adj, _ := strconv.Atoi(strings.TrimSpace(string(adjBytes)))

	commBytes, _ := os.ReadFile(commPath)
	comm := strings.TrimSpace(string(commBytes))

	band := ClassifyOomRiskBand(score)

	return &ProcessOomStats{
		PID:         pid,
		Name:        comm,
		OomScore:    score,
		OomScoreAdj: adj,
		Band:        band,
	}, nil
}

// SetOomScoreAdj safely writes a new OOM score adjustment to a process
func SetOomScoreAdj(pid int, adj int) error {
	if pid <= 1 {
		return fmt.Errorf("invalid PID")
	}
	if adj < -1000 || adj > 1000 {
		return fmt.Errorf("oom_score_adj must be between -1000 and 1000")
	}

	path := fmt.Sprintf("/proc/%d/oom_score_adj", pid)
	return WritePrivilegedFile(path, strconv.Itoa(adj))
}
