package api

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/robertsrff/perf-mode-mgr-backend/services"
)

// GetCPUStats handles fetching system CPU statistics
func GetCPUStats(c *gin.Context) {
	stats, err := services.GetCPUStats()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, stats)
}

// GetMemoryStats handles fetching system memory statistics
func GetMemoryStats(c *gin.Context) {
	stats, err := services.GetMemInfo()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, stats)
}

// GetNetworkStats handles fetching interface network statistics
func GetNetworkStats(c *gin.Context) {
	stats, err := services.GetNetworkStats()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"interfaces": stats})
}
