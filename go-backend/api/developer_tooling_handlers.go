package api

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/robertsrff/perf-mode-mgr-backend/services"
)

// AdviseBuildParallelism handles requests for make -j parallelism
func AdviseBuildParallelism(c *gin.Context) {
	var request struct {
		Cores   int  `json:"cores"`
		RamMb   int  `json:"ramMb"`
		IoBound bool `json:"ioBound"`
	}

	if err := c.BindJSON(&request); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid payload"})
		return
	}

	c.JSON(http.StatusOK, services.AdviseBuildParallelism(request.Cores, request.RamMb, request.IoBound))
}

// AnalyzeEnvLeaks handles scanning process environment lines for leaked secrets
func AnalyzeEnvLeaks(c *gin.Context) {
	var request struct {
		Lines []string `json:"lines" binding:"required"`
	}

	if err := c.BindJSON(&request); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid payload"})
		return
	}

	c.JSON(http.StatusOK, services.DetectEnvLeaks(request.Lines))
}
