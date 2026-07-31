package services

import (
	"fmt"
	"strconv"
)

func validateNice(niceVal int) error {
	if niceVal < -20 || niceVal > 19 {
		return fmt.Errorf("nice value must be between -20 and 19")
	}
	return nil
}

func runRenice(pid, niceVal int) error {
	// renice -n <val> -p <pid>
	if _, err := RunPrivileged("renice", "-n", strconv.Itoa(niceVal), "-p", strconv.Itoa(pid)); err != nil {
		return fmt.Errorf("renice failed: %v", err)
	}
	return nil
}

func buildIoniceArgs(pid, class int, ioPriority *int) ([]string, error) {
	if class < 1 || class > 3 {
		return nil, fmt.Errorf("io class must be between 1 and 3")
	}
	args := []string{"-c", strconv.Itoa(class)}

	// Class 1 and 2 accept a priority from 0 to 7.
	classAcceptsPriority := class == 1 || class == 2
	if classAcceptsPriority && ioPriority != nil {
		pri := *ioPriority
		if pri < 0 || pri > 7 {
			return nil, fmt.Errorf("io priority must be between 0 and 7 for class %d", class)
		}
		args = append(args, "-n", strconv.Itoa(pri))
	}
	return append(args, "-p", strconv.Itoa(pid)), nil
}

func runIonice(args []string) error {
	// ionice -c <class> [-n <pri>] -p <pid>
	if _, err := RunPrivileged("ionice", args...); err != nil {
		return fmt.Errorf("ionice failed: %v", err)
	}
	return nil
}

// SetProcessPriority applies CPU scheduling priority (nice) and I/O scheduling priority (ionice).
// Nice values: -20 (highest) to 19 (lowest).
// Ionice classes: 1 (Realtime), 2 (Best-effort), 3 (Idle).
func SetProcessPriority(pid int, niceVal *int, ioClass *int, ioPriority *int) error {
	if pid <= 1 {
		return fmt.Errorf("invalid PID")
	}

	var errs []error

	if niceVal != nil {
		if err := validateNice(*niceVal); err != nil {
			return err
		}
		if err := runRenice(pid, *niceVal); err != nil {
			errs = append(errs, err)
		}
	}

	if ioClass != nil {
		args, err := buildIoniceArgs(pid, *ioClass, ioPriority)
		if err != nil {
			return err
		}
		if err := runIonice(args); err != nil {
			errs = append(errs, err)
		}
	}

	if len(errs) > 0 {
		return fmt.Errorf("priority errors: %v", errs)
	}
	return nil
}
