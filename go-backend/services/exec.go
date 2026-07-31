package services

import (
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
)

// AllowedPrivilegedCommands is an absolute allow-list of binaries that may run via pkexec/root.
// cp/mkdir intentionally omitted until a concrete handler needs them (L-05).
var AllowedPrivilegedCommands = map[string]bool{
	"systemctl": true,
	"sysctl":    true,
	"tee":       true,
	"iw":        true,
	"ethtool":   true,
	"bpftool":   true,
	"nft":       true,
	"ip":        true,
	"df":        true,
	"renice":    true,
	"ionice":    true,
}

// Write roots that privileged file writes may target.
var systemWriteRoots = []string{"/etc/", "/proc/sys/", "/sys/"}

// M-05: only /proc/<numeric-pid>/oom_score_adj — not arbitrary /proc paths.
var oomScoreAdjPathRe = regexp.MustCompile(`^/proc/[1-9][0-9]{0,9}/oom_score_adj$`)

// Prefer absolute pkexec so PATH hijacking cannot substitute a fake binary (L-05).
var pkexecCandidates = []string{"/usr/bin/pkexec", "/bin/pkexec", "pkexec"}

func resolvePkexec() string {
	for _, candidate := range pkexecCandidates {
		if candidate == "pkexec" {
			if path, err := exec.LookPath("pkexec"); err == nil {
				return path
			}
			continue
		}
		if st, err := os.Stat(candidate); err == nil && !st.IsDir() {
			return candidate
		}
	}
	return "pkexec"
}

func hasUnsafePathChars(dest string) bool {
	hasNull := strings.Contains(dest, "\x00")
	hasNewline := strings.Contains(dest, "\n")
	hasCR := strings.Contains(dest, "\r")
	return hasNull || hasNewline || hasCR
}

func isUnderSystemWriteRoot(cleaned string) bool {
	for _, root := range systemWriteRoots {
		if strings.HasPrefix(cleaned, root) {
			return true
		}
	}
	return false
}

func isSafeSystemWritePath(dest string) bool {
	emptyOrRelative := dest == "" || !filepath.IsAbs(dest)
	if emptyOrRelative || hasUnsafePathChars(dest) || len(dest) >= 512 {
		return false
	}
	cleaned := filepath.Clean(dest)
	unnormalizedOrRoot := cleaned != dest || cleaned == "/"
	if unnormalizedOrRoot {
		return false
	}
	// M-05: allow OOM score adj for a validated numeric PID only.
	return oomScoreAdjPathRe.MatchString(cleaned) || isUnderSystemWriteRoot(cleaned)
}

// RunPrivileged executes commands securely. In Fedora, this typically uses pkexec.
// We strictly validate against AllowedPrivilegedCommands to prevent arbitrary RCE.
func RunPrivileged(command string, args ...string) (string, error) {
	if !AllowedPrivilegedCommands[command] {
		return "", fmt.Errorf("command %s is not in the allowed privileged command list", command)
	}
	for _, a := range args {
		if strings.Contains(a, "\x00") {
			return "", fmt.Errorf("null byte in privileged argv")
		}
	}

	fullArgs := append([]string{command}, args...)
	cmd := exec.Command(resolvePkexec(), fullArgs...)
	output, err := cmd.CombinedOutput()
	if err != nil {
		log.Printf("Privileged command failed: %v, Output: %s", err, string(output))
		return string(output), fmt.Errorf("privileged command failed: %v", err)
	}

	return string(output), nil
}

// sanitizePrivilegedContent strips NULs (C-string truncation risk for sysctl)
// and normalizes CR/CRLF so kernel parsers never see unexpected carriage returns.
func sanitizePrivilegedContent(content string) string {
	content = strings.ReplaceAll(content, "\r\n", "\n")
	content = strings.ReplaceAll(content, "\r", "\n")
	content = strings.ReplaceAll(content, "\x00", "")
	return content
}

// WritePrivilegedFile safely writes content to an allow-listed privileged path
// without shell redirects. Destinations outside /etc, /proc/sys, /sys and the
// OOM score-adj path are refused.
func WritePrivilegedFile(path string, content string) error {
	if !isSafeSystemWritePath(path) {
		return fmt.Errorf("privileged write refused: invalid destination path")
	}
	if len(content) > 1_048_576 {
		return fmt.Errorf("privileged write refused: content too large")
	}
	payload := sanitizePrivilegedContent(content)
	cmd := exec.Command(resolvePkexec(), "tee", path)
	cmd.Stdin = strings.NewReader(payload)
	output, err := cmd.CombinedOutput()
	if err != nil {
		log.Printf("WritePrivilegedFile failed for %s: %v, Output: %s", path, err, string(output))
		return fmt.Errorf("privileged write failed: %v", err)
	}
	return nil
}
