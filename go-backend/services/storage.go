package services

import (
	"fmt"
	"path/filepath"
	"strings"
	"syscall"
)

// StorageStats represents the health and utilization of the storage layer
type StorageStats struct {
	Total     uint64  `json:"total"`
	Used      uint64  `json:"used"`
	Available uint64  `json:"available"`
	UsePct    float64 `json:"usePct"`
	MountPath string  `json:"mountPath"`
}

// validateStorageQueryPath rejects traversal / null-byte / relative paths so
// Statfs cannot be used as a free-form probe of arbitrary mount points from
// untrusted query strings (parity with TS safe-path contract).
func validateStorageQueryPath(path string) (string, error) {
	if path == "" {
		return "/", nil
	}

	var err error
	hasControl := strings.Contains(path, "\x00") ||
		strings.Contains(path, "\n") ||
		strings.Contains(path, "\r")
	switch {
	case hasControl:
		err = fmt.Errorf("invalid storage path")
	case !filepath.IsAbs(path):
		err = fmt.Errorf("storage path must be absolute")
	case strings.Contains(path, ".."):
		err = fmt.Errorf("storage path must not contain ..")
	case filepath.Clean(path) != path:
		// Reject unnormalized forms (//, trailing /., etc.) so callers cannot
		// smuggle alternate spellings past the absolute-path check.
		err = fmt.Errorf("storage path must be normalized")
	case len(path) >= 512:
		err = fmt.Errorf("storage path too long")
	}
	if err != nil {
		return "", err
	}
	return filepath.Clean(path), nil
}

// CollectStorageIntelligence fetches storage metrics natively using syscall.Statfs.
func CollectStorageIntelligence(path string) (*StorageStats, error) {
	validated, err := validateStorageQueryPath(path)
	if err != nil {
		return nil, err
	}
	path = validated

	var stat syscall.Statfs_t
	if err := syscall.Statfs(path, &stat); err != nil {
		return nil, fmt.Errorf("failed to query storage path %s: %v", path, err)
	}

	// Statfs metrics
	total := stat.Blocks * uint64(stat.Bsize)
	available := stat.Bavail * uint64(stat.Bsize)
	used := total - (stat.Bfree * uint64(stat.Bsize))

	usePct := 0.0
	if total > 0 {
		usePct = (float64(used) / float64(total)) * 100.0
	}

	return &StorageStats{
		Total:     total,
		Used:      used,
		Available: available,
		UsePct:    usePct,
		MountPath: path,
	}, nil
}
