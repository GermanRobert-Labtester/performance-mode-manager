package api

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/robertsrff/perf-mode-mgr-backend/services"
)

// GetBattery handles fetching battery status
func GetBattery(c *gin.Context) {
	status, err := services.GetBatteryStatus()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to read battery status", "details": err.Error()})
		return
	}

	c.JSON(http.StatusOK, status)
}

// GetThermals handles fetching system temperatures
func GetThermals(c *gin.Context) {
	thermals, err := services.GetThermalStatus()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to read thermal zones", "details": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"thermals": thermals})
}
