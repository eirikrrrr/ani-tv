//! Cast to smart TVs over DLNA / UPnP AV.
//!
//! - Discovery: an SSDP M-SEARCH on the local network for media renderers,
//!   then each one's device description (name, AVTransport and
//!   RenderingControl control URLs).
//! - Control: SOAP calls to AVTransport (set the URL, play, pause, seek,
//!   stop, position) and RenderingControl (volume).
//!
//! The TV fetches the video itself from the app's LAN server
//! (`torrent::Engine::lan_url`), so most TVs play MKV/HEVC as they are.

use std::collections::HashSet;
use std::net::{IpAddr, SocketAddr};
use std::time::Duration;

use serde::Serialize;

const SSDP_ADDR: &str = "239.255.255.250:1900";
const AV_TRANSPORT: &str = "urn:schemas-upnp-org:service:AVTransport:1";
const RENDERING: &str = "urn:schemas-upnp-org:service:RenderingControl:1";
const SEARCH_TARGETS: &[&str] = &["urn:schemas-upnp-org:device:MediaRenderer:1", AV_TRANSPORT];

/// A TV (or any media renderer) found on the network.
#[derive(Debug, Clone, Serialize, serde::Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Renderer {
    /// UDN (stable id of the device)
    pub id: String,
    pub name: String,
    pub manufacturer: Option<String>,
    pub model: Option<String>,
    /// the device's IP: the LAN server is announced on the interface that reaches it
    pub ip: String,
    pub av_transport: String,
    pub rendering: Option<String>,
}

/// Where a renderer is: position and length in seconds, and its state
/// ("PLAYING", "PAUSED_PLAYBACK", "STOPPED", "TRANSITIONING", "NO_MEDIA_PRESENT").
#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CastStatus {
    pub state: String,
    pub position: Option<f64>,
    pub duration: Option<f64>,
    pub volume: Option<u32>,
}

fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(8))
        .user_agent(concat!("AnimeTV/", env!("CARGO_PKG_VERSION"), " UPnP/1.0 DLNADOC/1.50"))
        .build()
        .expect("http client")
}

/// Looks for renderers for `wait` and describes each one found.
pub async fn discover(wait: Duration) -> anyhow::Result<Vec<Renderer>> {
    let sock = tokio::net::UdpSocket::bind("0.0.0.0:0").await?;
    let _ = sock.set_multicast_ttl_v4(2);
    let target: SocketAddr = SSDP_ADDR.parse()?;
    for round in 0..2 {
        for st in SEARCH_TARGETS {
            let msg = format!(
                "M-SEARCH * HTTP/1.1\r\nHOST: {SSDP_ADDR}\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: {st}\r\nUSER-AGENT: AnimeTV/1 UPnP/1.1\r\n\r\n"
            );
            sock.send_to(msg.as_bytes(), target).await?;
        }
        if round == 0 {
            tokio::time::sleep(Duration::from_millis(300)).await;
        }
    }
    let mut locations: Vec<String> = Vec::new();
    let deadline = tokio::time::Instant::now() + wait;
    let mut buf = vec![0u8; 4096];
    loop {
        let left = deadline.saturating_duration_since(tokio::time::Instant::now());
        if left.is_zero() {
            break;
        }
        match tokio::time::timeout(left, sock.recv_from(&mut buf)).await {
            Ok(Ok((n, _))) => {
                if let Some(loc) = header(&String::from_utf8_lossy(&buf[..n]), "location") {
                    if !locations.contains(&loc) {
                        locations.push(loc);
                    }
                }
            }
            _ => break,
        }
    }
    let http = client();
    let described = futures::future::join_all(locations.iter().map(|l| describe(&http, l))).await;
    let mut seen = HashSet::new();
    Ok(described
        .into_iter()
        .filter_map(|r| r.ok().flatten())
        .filter(|r| seen.insert(r.id.clone()))
        .collect())
}

/// A header of an SSDP response (case-insensitive name).
fn header(msg: &str, name: &str) -> Option<String> {
    msg.lines().find_map(|l| {
        let (k, v) = l.split_once(':')?;
        k.trim().eq_ignore_ascii_case(name).then(|| v.trim().to_string())
    })
}

async fn describe(http: &reqwest::Client, location: &str) -> anyhow::Result<Option<Renderer>> {
    let xml = http.get(location).send().await?.error_for_status()?.text().await?;
    parse_description(&xml, location)
}

