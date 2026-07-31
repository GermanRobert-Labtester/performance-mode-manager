package services

import (
	"os"
)

// BpfProgram represents a parsed eBPF program
type BpfProgram struct {
	ID     int    `json:"id"`
	Type   string `json:"type"`
	Name   string `json:"name,omitempty"`
	Xlated int    `json:"xlated,omitempty"`
	Jited  int    `json:"jited,omitempty"`
	HasBtf bool   `json:"hasBtf"`
}

// EbpfPlatformIntelligence holds the analyzed eBPF status
type EbpfPlatformIntelligence struct {
	HasVmlinuxBtf bool   `json:"hasVmlinuxBtf"`
	PortableHint  string `json:"portableHint"`
	Level         string `json:"level"`
}

// AssessEbpfCorePortability checks for BTF presence which dictates eBPF CO-RE capabilities
func AssessEbpfCorePortability() EbpfPlatformIntelligence {
	hasBtf := false
	if _, err := os.Stat("/sys/kernel/btf/vmlinux"); err == nil {
		hasBtf = true
	}

	intel := EbpfPlatformIntelligence{
		HasVmlinuxBtf: hasBtf,
	}

	if hasBtf {
		intel.PortableHint = "Kernel BTF present — CO-RE programs can relocate"
		intel.Level = "ok"
	} else {
		intel.PortableHint = "No vmlinux BTF — CO-RE limited; rebuild against this kernel"
		intel.Level = "warning"
	}

	return intel
}
