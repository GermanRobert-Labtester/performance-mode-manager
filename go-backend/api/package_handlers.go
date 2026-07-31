package api

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/robertsrff/perf-mode-mgr-backend/services"
)

// PredictUpgradeImpact handles analyzing pending package upgrades
func PredictUpgradeImpact(c *gin.Context) {
	var request struct {
		Packages       []services.PackageCandidate `json:"packages" binding:"required"`
		CurrentBootSec float64                     `json:"currentBootSec"`
	}

	if err := c.BindJSON(&request); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid payload"})
		return
	}

	impact := services.PredictUpgradeBootImpact(request.Packages, request.CurrentBootSec)

	c.JSON(http.StatusOK, impact)
}
