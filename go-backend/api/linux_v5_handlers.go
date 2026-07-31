package api

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/robertsrff/perf-mode-mgr-backend/services"
)

// AnalyzeEbpf handles gathering eBPF platform intelligence
func AnalyzeEbpf(c *gin.Context) {
	intel := services.AssessEbpfCorePortability()
	c.JSON(http.StatusOK, intel)
}

// AnalyzeFirewall handles gathering Linux V5 Firewall/Overlay intelligence
func AnalyzeFirewall(c *gin.Context) {
	intel := services.CollectFirewallOverlayIntelligence()
	c.JSON(http.StatusOK, intel)
}
