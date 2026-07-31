package main

import (
	"log"

	"github.com/robertsrff/perf-mode-mgr-backend/api"
)

func main() {
	// Initialize the Gin router
	router := api.SetupRouter()

	// Localhost only. POST mutators require PMM_API_TOKEN (see api.RequireMutationToken).
	// Prefer a private Unix socket in a later revision; do not bind 0.0.0.0.
	log.Println("Starting Go backend on 127.0.0.1:8080 (mutations need PMM_API_TOKEN)...")
	if err := router.Run("127.0.0.1:8080"); err != nil {
		log.Fatalf("Failed to start server: %v", err)
	}
}
