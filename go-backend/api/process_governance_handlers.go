package api

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/robertsrff/perf-mode-mgr-backend/services"
)

// RankProcesses handles sorting a list of processes by their hidden impact scores
func RankProcesses(c *gin.Context) {
	var request struct {
		Processes []services.ProcessImpactMetrics `json:"processes" binding:"required"`
	}

	if err := c.BindJSON(&request); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid payload"})
		return
	}

	ranked := services.RankProcessesByImpact(request.Processes)

	c.JSON(http.StatusOK, gin.H{
		"ranked": ranked,
	})
}
