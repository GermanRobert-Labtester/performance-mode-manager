package api

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/robertsrff/perf-mode-mgr-backend/services"
)

// ApplyCgroupLimits handles applying resource limitations to a specific process
func ApplyCgroupLimits(c *gin.Context) {
	var request services.CgroupLimits

	if err := c.BindJSON(&request); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid request payload"})
		return
	}

	if err := services.ApplyProcessLimits(request); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"error": err.Error(),
		})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "Cgroup limits applied successfully",
		"pid":     request.PID,
	})
}
