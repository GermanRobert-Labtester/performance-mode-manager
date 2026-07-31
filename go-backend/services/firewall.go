package services

import (
	"strings"
)

// FirewallOverlayIntelligence holds the analysis of firewall rules and network overlays
type FirewallOverlayIntelligence struct {
	NftAvailable   bool `json:"nftAvailable"`
	XfrmStates     int  `json:"xfrmStates"`
	OverlayTunnels int  `json:"overlayTunnels"`
}

// CollectFirewallOverlayIntelligence probes nftables, IPsec (xfrm), and overlay tunnels (vxlan/geneve/gre)
func CollectFirewallOverlayIntelligence() FirewallOverlayIntelligence {
	intel := FirewallOverlayIntelligence{}

	// Probe nftables
	nftOut, err := RunPrivileged("nft", "list", "ruleset")
	if err == nil && len(nftOut) > 0 {
		intel.NftAvailable = true
	}

	// Probe IPsec XFRM
	xfrmOut, err := RunPrivileged("ip", "xfrm", "state")
	if err == nil {
		lines := strings.Split(xfrmOut, "\n")
		count := 0
		for _, line := range lines {
			if strings.TrimSpace(line) != "" {
				count++
			}
		}
		intel.XfrmStates = count
	}

	// Probe for tunnels
	linkOut, err := RunPrivileged("ip", "-d", "link")
	if err == nil {
		lines := strings.Split(linkOut, "\n")
		count := 0
		for _, line := range lines {
			lower := strings.ToLower(line)
			if strings.Contains(lower, "vxlan") || strings.Contains(lower, "geneve") || strings.Contains(lower, "gre") {
				count++
			}
		}
		intel.OverlayTunnels = count
	}

	return intel
}
