package ui

import (
	"fmt"
	"time"

	"github.com/robertsrff/perf-mode-mgr-tui/backend"

	tea "github.com/charmbracelet/bubbletea"
	"github.com/charmbracelet/lipgloss"
)

type tickMsg time.Time

type Model struct {
	client    *backend.APIClient
	cpuStats  *CPUResponse
	memStats  *MemResponse
	activeTab int
	tabs      []string
	err       error
	quitting  bool
}

type CPUResponse struct {
	Overall float64 `json:"overall"`
}

type MemResponse struct {
	MemTotal uint64 `json:"memTotal"`
	MemFree  uint64 `json:"memFree"`
}

func InitialModel(client *backend.APIClient) Model {
	return Model{
		client: client,
		tabs:   []string{"Dashboard", "Linux V7 Tools", "System Tuning"},
	}
}

func (m Model) Init() tea.Cmd {
	return tea.Batch(
		m.fetchStats(),
		tick(),
	)
}

func (m Model) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
	switch msg := msg.(type) {
	case tea.KeyMsg:
		switch msg.String() {
		case "q", "ctrl+c":
			m.quitting = true
			return m, tea.Quit
		case "tab", "right", "l":
			m.activeTab = (m.activeTab + 1) % len(m.tabs)
		case "shift+tab", "left", "h":
			m.activeTab = (m.activeTab - 1 + len(m.tabs)) % len(m.tabs)
		}
	case SystemStatsMsg:
		if msg.err != nil {
			m.err = msg.err
			m.cpuStats = nil
			m.memStats = nil
		} else {
			m.err = nil
			m.cpuStats = msg.cpu
			m.memStats = msg.mem
		}
		return m, nil
	case tickMsg:
		return m, tea.Batch(m.fetchStats(), tick())
	}
	return m, nil
}

type SystemStatsMsg struct {
	cpu *CPUResponse
	mem *MemResponse
	err error
}

func (m Model) View() string {
	// Styles
	docStyle := lipgloss.NewStyle().Padding(1, 2)
	headerStyle := lipgloss.NewStyle().
		Bold(true).
		Foreground(lipgloss.Color("#FAFAFA")).
		Background(lipgloss.Color("#7D56F4")).
		Padding(0, 1).
		MarginBottom(1)
	activeTabStyle := lipgloss.NewStyle().
		Border(lipgloss.NormalBorder(), true, true, false, true).
		BorderForeground(lipgloss.Color("#7D56F4")).
		Foreground(lipgloss.Color("#FAFAFA")).
		Padding(0, 1).
		Bold(true)
	inactiveTabStyle := lipgloss.NewStyle().
		Border(lipgloss.NormalBorder(), true, true, false, true).
		BorderForeground(lipgloss.Color("#444444")).
		Foreground(lipgloss.Color("#888888")).
		Padding(0, 1)
	windowStyle := lipgloss.NewStyle().
		Border(lipgloss.NormalBorder()).
		BorderForeground(lipgloss.Color("#7D56F4")).
		Padding(1, 2).
		Width(60)

	header := headerStyle.Render("⚡ Performance Mode Manager (IPC Frontend)")

	// Render Tabs
	var renderedTabs []string
	for i, t := range m.tabs {
		if i == m.activeTab {
			renderedTabs = append(renderedTabs, activeTabStyle.Render(t))
		} else {
			renderedTabs = append(renderedTabs, inactiveTabStyle.Render(t))
		}
	}
	row := lipgloss.JoinHorizontal(lipgloss.Top, renderedTabs...)

	// Render Content
	var content string
	if m.err != nil {
		errorStyle := lipgloss.NewStyle().Foreground(lipgloss.Color("#FF5555")).Bold(true)
		content = errorStyle.Render("Backend Disconnected") + fmt.Sprintf("\n\n%v\n\nAuto-retrying...", m.err)
	} else if m.cpuStats == nil || m.memStats == nil {
		content = lipgloss.NewStyle().Foreground(lipgloss.Color("#AAAAAA")).Render("Connecting to Go Backend IPC...\nLoading telemetry data...")
	} else {
		switch m.activeTab {
		case 0:
			cpu := fmt.Sprintf("CPU Usage: %.1f%%", m.cpuStats.Overall)
			totalMb := m.memStats.MemTotal / 1024 / 1024
			freeMb := m.memStats.MemFree / 1024 / 1024
			usedMb := totalMb - freeMb
			mem := fmt.Sprintf("RAM Usage: %d MB / %d MB", usedMb, totalMb)
			content = lipgloss.NewStyle().Bold(true).Render("Real-time Diagnostics") + fmt.Sprintf("\n\n%s\n%s", cpu, mem)
		case 1:
			content = lipgloss.NewStyle().Bold(true).Render("Linux V7 Tools (Developer Intelligence)") + "\n\n" +
				"• Build Parallelism Advisor\n" +
				"• Secret Environment Leak Detector\n" +
				"• Core Dump Analyzer\n\n" +
				lipgloss.NewStyle().Foreground(lipgloss.Color("#888888")).Render("(Fetch endpoints pending in UI...)")
		case 2:
			content = lipgloss.NewStyle().Bold(true).Render("System Tuning & Stability") + "\n\n" +
				"• Kernel Scheduler Presets\n" +
				"• Power Daemon Conflict Scanner\n" +
				"• OOM Killer Adjustments\n\n" +
				lipgloss.NewStyle().Foreground(lipgloss.Color("#888888")).Render("(Fetch endpoints pending in UI...)")
		}
	}

	window := windowStyle.Render(content)
	footer := lipgloss.NewStyle().Foreground(lipgloss.Color("#888888")).Render("\nPress (Tab) to switch tabs, (q) to quit.")

	return docStyle.Render(lipgloss.JoinVertical(lipgloss.Left, header, row, window, footer))
}

func (m Model) fetchStats() tea.Cmd {
	return func() tea.Msg {
		var cpuResp CPUResponse
		if err := m.client.Get("/telemetry/cpu", &cpuResp); err != nil {
			return SystemStatsMsg{err: err}
		}

		var memResp MemResponse
		if err := m.client.Get("/telemetry/memory", &memResp); err != nil {
			return SystemStatsMsg{err: err}
		}

		return SystemStatsMsg{
			cpu: &cpuResp,
			mem: &memResp,
		}
	}
}

func tick() tea.Cmd {
	return tea.Tick(time.Second*1, func(t time.Time) tea.Msg {
		return tickMsg(t)
	})
}
