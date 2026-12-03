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

// reapplyWindowIcon re-sends the window icon after the window has been shown
// again (from the tray, or by a second launch). Hiding to the tray takes the
// taskbar button away, and the one that comes back reads the icon as it is
// announced — a window that still carries the right icon is not enough, which
// is the empty square the button wore until it was told again.
func reapplyWindowIcon() {
	go winframe.ApplyBigWindowIcon()
}
