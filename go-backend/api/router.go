package api

import (
	"github.com/gin-gonic/gin"
)

// SetupRouter configures the Gin engine and routes
func SetupRouter() *gin.Engine {
	// Use the default Gin router (with Logger and Recovery middleware)
	r := gin.Default()

	// L-04: pure analysis POSTs do not require the mutation token (read-only).
	// They still sit under /api/v1 for path stability with existing clients.
	// GO-01: per-IP rate limit so unauthenticated JSON analysis cannot burn CPU.
	analysisGroup := r.Group("/api/v1")
	analysisGroup.Use(RateLimitAnalysis())
	{
		linuxV7Analysis := analysisGroup.Group("/linux-v7")
		{
			linuxV7Analysis.POST("/parallelism", AdviseBuildParallelism)
			linuxV7Analysis.POST("/env-leaks", AnalyzeEnvLeaks)
		}
		governanceAnalysis := analysisGroup.Group("/process-governance")
		{
			governanceAnalysis.POST("/rank", RankProcesses)
		}
		packagesAnalysis := analysisGroup.Group("/packages")
		{
			packagesAnalysis.POST("/predict-impact", PredictUpgradeImpact)
		}
		linuxV4Analysis := analysisGroup.Group("/linux-v4")
		{
			linuxV4Analysis.POST("/sandbox/score", AnalyzeSandbox)
		}
	}

	// Setup API group — POST mutators require PMM_API_TOKEN (fail closed if unset).
	apiGroup := r.Group("/api/v1")
	apiGroup.Use(RequireMutationToken())
	{
		// Monitor endpoints
		monitorGroup := apiGroup.Group("/monitor")
		{
			monitorGroup.GET("/stats", GetSystemStats)
		}

		// Profiles endpoints
		profilesGroup := apiGroup.Group("/profiles")
		{
			profilesGroup.GET("/", GetProfiles)
			profilesGroup.POST("/apply", ApplyProfile)
		}

		// Core Telemetry endpoints
		telemetryGroup := apiGroup.Group("/telemetry")
		{
			telemetryGroup.GET("/cpu", GetCPUStats)
			telemetryGroup.GET("/memory", GetMemoryStats)
			telemetryGroup.GET("/network", GetNetworkStats)
		}

		// Memory & OOM endpoints
		oomGroup := apiGroup.Group("/oom")
		{
			oomGroup.GET("/process/:pid", GetProcessOom)
			oomGroup.POST("/adj", SetProcessOomAdj)
		}

		// PSI (Pressure Stall Information)
		psiGroup := apiGroup.Group("/psi")
		{
			psiGroup.GET("/", GetSystemPsi)
		}

		// Cgroup endpoints
		cgroupGroup := apiGroup.Group("/cgroups")
		{
			cgroupGroup.POST("/limits", ApplyCgroupLimits)
		}

		// Scheduling endpoints
		schedulingGroup := apiGroup.Group("/scheduling")
		{
			schedulingGroup.POST("/priority", ApplyProcessPriority)
		}

		// Storage endpoints
		storageGroup := apiGroup.Group("/storage")
		{
			storageGroup.GET("/stats", GetStorageStats)
		}

		// Desktop Stability endpoints
		stabilityGroup := apiGroup.Group("/desktop-stability")
		{
			stabilityGroup.POST("/scheduler", ApplySchedulerPreset)
			stabilityGroup.GET("/power-conflicts", CheckPowerConflicts)
		}

		// Systemd endpoints
		systemdGroup := apiGroup.Group("/systemd")
		{
			systemdGroup.POST("/:action", ManageSystemd)
		}

		// Diagnostic endpoints
		diagnosticsGroup := apiGroup.Group("/diagnostics")
		{
			diagnosticsGroup.GET("/battery", GetBattery)
			diagnosticsGroup.GET("/thermals", GetThermals)
		}

		// Linux V4 (Security & Sandboxing) endpoints
		linuxV4Group := apiGroup.Group("/linux-v4")
		{
			linuxV4Group.GET("/landlock/capabilities", AnalyzeLandlock)
			linuxV4Group.GET("/ebpf/platform", AnalyzeEbpf)
		}

		// Linux V5 endpoints
		linuxV5Group := apiGroup.Group("/linux-v5")
		{
			linuxV5Group.GET("/firewall/overlay", AnalyzeFirewall)
		}
	}

	return r
}
