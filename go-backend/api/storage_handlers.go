package api

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/robertsrff/perf-mode-mgr-backend/services"
)

// GetStorageStats handles fetching the metrics for a specific mount path
func GetStorageStats(c *gin.Context) {
	path := c.Query("path")
	if path == "" {
		path = "/"
	}

	stats, err := services.CollectStorageIntelligence(path)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to collect storage intelligence", "details": err.Error()})
		return
	}

	c.JSON(http.StatusOK, stats)
}
