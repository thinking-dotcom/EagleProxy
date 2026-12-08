package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"eagle/internal/clash"
)

// The traffic statistics: the bytes that left this machine, hour by hour, split
// by the route they took — straight out ("direct") or through a node ("proxy").
//
// The split is read off the live connection list rather than guessed. Every
// connection carries its own counters and the chain of outbounds it went
// through, so a connection whose chain names only the core's own direct
// outbounds went straight out, and everything else went through a node. The
// counters are per connection and cumulative, so the traffic of one poll is
// the difference against the previous poll's reading.
//
// The history is kept on disk beside the rest of the app's state, so the chart
// still has yesterday's morning in it after a restart.

const (
	// trafficStatsFile is the file the hours are kept in, under the data
	// directory.
	trafficStatsFile = "traffic-stats.json"
	// trafficStatsDays is how many days of history are kept. A week is what
	// the chart can show at once; older hours are dropped.
	trafficStatsDays = 7
	// trafficStatsSaveEvery is the shortest gap between two writes of the file.
	// The file is a convenience — the hours are also in memory — so it is
	// written on a timer rather than on every poll.
	trafficStatsSaveEvery = 30 * time.Second
	// trafficStatsHourLayout is the key an hour is filed under: the local time,
	// to the hour ("2006-01-02T15"). The front-end builds the same key, so
	// the two sides agree on what "the hour of 14:00" is.
	trafficStatsHourLayout = "2006-01-02T15"
)

// TrafficHour is one hour of traffic, in bytes.
type TrafficHour struct {
	Hour   string `json:"hour"`
	Direct int64  `json:"direct"`
	Proxy  int64  `json:"proxy"`
}

// connCounters is one connection's own counters as of a poll.
type connCounters struct {
	up   int64
	down int64
}

// trafficStats holds the hours and the per-connection baseline the deltas are
// taken against.
type trafficStats struct {
	mu sync.Mutex
	// hours is filed under the hour key (see trafficStatsHourLayout).
	hours map[string]*TrafficHour
	// seen is the last reading of every live connection, by connection id.
	seen map[string]connCounters
	// primed says the baseline has been taken once. The first poll only
	// takes the baseline: the connections it finds have been moving bytes
	// since before this app was watching, and counting those would put a
	// spike on the first hour of every session.
	primed bool
	// path is where the file lives; it follows the data directory.
	path string
	// dirty says something has not been written yet.
	dirty bool
	// saving says a write is in flight. The write is spawned from record, which
	// runs every second: without this a disk that keeps refusing the write (or a
	// path that is not there) turned one poll a second into one queued full
	// serialisation a second.
	saving bool
	// lastSave is when the file was last written, or last attempted.
	lastSave time.Time
}

// newTrafficStats reads the hours that are already on disk, if any.
func newTrafficStats(dir string) *trafficStats {
	s := &trafficStats{
		hours: map[string]*TrafficHour{},
		seen:  map[string]connCounters{},
	}
	s.setPath(dir)
	return s
}

// setPath points the store at a data directory and reads what is there. The
// directory can move under the app (see SetDataDir), and the hours belong to
// the data they were measured in.
func (s *trafficStats) setPath(dir string) {
	if s == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if dir == "" {
		s.path = ""
		return
	}
	s.path = filepath.Join(dir, trafficStatsFile)
	s.hours = map[string]*TrafficHour{}
	s.load()
}

// load reads the file. A file that is not there is an ordinary first run; a
// file that will not parse is left alone and the hours start empty — the
// chart is a reading of the traffic, not the traffic itself, and a torn file
// must not cost the reader their history file.
func (s *trafficStats) load() {
	if s.path == "" {
		return
	}
	data, err := os.ReadFile(s.path)
	if err != nil {
		return
	}
	var hours []TrafficHour
	if json.Unmarshal(data, &hours) != nil {
		// Something is wrong with the file, and starting with an empty map means the
		// next save would replace it — the history would be gone for good, which is
		// the opposite of what this comment block promises. Keep the bytes under a
		// name that says what they are; the chart starts empty either way.
		_ = os.Rename(s.path, fmt.Sprintf("%s.corrupt-%d", s.path, time.Now().Unix()))
		return
	}
	for i := range hours {
		h := hours[i]
		if h.Hour == "" {
			continue
		}
		s.hours[h.Hour] = &h
	}
	s.prune(time.Now())
}

