package services

import (
	"strings"
	"testing"
)

func TestValidateStorageQueryPath(t *testing.T) {
	cases := []struct {
		in  string
		ok  bool
		out string
	}{
		{"", true, "/"},
		{"/", true, "/"},
		{"/home", true, "/home"},
		{"relative", false, ""},
		{"/tmp/../etc", false, ""},
		{"/tmp/foo/../bar", false, ""},
		{"/tmp//x", false, ""},
		{"/tmp/\x00x", false, ""},
	}
	for _, tc := range cases {
		got, err := validateStorageQueryPath(tc.in)
		if tc.ok {
			if err != nil {
				t.Errorf("validateStorageQueryPath(%q) unexpected err: %v", tc.in, err)
				continue
			}
			if got != tc.out {
				t.Errorf("validateStorageQueryPath(%q) = %q, want %q", tc.in, got, tc.out)
			}
		} else if err == nil {
			t.Errorf("validateStorageQueryPath(%q) expected error, got %q", tc.in, got)
		}
	}
}

func TestAssertUserCgroupPath(t *testing.T) {
	uid := 1000
	base := userCgroupBase(uid)
	okPath := base + "/pmm-limit-42"
	got, err := assertUserCgroupPath(okPath, uid)
	if err != nil || got != okPath {
		t.Fatalf("expected allow for %q: got %q err %v", okPath, got, err)
	}
	if _, err := assertUserCgroupPath("/sys/fs/cgroup/system.slice/evil", uid); err == nil {
		t.Fatal("system.slice path must be refused")
	}
	if _, err := assertUserCgroupPath(base+"/../system.slice/x", uid); err == nil {
		t.Fatal("traversal path must be refused")
	}
}

func TestSanitizePrivilegedContent(t *testing.T) {
	in := "hello\r\nworld\x00!\r"
	got := sanitizePrivilegedContent(in)
	if strings.Contains(got, "\r") || strings.Contains(got, "\x00") {
		t.Fatalf("sanitize left control chars: %q", got)
	}
	if got != "hello\nworld!\n" {
		t.Fatalf("got %q", got)
	}
}

func TestIsSafeSystemWritePathRoots(t *testing.T) {
	cases := []struct {
		path string
		ok   bool
	}{
		{"/proc/sys/vm/swappiness", true},
		{"/sys/class/thermal/thermal_zone0/temp", true},
		{"/etc/sysctl.d/99-pmm.conf", true},
		{"/tmp/evil", false},
		{"/proc/self/mem", false},
		{"/proc/1/environ", false},
		// M-05: OOM adj for numeric PID only
		{"/proc/1234/oom_score_adj", true},
		{"/proc/1/oom_score_adj", true},
		{"/proc/0/oom_score_adj", false},
		{"/proc/abc/oom_score_adj", false},
		{"/proc/1234/oom_score", false},
		{"/proc/1234/../1/oom_score_adj", false},
		{"", false},
	}
	for _, tc := range cases {
		got := isSafeSystemWritePath(tc.path)
		if got != tc.ok {
			t.Errorf("isSafeSystemWritePath(%q) = %v, want %v", tc.path, got, tc.ok)
		}
	}
}

func TestSetOomScoreAdjRejectsBadPid(t *testing.T) {
	if err := SetOomScoreAdj(0, 100); err == nil {
		t.Fatal("expected error for pid 0")
	}
	if err := SetOomScoreAdj(1, 100); err == nil {
		t.Fatal("expected error for pid 1")
	}
	if err := SetOomScoreAdj(42, 2000); err == nil {
		t.Fatal("expected error for adj out of range")
	}
	// Path for a valid-looking call must pass the write-root gate (M-05).
	// Do not call WritePrivilegedFile (would hang on pkexec in CI).
	if !isSafeSystemWritePath("/proc/4242/oom_score_adj") {
		t.Fatal("oom_score_adj path must be allowlisted")
	}
}

func TestValidateServiceNameAndProtected(t *testing.T) {
	if err := ValidateServiceName("cups.service"); err != nil {
		t.Fatalf("cups should be valid: %v", err)
	}
	if err := ValidateServiceName("evil;rm"); err == nil {
		t.Fatal("injection name should fail")
	}
	if !isProtectedSystemdUnit("systemd-logind.service") {
		t.Fatal("systemd-logind must be protected")
	}
	if !isProtectedSystemdUnit("sshd.service") {
		t.Fatal("sshd must be protected")
	}
	if isProtectedSystemdUnit("cups.service") {
		t.Fatal("cups should not be protected")
	}
	// ManageSystemdService refuses protected units before pkexec.
	if _, err := ManageSystemdService("mask", "systemd-logind.service"); err == nil {
		t.Fatal("masking systemd-logind must be refused")
	}
	if _, err := ManageSystemdService("stop", "sshd.service"); err == nil {
		t.Fatal("stopping sshd must be refused")
	}
	if _, err := ManageSystemdService("bogus", "cups.service"); err == nil {
		t.Fatal("invalid action must be refused")
	}
}