/// The renderer in a device description (the root device or an embedded one).
pub fn parse_description(xml: &str, location: &str) -> anyhow::Result<Option<Renderer>> {
    let doc = roxmltree::Document::parse(xml)?;
    let base = doc
        .descendants()
        .find(|n| n.has_tag_name("URLBase"))
        .and_then(|n| n.text())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(location);
    let base = url::Url::parse(base).or_else(|_| url::Url::parse(location))?;
    let ip = base.host_str().unwrap_or_default().to_string();
    let child_text = |n: roxmltree::Node, tag: &str| {
        n.children().find(|c| c.has_tag_name(tag)).and_then(|c| c.text()).map(|s| s.trim().to_string())
    };
    for dev in doc.descendants().filter(|n| n.has_tag_name("device")) {
        let services = dev.children().find(|c| c.has_tag_name("serviceList"));
        let Some(services) = services else { continue };
        let mut av = None;
        let mut rc = None;
        for s in services.children().filter(|c| c.has_tag_name("service")) {
            let ty = child_text(s, "serviceType").unwrap_or_default();
            let Some(ctl) = child_text(s, "controlURL") else { continue };
            let Ok(abs) = base.join(&ctl) else { continue };
            if ty.starts_with("urn:schemas-upnp-org:service:AVTransport:") {
                av = Some(abs.to_string());
            } else if ty.starts_with("urn:schemas-upnp-org:service:RenderingControl:") {
                rc = Some(abs.to_string());
            }
        }
        let Some(av) = av else { continue };
        let name = child_text(dev, "friendlyName").unwrap_or_else(|| ip.clone());
        return Ok(Some(Renderer {
            id: child_text(dev, "UDN").unwrap_or_else(|| location.to_string()),
            name,
            manufacturer: child_text(dev, "manufacturer"),
            model: child_text(dev, "modelName"),
            ip: ip.clone(),
            av_transport: av,
            rendering: rc,
        }));
    }
    Ok(None)
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&apos;")
}

/// One SOAP action; returns the response body.
async fn soap(url: &str, service: &str, action: &str, args: &[(&str, String)]) -> anyhow::Result<String> {
    let inner: String = args.iter().map(|(k, v)| format!("<{k}>{}</{k}>", esc(v))).collect();
    let body = format!(
        r#"<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:{action} xmlns:u="{service}">{inner}</u:{action}></s:Body></s:Envelope>"#
    );
    let r = client()
        .post(url)
        .header("Content-Type", r#"text/xml; charset="utf-8""#)
        .header("SOAPAction", format!("\"{service}#{action}\""))
        .body(body)
        .send()
        .await
        .map_err(|e| anyhow::anyhow!("la TV no responde: {e}"))?;
    let status = r.status();
    let text = r.text().await.unwrap_or_default();
    if !status.is_success() {
        let detail = xml_value(&text, "errorDescription").unwrap_or_else(|| status.to_string());
        anyhow::bail!("la TV rechazó «{action}»: {detail}");
    }
    Ok(text)
}

/// Text of the first element named `tag` (any namespace).
fn xml_value(xml: &str, tag: &str) -> Option<String> {
    let doc = roxmltree::Document::parse(xml).ok()?;
    doc.descendants().find(|n| n.tag_name().name() == tag).and_then(|n| n.text()).map(|s| s.trim().to_string())
}

/// "01:02:03(.5)" → seconds.
pub fn parse_hms(s: &str) -> Option<f64> {
    let mut parts = s.trim().split(':').rev();
    let sec: f64 = parts.next()?.parse().ok()?;
    let min: f64 = parts.next().map(|p| p.parse().ok()).unwrap_or(Some(0.0))?;
    let hour: f64 = parts.next().map(|p| p.parse().ok()).unwrap_or(Some(0.0))?;
    Some(hour * 3600.0 + min * 60.0 + sec)
}

pub fn fmt_hms(secs: f64) -> String {
    let s = secs.max(0.0) as u64;
    format!("{:02}:{:02}:{:02}", s / 3600, (s / 60) % 60, s % 60)
}

fn mime_of(name: &str) -> &'static str {
    match name.rsplit('.').next().map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("mkv") => "video/x-matroska",
        Some("mp4" | "m4v") => "video/mp4",
        Some("webm") => "video/webm",
        Some("avi") => "video/x-msvideo",
        Some("ts") => "video/mp2t",
        _ => "video/mpeg",
    }
}