// save writes the hours through a sibling and a rename, the way every other
// state file in this project is written: a bare write is a truncate followed
// by a write, and a file cut in half loses the whole history.
func (s *trafficStats) save() {
	if s == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	defer func() { s.saving = false }()
	if s.path == "" || !s.dirty {
		return
	}
	// The attempt is this interval's turn whether or not it lands: a disk that
	// keeps refusing must not turn one poll a second into one write a second.
	s.lastSave = time.Now()
	hours := make([]TrafficHour, 0, len(s.hours))
	for _, h := range s.hours {
		hours = append(hours, *h)
	}
	sort.Slice(hours, func(i, j int) bool { return hours[i].Hour < hours[j].Hour })
	data, err := json.Marshal(hours)
	if err != nil {
		return
	}
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		_ = os.Remove(tmp)
		return
	}
	if err := os.Rename(tmp, s.path); err != nil {
		_ = os.Remove(tmp)
		return
	}
	s.dirty = false
}

// prune drops the hours that fell out of the window.
func (s *trafficStats) prune(now time.Time) {
	cutoff := now.AddDate(0, 0, -trafficStatsDays).Format(trafficStatsHourLayout)
	for k := range s.hours {
		if k < cutoff {
			delete(s.hours, k)
		}
	}
}

// record adds one poll's traffic to the hour it happened in.
//
// The bytes are the difference against the previous poll's reading of the same
// connection. A connection that is new since the last poll is counted whole:
// its counters are what it has moved since it opened, and it opened inside the
// window.
func (s *trafficStats) record(conns []clash.Connection) {
	if s == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	key := now.Format(trafficStatsHourLayout)
	seen := make(map[string]connCounters, len(conns))
	var direct, proxy int64
	for _, c := range conns {
		cur := connCounters{up: c.Upload, down: c.Download}
		prev, known := s.seen[c.ID]
		seen[c.ID] = cur
		if !s.primed {
			continue // the first poll only takes the baseline
		}
		var up, down int64
		switch {
		case !known:
			// New since the last poll: everything it has moved happened in
			// this window.
			up, down = cur.up, cur.down
		case cur.up >= prev.up && cur.down >= prev.down:
			up, down = cur.up-prev.up, cur.down-prev.down
		default:
			// The counters went backwards: the core restarted and the id was
			// handed out again. What is on the counter now is the traffic
			// since that restart, and it is counted whole.
			up, down = cur.up, cur.down
		}
		if up+down <= 0 {
			continue
		}
		if directChain(c.Chains) {
			direct += up + down
		} else {
			proxy += up + down
		}
	}
	s.seen = seen
	s.primed = true
	if direct == 0 && proxy == 0 {
		return
	}
	h := s.hours[key]
	if h == nil {
		h = &TrafficHour{Hour: key}
		s.hours[key] = h
	}
	h.Direct += direct
	h.Proxy += proxy
	s.dirty = true
	s.prune(now)
	// The file is written on a timer, not on every poll: an hour's worth of
	// traffic is the same number whether it reached the disk now or in half
	// a minute.
	if !s.saving && time.Since(s.lastSave) >= trafficStatsSaveEvery {
		s.saving = true
		go s.save()
	}
}

// directChain reports whether a connection went straight out.
//
// The chain is the list of outbounds the connection passed through. This app's
// config names its own direct outbounds "direct" and "bypass" (see
// configbuilder); anything else in the chain is a node, so the connection went
// through a proxy. A connection with no chain at all is counted as direct:
// there is nothing in it that says otherwise.
func directChain(chains []string) bool {
	if len(chains) == 0 {
		return true
	}
	for _, c := range chains {
		switch strings.ToLower(c) {
		case "direct", "bypass":
		default:
			return false
		}
	}
	return true
}

// list returns the hours, oldest first.
func (s *trafficStats) list() []TrafficHour {
	if s == nil {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	hours := make([]TrafficHour, 0, len(s.hours))
	for _, h := range s.hours {
		hours = append(hours, *h)
	}
	sort.Slice(hours, func(i, j int) bool { return hours[i].Hour < hours[j].Hour })
	return hours
}

// GetTrafficStats returns the traffic by hour as a JSON string: the hours
// themselves, oldest first.
//
// A string rather than a struct because the front-end only reads the numbers
// and builds its own hours out of them (see TrafficStats.vue), and a JSON
// string keeps the shape of this answer out of the generated bindings.
func (a *App) GetTrafficStats() string {
	hours := a.stats.list()
	if hours == nil {
		hours = []TrafficHour{}
	}
	data, err := json.Marshal(hours)
	if err != nil {
		return "[]"
	}
	return string(data)
}
