package main

import (
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// The background image lives in a "bg_img" folder beside the executable instead of
// the browser's localStorage: it survives a cleared cache and travels with a copied
// program folder. The frontend keeps only a 1920 thumbnail in localStorage, for the
// window's first frame (see frontend/src/lib/appbg.ts).

// appBgMaxBytes guards the base64 decode. The frontend keeps the original file, so
// the ceiling is generous: a 64 MB image is a big photo, not a bug.
const appBgMaxBytes = 64 << 20

var appBgNames = []string{"bg.jpg", "bg.jpeg", "bg.png", "bg.webp", "bg.gif"}

func appBgDir() string { return filepath.Join(execDir(), "bg_img") }

// appBgFile returns the background file in bg_img — one of the names the app writes,
// or any image the reader dropped in by hand.
func appBgFile() string {
	dir := appBgDir()
	for _, name := range appBgNames {
		p := filepath.Join(dir, name)
		if st, err := os.Stat(p); err == nil && !st.IsDir() {
			return p
		}
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return ""
	}
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		switch strings.ToLower(filepath.Ext(e.Name())) {
		case ".jpg", ".jpeg", ".png", ".webp", ".gif":
			return filepath.Join(dir, e.Name())
		}
	}
	return ""
}

func mimeOfPath(p string) string {
	switch strings.ToLower(filepath.Ext(p)) {
	case ".png":
		return "image/png"
	case ".webp":
		return "image/webp"
	case ".gif":
		return "image/gif"
	}
	return "image/jpeg"
}

// LoadAppBg answers the saved background as a data URL — the form the frontend
// paints directly. An empty string means no background was ever chosen.
func (a *App) LoadAppBg() string {
	p := appBgFile()
	if p == "" {
		return ""
	}
	data, err := os.ReadFile(p)
	if err != nil || len(data) == 0 {
		return ""
	}
	return "data:" + mimeOfPath(p) + ";base64," + base64.StdEncoding.EncodeToString(data)
}

// SaveAppBg writes the data URL the frontend produced into bg_img. The image keeps
// its format's extension; the other names are removed so appBgFile has one answer.
func (a *App) SaveAppBg(dataURL string) error {
	comma := strings.Index(dataURL, ",")
	if comma < 0 || !strings.HasPrefix(dataURL, "data:image/") {
		return fmt.Errorf("background: not an image data URL")
	}
	head := dataURL[:comma]
	raw, err := base64.StdEncoding.DecodeString(dataURL[comma+1:])
	if err != nil {
		return fmt.Errorf("background: %w", err)
	}
	if len(raw) == 0 || len(raw) > appBgMaxBytes {
		return fmt.Errorf("background: image is %d bytes", len(raw))
	}
	ext := ".jpg"
	switch {
	case strings.Contains(head, "image/png"):
		ext = ".png"
	case strings.Contains(head, "image/webp"):
		ext = ".webp"
	case strings.Contains(head, "image/gif"):
		ext = ".gif"
	}
	dir := appBgDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	// Write beside the target first, so a failure halfway through does not leave a
	// truncated background behind; the names of an earlier background go only once
	// the new one is in place, so a rename that fails leaves the old picture where
	// it was instead of no picture at all.
	target := filepath.Join(dir, "bg"+ext)
	tmp := target + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o644); err != nil {
		return err
	}
	if err := os.Rename(tmp, target); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	for _, name := range appBgNames {
		if p := filepath.Join(dir, name); p != target {
			_ = os.Remove(p)
		}
	}
	return nil
}

// ClearAppBg removes the background file, if any.
func (a *App) ClearAppBg() error {
	p := appBgFile()
	if p == "" {
		return nil
	}
	return os.Remove(p)
}