/// DIDL-Lite description of the video (title + resource): many TVs refuse
/// a URL without it.
fn didl(url: &str, title: &str, file_name: &str, size: Option<u64>) -> String {
    let mime = mime_of(file_name);
    let size = size.map(|s| format!(r#" size="{s}""#)).unwrap_or_default();
    format!(
        r#"<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="0" parentID="-1" restricted="1"><dc:title>{}</dc:title><upnp:class>object.item.videoItem</upnp:class><res protocolInfo="http-get:*:{mime}:DLNA.ORG_OP=01;DLNA.ORG_CI=0;DLNA.ORG_FLAGS=01700000000000000000000000000000"{size}>{}</res></item></DIDL-Lite>"#,
        esc(title),
        esc(url)
    )
}

const I0: (&str, &str) = ("InstanceID", "0");
fn i0() -> (&'static str, String) {
    (I0.0, I0.1.to_string())
}

/// Loads `url` on the TV and starts it (from `start` seconds if given).
pub async fn play(r: &Renderer, url: &str, title: &str, file_name: &str, size: Option<u64>, start: Option<f64>) -> anyhow::Result<()> {
    // some TVs refuse a new URL while something plays
    let _ = soap(&r.av_transport, AV_TRANSPORT, "Stop", &[i0()]).await;
    soap(
        &r.av_transport,
        AV_TRANSPORT,
        "SetAVTransportURI",
        &[i0(), ("CurrentURI", url.to_string()), ("CurrentURIMetaData", didl(url, title, file_name, size))],
    )
    .await?;
    soap(&r.av_transport, AV_TRANSPORT, "Play", &[i0(), ("Speed", "1".into())]).await?;
    if let Some(t) = start.filter(|t| *t > 1.0) {
        // the TV must be playing before it accepts a seek
        for _ in 0..20 {
            tokio::time::sleep(Duration::from_millis(500)).await;
            if status(r).await.map(|s| s.state == "PLAYING").unwrap_or(false) {
                break;
            }
        }
        let _ = seek(r, t).await;
    }
    Ok(())
}

pub async fn pause(r: &Renderer) -> anyhow::Result<()> {
    soap(&r.av_transport, AV_TRANSPORT, "Pause", &[i0()]).await.map(|_| ())
}

pub async fn resume(r: &Renderer) -> anyhow::Result<()> {
    soap(&r.av_transport, AV_TRANSPORT, "Play", &[i0(), ("Speed", "1".into())]).await.map(|_| ())
}

pub async fn stop(r: &Renderer) -> anyhow::Result<()> {
    soap(&r.av_transport, AV_TRANSPORT, "Stop", &[i0()]).await.map(|_| ())
}

pub async fn seek(r: &Renderer, secs: f64) -> anyhow::Result<()> {
    soap(&r.av_transport, AV_TRANSPORT, "Seek", &[i0(), ("Unit", "REL_TIME".into()), ("Target", fmt_hms(secs))])
        .await
        .map(|_| ())
}

pub async fn set_volume(r: &Renderer, volume: u32) -> anyhow::Result<()> {
    let Some(rc) = &r.rendering else { anyhow::bail!("esta TV no permite cambiar el volumen desde la app") };
    soap(rc, RENDERING, "SetVolume", &[i0(), ("Channel", "Master".into()), ("DesiredVolume", volume.min(100).to_string())])
        .await
        .map(|_| ())
}

pub async fn status(r: &Renderer) -> anyhow::Result<CastStatus> {
    let t = soap(&r.av_transport, AV_TRANSPORT, "GetTransportInfo", &[i0()]).await?;
    let p = soap(&r.av_transport, AV_TRANSPORT, "GetPositionInfo", &[i0()]).await.unwrap_or_default();
    let volume = match &r.rendering {
        Some(rc) => soap(rc, RENDERING, "GetVolume", &[i0(), ("Channel", "Master".into())])
            .await
            .ok()
            .and_then(|x| xml_value(&x, "CurrentVolume"))
            .and_then(|v| v.parse().ok()),
        None => None,
    };
    Ok(CastStatus {
        state: xml_value(&t, "CurrentTransportState").unwrap_or_default(),
        position: xml_value(&p, "RelTime").and_then(|s| parse_hms(&s)),
        duration: xml_value(&p, "TrackDuration").and_then(|s| parse_hms(&s)).filter(|d| *d > 0.0),
        volume,
    })
}

/// The local address this machine uses to reach `ip` (the interface the TV
/// can reach back).
pub fn local_ip_toward(ip: &str) -> anyhow::Result<IpAddr> {
    let s = std::net::UdpSocket::bind("0.0.0.0:0")?;
    s.connect((ip, 1900))?;
    Ok(s.local_addr()?.ip())
}

#[cfg(test)]
mod tests {
    use super::*;

    const DESC: &str = r#"<?xml version="1.0"?>
<root xmlns="urn:schemas-upnp-org:device-1-0">
  <specVersion><major>1</major><minor>0</minor></specVersion>
  <device>
    <deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType>
    <friendlyName>[TV] Salón</friendlyName>
    <manufacturer>Samsung Electronics</manufacturer>
    <modelName>UE55</modelName>
    <UDN>uuid:1234</UDN>
    <serviceList>
      <service>
        <serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType>
        <controlURL>/upnp/control/RenderingControl1</controlURL>
      </service>
      <service>
        <serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType>
        <controlURL>upnp/control/AVTransport1</controlURL>
      </service>
    </serviceList>
  </device>
</root>"#;

    #[test]
    fn parses_a_renderer() {
        let r = parse_description(DESC, "http://192.168.1.50:9197/dmr").unwrap().unwrap();
        assert_eq!(r.name, "[TV] Salón");
        assert_eq!(r.id, "uuid:1234");
        assert_eq!(r.ip, "192.168.1.50");
        assert_eq!(r.av_transport, "http://192.168.1.50:9197/upnp/control/AVTransport1");
        assert_eq!(r.rendering.as_deref(), Some("http://192.168.1.50:9197/upnp/control/RenderingControl1"));
    }

    #[test]
    fn skips_devices_without_av_transport() {
        let xml = DESC.replace("AVTransport:1", "ConnectionManager:1");
        assert!(parse_description(&xml, "http://1.2.3.4/").unwrap().is_none());
    }

    /// A fake TV: answers the SOAP calls and records them.
    async fn fake_tv() -> (Renderer, std::sync::Arc<std::sync::Mutex<Vec<String>>>) {
        use axum::{extract::State, http::HeaderMap, routing::post, Router};
        type Log = std::sync::Arc<std::sync::Mutex<Vec<String>>>;
        async fn ctl(State(log): State<Log>, h: HeaderMap, body: String) -> String {
            let action = h["soapaction"].to_str().unwrap().trim_matches('"').rsplit('#').next().unwrap().to_string();
            log.lock().unwrap().push(format!("{action} {body}"));
            let inner = match action.as_str() {
                "GetTransportInfo" => "<CurrentTransportState>PLAYING</CurrentTransportState>",
                "GetPositionInfo" => "<RelTime>00:01:05</RelTime><TrackDuration>00:24:00</TrackDuration>",
                "GetVolume" => "<CurrentVolume>17</CurrentVolume>",
                _ => "",
            };
            format!(r#"<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:{action}Response xmlns:u="x">{inner}</u:{action}Response></s:Body></s:Envelope>"#)
        }
        let log: Log = Default::default();
        let app = Router::new().route("/av", post(ctl)).route("/rc", post(ctl)).with_state(log.clone());
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = l.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(l, app).await.unwrap() });
        let r = Renderer {
            id: "uuid:fake".into(),
            name: "Fake".into(),
            manufacturer: None,
            model: None,
            ip: "127.0.0.1".into(),
            av_transport: format!("http://{addr}/av"),
            rendering: Some(format!("http://{addr}/rc")),
        };
        (r, log)
    }

    #[tokio::test]
    async fn drives_a_tv() {
        let (tv, log) = fake_tv().await;
        play(&tv, "http://10.0.0.5:1234/s/t/0/1/Ep%201.mkv", "Show · Episode 1", "Ep 1.mkv", Some(99), Some(65.0)).await.unwrap();
        let st = status(&tv).await.unwrap();
        assert_eq!(st.state, "PLAYING");
        assert_eq!(st.position, Some(65.0));
        assert_eq!(st.duration, Some(1440.0));
        assert_eq!(st.volume, Some(17));
        set_volume(&tv, 30).await.unwrap();
        let calls = log.lock().unwrap().clone();
        let names: Vec<&str> = calls.iter().map(|c| c.split(' ').next().unwrap()).collect();
        assert_eq!(&names[..3], &["Stop", "SetAVTransportURI", "Play"]);
        assert!(names.contains(&"Seek"));
        let set = &calls[1];
        // the metadata travels XML-escaped inside the SOAP argument
        assert!(set.contains("<CurrentURI>http://10.0.0.5:1234/s/t/0/1/Ep%201.mkv</CurrentURI>"), "{set}");
        assert!(set.contains("&lt;DIDL-Lite") && set.contains("video/x-matroska"), "{set}");
        assert!(calls.iter().any(|c| c.starts_with("Seek") && c.contains("<Target>00:01:05</Target>")));
        assert!(calls.last().unwrap().contains("<DesiredVolume>30</DesiredVolume>"));
    }

    #[test]
    fn times() {
        assert_eq!(parse_hms("01:02:03"), Some(3723.0));
        assert_eq!(parse_hms("0:00:05.500"), Some(5.5));
        assert_eq!(parse_hms("NOT_IMPLEMENTED"), None);
        assert_eq!(fmt_hms(3723.9), "01:02:03");
    }

    #[test]
    fn ssdp_headers_and_didl() {
        let m = "HTTP/1.1 200 OK\r\nLOCATION: http://10.0.0.2:1400/xml/device.xml\r\nST: x\r\n\r\n";
        assert_eq!(header(m, "location").as_deref(), Some("http://10.0.0.2:1400/xml/device.xml"));
        let d = didl("http://a/b?x=1&y=2", "Ep <1>", "a.mkv", Some(10));
        assert!(d.contains("x=1&amp;y=2") && d.contains("Ep &lt;1&gt;") && d.contains("video/x-matroska"));
    }
}
