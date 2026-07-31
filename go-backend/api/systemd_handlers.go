package api

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/robertsrff/perf-mode-mgr-backend/services"
)

// ManageSystemd handles actions against systemd units
func ManageSystemd(c *gin.Context) {
	action := c.Param("action")

	var request struct {
		Service string `json:"service" binding:"required"`
	}

	if err := c.BindJSON(&request); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request payload. 'service' is required."})
		return
	}

	output, err := services.ManageSystemdService(action, request.Service)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error":  err.Error(),
			"output": output,
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "Service action executed successfully",
		"action":  action,
		"service": request.Service,
		"output":  output,
	})
}
