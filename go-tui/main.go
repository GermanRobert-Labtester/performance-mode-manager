package main

import (
	"fmt"
	"os"

	"github.com/robertsrff/perf-mode-mgr-tui/backend"
	"github.com/robertsrff/perf-mode-mgr-tui/ui"

	tea "github.com/charmbracelet/bubbletea"
)

func main() {
	// Initialize the REST client bridging to the Go Gin Backend
	client := backend.NewAPIClient("http://localhost:8080/api/v1")
	defer client.Close()

	// Initialize the Bubble Tea model
	m := ui.InitialModel(client)

	// Start the Bubble Tea program
	p := tea.NewProgram(m, tea.WithAltScreen())
	if _, err := p.Run(); err != nil {
		fmt.Printf("Error starting TUI: %v\n", err)
		os.Exit(1)
	}
}
