package api

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/robertsrff/perf-mode-mgr-backend/services"
)

// GetSystemStats handles fetching the current system stats
func GetSystemStats(c *gin.Context) {
	stats := services.FetchSystemStats()
	c.JSON(http.StatusOK, stats)
}

// GetProfiles handles fetching available performance profiles
func GetProfiles(c *gin.Context) {
	profiles := services.GetCoreProfiles()
	c.JSON(http.StatusOK, gin.H{
		"profiles": profiles,
	})
}

// TuningService instance for handlers
var tuningSvc = services.NewTuningService()

// ApplyProfile handles applying a specific performance profile
func ApplyProfile(c *gin.Context) {
	var request struct {
		ProfileName string `json:"profile"`
	}

	if err := c.BindJSON(&request); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request payload"})
		return
	}

	result := tuningSvc.ApplyProfile(request.ProfileName)

	if !result.Success {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": result.Error,
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message":  "Profile applied successfully",
		"profile":  request.ProfileName,
		"warnings": result.Warnings,
	})
}
