package api

import (
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"
	"github.com/robertsrff/perf-mode-mgr-backend/services"
)

// GetProcessOom handles retrieving OOM stats for a specific process
func GetProcessOom(c *gin.Context) {
	pidStr := c.Param("pid")
	pid, err := strconv.Atoi(pidStr)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid PID format"})
		return
	}

	stats, err := services.GetProcessOomStats(pid)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to read OOM stats", "details": err.Error()})
		return
	}

	c.JSON(http.StatusOK, stats)
}

// SetProcessOomAdj handles adjusting OOM priority
func SetProcessOomAdj(c *gin.Context) {
	var request struct {
		PID int `json:"pid" binding:"required"`
		Adj int `json:"adj" binding:"required"`
	}

	if err := c.BindJSON(&request); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid payload"})
		return
	}

	if err := services.SetOomScoreAdj(request.PID, request.Adj); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "OOM score adjustment applied successfully",
		"pid":     request.PID,
		"adj":     request.Adj,
	})
}
