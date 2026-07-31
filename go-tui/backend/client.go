package backend

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
)

type APIClient struct {
	BaseURL string
	client  *http.Client
}

func NewAPIClient(baseURL string) *APIClient {
	return &APIClient{
		BaseURL: baseURL,
		client:  &http.Client{},
	}
}

// Get performs a GET request and unmarshals the JSON response into v
func (c *APIClient) Get(path string, v interface{}) error {
	url := fmt.Sprintf("%s%s", c.BaseURL, path)
	resp, err := c.client.Get(url)
	if err != nil {
		return fmt.Errorf("failed to GET %s: %v", path, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("GET %s returned HTTP %d", path, resp.StatusCode)
	}

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return fmt.Errorf("failed to read response: %v", err)
	}

	if err := json.Unmarshal(body, v); err != nil {
		return fmt.Errorf("failed to unmarshal JSON: %v", err)
	}

	return nil
}

// Close is a no-op for HTTP client, but kept for interface compatibility if needed
func (c *APIClient) Close() {
	// No cleanup needed for standard HTTP client
}
