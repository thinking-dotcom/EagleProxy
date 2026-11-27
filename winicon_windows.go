//go:build windows

package main

import "eagle/internal/winframe"

// applyBigWindowIcon gives the window the icon the taskbar button and Alt+Tab
// draw.
//
// The window framework loads the executable's icon for the window class but
// leaves the window's own big icon unset, so the taskbar button falls back to
// the generic application mark. This is the window's own chrome, and Wails
// exposes no option for it (see internal/winframe).
//
// It runs on its own goroutine (see main.go): the window may not exist yet
// when the startup hook fires, and the helper waits for it rather than
// failing on the first look.
func applyBigWindowIcon() {
	winframe.ApplyBigWindowIcon()
}
