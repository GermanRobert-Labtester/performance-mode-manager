package api

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/robertsrff/perf-mode-mgr-backend/services"
)

// ApplySchedulerPreset handles applying kernel scheduling presets
func ApplySchedulerPreset(c *gin.Context) {
	var request struct {
		Preset string `json:"preset" binding:"required"`
	}

	if err := c.BindJSON(&request); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid payload"})
		return
	}

	if err := services.ApplySchedulerPreset(request.Preset); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "Scheduler preset applied successfully",
		"preset":  request.Preset,
	})
}

// CheckPowerConflicts handles analyzing conflicting power daemons
func CheckPowerConflicts(c *gin.Context) {
	daemons, conflicts := services.CheckPowerConflicts()

	c.JSON(http.StatusOK, gin.H{
		"daemons":      daemons,
		"conflicts":    conflicts,
		"hasConflicts": len(conflicts) > 0,
	})
}
