package api

import (
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"
	"github.com/robertsrff/perf-mode-mgr-backend/services"
)

// AnalyzeLandlock handles analyzing Landlock ABI capabilities
func AnalyzeLandlock(c *gin.Context) {
	abiStr := c.Query("abi")
	abi, _ := strconv.Atoi(abiStr) // Defaults to 0 if invalid

	layers := services.LayersForABI(abi)

	c.JSON(http.StatusOK, gin.H{
		"abi":          abi,
		"capabilities": layers,
	})
}

// AnalyzeSandbox handles scoring a process's sandbox depth
func AnalyzeSandbox(c *gin.Context) {
	var request services.SandboxDepth

	if err := c.BindJSON(&request); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid sandbox payload"})
		return
	}

	score := services.ScoreSandboxDepth(request)

	c.JSON(http.StatusOK, gin.H{
		"analysis": score,
	})
}
