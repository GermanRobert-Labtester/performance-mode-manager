package services

import (
	"fmt"
	"regexp"
	"strings"
)

type PackageCandidate struct {
	Name    string `json:"name"`
	Arch    string `json:"arch,omitempty"`
	Current string `json:"current,omitempty"`
	Pending string `json:"pending,omitempty"`
	Manager string `json:"manager,omitempty"`
}

type PackageImpact struct {
	Category                string   `json:"category"`
	BootImpact              string   `json:"bootImpact"`
	Warnings                []string `json:"warnings"`
	InitrdRegen             bool     `json:"initrdRegen,omitempty"`
	UnitFileDiffRecommended bool     `json:"unitFileDiffRecommended,omitempty"`
}

var (
	kernelPkgPatterns  = []*regexp.Regexp{regexp.MustCompile(`(?i)^(kernel|linux-image|linux-headers|linux-modules)`)}
	systemdPkgPatterns = []*regexp.Regexp{regexp.MustCompile(`(?i)^systemd($|[-.])`), regexp.MustCompile(`(?i)^udev`), regexp.MustCompile(`(?i)^libsystemd`)}
	initrdPkgPatterns  = []*regexp.Regexp{regexp.MustCompile(`(?i)^(dracut|initramfs-tools|mkinitcpio)`)}
	glibcPkgPatterns   = []*regexp.Regexp{regexp.MustCompile(`(?i)^(glibc|libc6)`)}
)

func matchPatterns(name string, patterns []*regexp.Regexp) bool {
	for _, p := range patterns {
		if p.MatchString(name) {
			return true
		}
	}
	return false
}

// ClassifyPackageImpact predicts the boot and system stability impact of an impending package update
func ClassifyPackageImpact(pkg PackageCandidate) PackageImpact {
	name := pkg.Name

	if matchPatterns(name, kernelPkgPatterns) {
		return PackageImpact{
			Category:    "kernel",
			BootImpact:  "high",
			Warnings:    []string{"New kernel package pending — initrd will be regenerated.", "First boot into the new kernel may shift module load order."},
			InitrdRegen: true,
		}
	}

	if matchPatterns(name, systemdPkgPatterns) {
		return PackageImpact{
			Category:                "systemd",
			BootImpact:              "medium",
			Warnings:                []string{"systemd package update — unit files or generator behavior may change."},
			UnitFileDiffRecommended: true,
		}
	}

	if matchPatterns(name, initrdPkgPatterns) {
		return PackageImpact{
			Category:    "initrd",
			BootImpact:  "medium",
			Warnings:    []string{"Initramfs tooling update — rebuild on next kernel install."},
			InitrdRegen: true,
		}
	}

	if matchPatterns(name, glibcPkgPatterns) {
		return PackageImpact{
			Category:   "glibc",
			BootImpact: "low",
			Warnings:   []string{"glibc update — reboot recommended for long-running daemons."},
		}
	}

	return PackageImpact{Category: "general", BootImpact: "low", Warnings: []string{}}
}

type UpgradeBootImpact struct {
	PackageCount          int                `json:"packageCount"`
	EstimatedBootDeltaSec float64            `json:"estimatedBootDeltaSec"`
	Warnings              []string           `json:"warnings"`
	KernelUpdates         []PackageCandidate `json:"kernelUpdates"`
	SystemdUpdates        []PackageCandidate `json:"systemdUpdates"`
}

// PredictUpgradeBootImpact scans a list of pending updates and estimates boot regression
func PredictUpgradeBootImpact(packages []PackageCandidate, currentBootSec float64) UpgradeBootImpact {
	var kernelUpdates []PackageCandidate
	var systemdUpdates []PackageCandidate
	var estimatedDelta float64
	var warnings []string

	for _, pkg := range packages {
		impact := ClassifyPackageImpact(pkg)
		if impact.Category == "kernel" {
			kernelUpdates = append(kernelUpdates, pkg)
		} else if impact.Category == "systemd" {
			systemdUpdates = append(systemdUpdates, pkg)
		}
	}

	if len(kernelUpdates) > 0 {
		estimatedDelta += 3.0
		if currentBootSec > 0 {
			// Add 5% of current boot time up to 8s
			dyn := currentBootSec * 0.05
			if dyn > 8.0 {
				dyn = 8.0
			}
			estimatedDelta += dyn
		}
		warnings = append(warnings, fmt.Sprintf("%d kernel package(s) pending — plan a reboot and capture a pre-update boot baseline.", len(kernelUpdates)))
	}

	if len(systemdUpdates) > 0 {
		estimatedDelta += 1.5
		warnings = append(warnings, fmt.Sprintf("%d systemd-related package(s) — unit file diffs recommended before applying.", len(systemdUpdates)))
	}

	return UpgradeBootImpact{
		PackageCount:          len(packages),
		EstimatedBootDeltaSec: estimatedDelta,
		Warnings:              warnings,
		KernelUpdates:         kernelUpdates,
		SystemdUpdates:        systemdUpdates,
	}
}

// ParseDnfUpdates simulates `dnf check-update` output parsing
func ParseDnfUpdates(output string) []PackageCandidate {
	var pkgs []PackageCandidate
	lines := strings.Split(output, "\n")
	for _, line := range lines {
		cols := strings.Fields(line)
		if len(cols) >= 3 {
			// Basic generic parse ignoring headers
			if strings.HasPrefix(cols[0], "Last") || strings.HasPrefix(cols[0], "Upgraded") || strings.HasPrefix(cols[0], "Security:") {
				continue
			}
			pkgs = append(pkgs, PackageCandidate{
				Name:    cols[0],
				Pending: cols[1],
				Manager: "dnf",
			})
		}
	}
	return pkgs
}
