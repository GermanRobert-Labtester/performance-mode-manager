package api

import (
	"crypto/subtle"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

// mutationToken returns the shared secret for POST mutators.
// Empty means mutations are disabled (fail closed).
func mutationToken() string {
	return strings.TrimSpace(os.Getenv("PMM_API_TOKEN"))
}

func tokensEqual(provided, expected string) bool {
	a := []byte(provided)
	b := []byte(expected)
	if len(a) == 0 || len(a) != len(b) {
		return false
	}
	return subtle.ConstantTimeCompare(a, b) == 1
}

// RequireMutationToken gates all non-GET methods. Localhost alone is not
// enough on multi-user machines — callers must present PMM_API_TOKEN via
// the X-PMM-Token header only (query strings land in access logs / history).
// When the env var is unset, mutators return 503 rather than running open.
func RequireMutationToken() gin.HandlerFunc {
	return func(c *gin.Context) {
		method := c.Request.Method
		if method == http.MethodGet || method == http.MethodHead || method == http.MethodOptions {
			c.Next()
			return
		}

		expected := mutationToken()
		if expected == "" {
			c.AbortWithStatusJSON(http.StatusServiceUnavailable, gin.H{
				"error": "mutations disabled: set PMM_API_TOKEN before starting the backend",
			})
			return
		}

		provided := c.GetHeader("X-PMM-Token")
		if !tokensEqual(provided, expected) {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
			return
		}
		c.Next()
	}
}

// analysisRateLimiter is a simple per-IP token bucket for unauthenticated
// analysis POSTs (GO-01). Limits CPU burn on low-power hosts from unthrottled
// JSON body analysis without requiring a mutation token.
type analysisRateLimiter struct {
	mu      sync.Mutex
	hits    map[string][]time.Time
	window  time.Duration
	maxHits int
	maxKeys int
}

func newAnalysisRateLimiter(window time.Duration, maxHits, maxKeys int) *analysisRateLimiter {
	return &analysisRateLimiter{
		hits:    make(map[string][]time.Time),
		window:  window,
		maxHits: maxHits,
		maxKeys: maxKeys,
	}
}

func clientIP(c *gin.Context) string {
	// Prefer remote addr; X-Forwarded-For is not trusted for local-only API.
	ip, _, err := net.SplitHostPort(c.Request.RemoteAddr)
	if err != nil || ip == "" {
		return c.ClientIP()
	}
	return ip
}

// pruneHits returns timestamps strictly after cutoff, reusing times' backing array.
func pruneHits(times []time.Time, cutoff time.Time) []time.Time {
	kept := times[:0]
	for _, t := range times {
		if t.After(cutoff) {
			kept = append(kept, t)
		}
	}
	return kept
}

// gcStaleKeys drops expired entries when the map exceeds maxKeys.
// Caller must hold l.mu.
func (l *analysisRateLimiter) gcStaleKeys(cutoff time.Time) {
	if len(l.hits) <= l.maxKeys {
		return
	}
	for k, times := range l.hits {
		kept := pruneHits(times, cutoff)
		if len(kept) == 0 {
			delete(l.hits, k)
		} else {
			l.hits[k] = kept
		}
	}
}

func (l *analysisRateLimiter) allow(key string) bool {
	now := time.Now()
	cutoff := now.Add(-l.window)
	l.mu.Lock()
	defer l.mu.Unlock()

	l.gcStaleKeys(cutoff)

	kept := pruneHits(l.hits[key], cutoff)
	if len(kept) >= l.maxHits {
		l.hits[key] = kept
		return false
	}
	l.hits[key] = append(kept, now)
	return true
}

// sharedAnalysisLimiter: 30 analysis POSTs per IP per minute.
var sharedAnalysisLimiter = newAnalysisRateLimiter(time.Minute, 30, 4096)

// RateLimitAnalysis throttles unauthenticated analysis POST routes.
func RateLimitAnalysis() gin.HandlerFunc {
	return func(c *gin.Context) {
		if !sharedAnalysisLimiter.allow(clientIP(c)) {
			c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{
				"error": "rate limit exceeded for analysis endpoints",
			})
			return
		}
		c.Next()
	}
}
