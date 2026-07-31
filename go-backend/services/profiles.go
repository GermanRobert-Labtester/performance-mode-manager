package services

// ProfileSettings defines the hardware tweaks applied for a profile
type ProfileSettings struct {
	CPUGovernor               string `json:"cpuGovernor,omitempty"`
	Turbo                     *bool  `json:"turbo,omitempty"`
	Swappiness                *int   `json:"swappiness,omitempty"`
	CPUFreqMax                string `json:"cpuFreqMax,omitempty"`
	DisableCStates            *bool  `json:"disableCStates,omitempty"`
	DisableEnergyState        *bool  `json:"disableEnergyState,omitempty"`
	ClearSystemCaches         *bool  `json:"clearSystemCaches,omitempty"`
	ClearUserCaches           *bool  `json:"clearUserCaches,omitempty"`
	KillBackgroundProcesses   *bool  `json:"killBackgroundProcesses,omitempty"`
	DisableNicPowerSave       *bool  `json:"disableNicPowerSave,omitempty"`
	SetIoSchedulerPerformance *bool  `json:"setIoSchedulerPerformance,omitempty"`
	VMDirtyRatio              *int   `json:"vmDirtyRatio,omitempty"`
	VMDirtyBackgroundRatio    *int   `json:"vmDirtyBackgroundRatio,omitempty"`
}

// PerformanceProfile represents a performance tuning profile
type PerformanceProfile struct {
	ID          string          `json:"id"`
	Name        string          `json:"name"`
	Icon        string          `json:"icon"`
	Description string          `json:"description"`
	Services    []string        `json:"services"`
	Processes   []string        `json:"processes"`
	Settings    ProfileSettings `json:"settings"`
	IsCustom    bool            `json:"isCustom,omitempty"`
}

// BoolPtr is a helper to get a pointer to a bool
func BoolPtr(b bool) *bool { return &b }

// IntPtr is a helper to get a pointer to an int
func IntPtr(i int) *int { return &i }

// GetCoreProfiles returns the predefined core profiles
func GetCoreProfiles() []PerformanceProfile {
	return []PerformanceProfile{
		{
			ID:          "balanced",
			Name:        "Balanced",
			Icon:        "⚖️",
			Description: "Normal system operation",
			Services:    []string{},
			Processes:   []string{},
			Settings: ProfileSettings{
				CPUGovernor: "schedutil",
				Turbo:       BoolPtr(true),
				Swappiness:  IntPtr(60),
				CPUFreqMax:  "max",
			},
		},
		{
			ID:          "power-saver",
			Name:        "Power Saver",
			Icon:        "🔋",
			Description: "Optimized for battery life",
			Services:    []string{"bluetooth", "cups", "avahi-daemon"},
			Processes:   []string{},
			Settings: ProfileSettings{
				CPUGovernor: "powersave",
				Turbo:       BoolPtr(false),
				Swappiness:  IntPtr(80),
				CPUFreqMax:  "max",
			},
		},
		{
			ID:          "performance",
			Name:        "Performance",
			Icon:        "🚀",
			Description: "Maximized gaming/rendering",
			Services:    []string{"bluetooth", "cups", "avahi-daemon"},
			Processes:   []string{},
			Settings: ProfileSettings{
				CPUGovernor: "performance",
				Turbo:       BoolPtr(true),
				Swappiness:  IntPtr(30),
				CPUFreqMax:  "max",
			},
		},
		{
			ID:          "extreme-power",
			Name:        "Extreme Power Saver",
			Icon:        "🔌",
			Description: "Maximum battery optimization",
			Services:    []string{"bluetooth", "cups", "avahi-daemon", "ModemManager", "irqbalance", "thermald", "switcheroo-control"},
			Processes:   []string{"firefox", "chrome", "evolution", "spotify"},
			Settings: ProfileSettings{
				CPUGovernor: "powersave",
				Turbo:       BoolPtr(false),
				Swappiness:  IntPtr(100),
				CPUFreqMax:  "1200MHz",
			},
		},
		{
			ID:          "extreme-performance",
			Name:        "Extreme Performance",
			Icon:        "🔥",
			Description: "Absolute maximum throughput",
			Services:    []string{"bluetooth", "cups", "avahi-daemon", "wpa_supplicant"},
			Processes:   []string{},
			Settings: ProfileSettings{
				CPUGovernor:               "performance",
				Turbo:                     BoolPtr(true),
				Swappiness:                IntPtr(10),
				CPUFreqMax:                "max",
				DisableCStates:            BoolPtr(true),
				DisableNicPowerSave:       BoolPtr(true),
				SetIoSchedulerPerformance: BoolPtr(true),
			},
		},
	}
}
