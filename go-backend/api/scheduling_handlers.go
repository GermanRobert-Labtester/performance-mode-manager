package api

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/robertsrff/perf-mode-mgr-backend/services"
)

// ApplyProcessPriority handles updating CPU and I/O scheduling priorities for a process
func ApplyProcessPriority(c *gin.Context) {
	var request struct {
		PID        int  `json:"pid" binding:"required"`
		NiceVal    *int `json:"nice"`
		IOClass    *int `json:"ioClass"`
		IOPriority *int `json:"ioPriority"`
	}

	if err := c.BindJSON(&request); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid payload"})
		return
	}

	if err := services.SetProcessPriority(request.PID, request.NiceVal, request.IOClass, request.IOPriority); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "Process priority updated successfully",
		"pid":     request.PID,
	})
}
