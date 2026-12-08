package main

import (
	"encoding/json"
	"fmt"
	"strings"

	"eagle/internal/dnstest"
)

// DNSServerProbe is one server's verdict from the 测试 button on the 自定义 DNS page.
//
// Tag is what the card is keyed by, so the answer can be put back on the card it belongs
// to even when two servers share a name (the builder refuses those, but the page can hold
// an unsaved draft that has them).
type DNSServerProbe struct {
	Tag     string `json:"tag"`
	OK      bool   `json:"ok"`
	Ms      int64  `json:"ms"`
	Message string `json:"message,omitempty"`
}

// TestDNSServers asks every server in the reader's own DNS object to answer one question,
// and answers one verdict per server.
//
// This is the 测试 button's whole job: a server that is written down but cannot answer is
// the failure this page is prone to (a DoT server on port 53, an address typed with the
// port in the path, a host name that no longer resolves through the node), and none of it
// shows until the core is rebuilt and the machine has no names. The three types that have
// no upstream to ask — local, fakeip, and the ones this build cannot speak — are answered
// on the spot rather than sent through the probe.
func (a *App) TestDNSServers(object string) ([]DNSServerProbe, error) {
	if strings.TrimSpace(object) == "" {
		return nil, fmt.Errorf("自定义 DNS 为空")
	}
	var obj struct {
		Servers []map[string]interface{} `json:"servers"`
	}
	if err := json.Unmarshal([]byte(object), &obj); err != nil {
		return nil, fmt.Errorf("JSON 无法解析：%w", err)
	}

	out := make([]DNSServerProbe, len(obj.Servers))
	// index → address, split by the path the probe has to take: through the core (detour
	// proxy) or straight out of the machine.
	type job struct {
		index int
		addr  string
	}
	var viaProxy, direct []job

	for i, s := range obj.Servers {
		tag, _ := s["tag"].(string)
		typ, _ := s["type"].(string)
		typ = strings.ToLower(strings.TrimSpace(typ))
		if typ == "" {
			typ = "udp"
		}
		p := DNSServerProbe{Tag: tag}
		switch typ {
		case "fakeip":
			r4, _ := s["inet4_range"].(string)
			r6, _ := s["inet6_range"].(string)
			if strings.TrimSpace(r4) == "" && strings.TrimSpace(r6) == "" {
				p.Message = "没有填写网段"
			} else {
				p.OK = true
				p.Message = "由核心生成，无需上游"
			}
			out[i] = p
			continue
		case "local":
			p.OK = true
			p.Message = "使用系统解析器，无需测试"
			out[i] = p
			continue
		case "h3", "quic":
			p.Message = "该类型暂不支持测试"
			out[i] = p
			continue
		case "https", "tls", "udp", "tcp":
		default:
			p.Message = "未知类型"
			out[i] = p
			continue
		}

		addr, _ := s["server"].(string)
		addr = strings.TrimSpace(addr)
		if addr == "" {
			p.Message = "没有填写地址"
			out[i] = p
			continue
		}
		probeAddr, err := dnsProbeAddress(typ, addr, stringField(s, "path"))
		if err != nil {
			p.Message = err.Error()
			out[i] = p
			continue
		}
		p.Message = "等待测试"
		out[i] = p
		if strings.EqualFold(stringField(s, "detour"), "proxy") {
			viaProxy = append(viaProxy, job{index: i, addr: probeAddr})
		} else {
			direct = append(direct, job{index: i, addr: probeAddr})
		}
	}

	apply := func(jobs []job, results []dnstest.Result) {
		for k, j := range jobs {
			p := out[j.index]
			if k < len(results) {
				if results[k].Err != "" {
					p.OK = false
					p.Message = results[k].Err
				} else {
					p.OK = true
					p.Ms = results[k].Ms
					p.Message = fmt.Sprintf("%d ms", results[k].Ms)
				}
			}
			out[j.index] = p
		}
	}

	if len(direct) > 0 {
		addrs := make([]string, len(direct))
		for k, j := range direct {
			addrs[k] = j.addr
		}
		results, err := a.TestDNS(addrs, false)
		if err != nil {
			for _, j := range direct {
				p := out[j.index]
				p.OK = false
				p.Message = err.Error()
				out[j.index] = p
			}
		} else {
			apply(direct, results)
		}
	}
	if len(viaProxy) > 0 {
		addrs := make([]string, len(viaProxy))
		for k, j := range viaProxy {
			addrs[k] = j.addr
		}
		results, err := a.TestDNS(addrs, true)
		if err != nil {
			// No node, no path over the tunnel: that is the answer, not a silent skip.
			for _, j := range viaProxy {
				p := out[j.index]
				p.OK = false
				p.Message = err.Error()
				out[j.index] = p
			}
		} else {
			apply(viaProxy, results)
		}
	}
	return out, nil
}

// dnsProbeAddress turns one server object into the address the shared prober reads
// (see dnsx.Parse): a scheme, a host with its port, and a path for DoH.
func dnsProbeAddress(typ, addr, path string) (string, error) {
	host, port := addr, ""
	switch {
	case strings.HasPrefix(addr, "["):
		// [v6] or [v6]:port
		end := strings.IndexByte(addr, ']')
		if end < 0 {
			return "", fmt.Errorf("IPv6 地址缺少右方括号")
		}
		host = addr[:end+1]
		if rest := addr[end+1:]; strings.HasPrefix(rest, ":") {
			port = rest[1:]
		}
	case strings.Count(addr, ":") == 1:
		i := strings.IndexByte(addr, ':')
		host, port = addr[:i], addr[i+1:]
	}
	if strings.TrimSpace(host) == "" {
		return "", fmt.Errorf("地址为空")
	}
	if port == "" {
		switch typ {
		case "https":
			port = "443"
		case "tls":
			port = "853"
		default:
			port = "53"
		}
	}
	hostPort := host + ":" + port
	if typ == "https" {
		p := strings.TrimSpace(path)
		if p == "" {
			p = "/dns-query"
		}
		if !strings.HasPrefix(p, "/") {
			p = "/" + p
		}
		return "https://" + hostPort + p, nil
	}
	return typ + "://" + hostPort, nil
}

// stringField reads a string field off a decoded JSON object.
func stringField(m map[string]interface{}, key string) string {
	if v, ok := m[key].(string); ok {
		return v
	}
	return ""
}
