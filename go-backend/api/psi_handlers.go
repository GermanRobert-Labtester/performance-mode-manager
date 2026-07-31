package api

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/robertsrff/perf-mode-mgr-backend/services"
)

// GetSystemPsi handles fetching system-wide Pressure Stall Information (PSI)
func GetSystemPsi(c *gin.Context) {
	summary := services.CollectSystemPsi()

	if summary.CPU == nil && summary.Memory == nil && summary.IO == nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": "PSI not supported on this kernel or cgroup slice",
		})
		return
	}

	c.JSON(http.StatusOK, summary)
}
