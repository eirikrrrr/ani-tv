//! Watch-together rooms on the local network (F2, phase A: app ↔ app).
//!
//! The host runs a small relay: a TCP listener where every member (the
//! host's own app included) sends JSON messages, one per line, and receives
//! everybody else's. What the messages mean (play state, chat, members) is
//! up to the UI; the relay only checks the room code and sizes.
//!
//! Guests find the host with a UDP broadcast on the local network
//! ("who has room ABC123?"), or connect to an address typed by hand. Each
//! member downloads the episode with its own torrent: only the play state
//! travels, so the host does not spend upload on the video.

use std::net::{Ipv4Addr, SocketAddr};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream, UdpSocket};
use tokio::sync::{broadcast, mpsc};
use tokio::task::AbortHandle;
use tokio_util::sync::CancellationToken;

/// UDP port where hosts answer "who has room X?".
pub const DISCOVERY_PORT: u16 = 47809;
const HELLO: &str = "ATV-ROOM/1";
const FIND: &str = "ATV-FIND/1";
const HERE: &str = "ATV-HERE/1";
/// a longer line closes the connection
pub const MAX_LINE: usize = 64 * 1024;
pub const MAX_MEMBERS: usize = 16;
/// no ambiguous characters (0/O, 1/I/L)
const CODE_ALPHABET: &[u8] = b"ABCDEFGHJKMNPQRSTUVWXYZ23456789";

pub fn new_code() -> String {
    let mut b = [0u8; 6];
    getrandom::fill(&mut b).expect("system random");
    b.iter().map(|x| CODE_ALPHABET[*x as usize % CODE_ALPHABET.len()] as char).collect()
}

/// "abc 123" → "ABC123"; None when it cannot be a room code.
pub fn normalize_code(code: &str) -> Option<String> {
    let c: String = code.chars().filter(|c| !c.is_whitespace() && *c != '-').collect::<String>().to_ascii_uppercase();
    (c.len() == 6 && c.bytes().all(|b| CODE_ALPHABET.contains(&b))).then_some(c)
}

/// A room this app hosts. Dropping it (or `stop`) closes the room for everybody.
pub struct RoomHost {
    pub code: String,
    pub port: u16,
    tasks: Vec<AbortHandle>,
    /// ends every member's connection
    closed: CancellationToken,
}

impl RoomHost {
    pub async fn start(code: String, name: String) -> anyhow::Result<RoomHost> {
        let listener = TcpListener::bind((Ipv4Addr::UNSPECIFIED, 0)).await?;
        let port = listener.local_addr()?.port();
        let (hub, _) = broadcast::channel::<(u64, Arc<str>)>(512);
        let members = Arc::new(AtomicUsize::new(0));
        let next_id = Arc::new(AtomicU64::new(1));
        let code_ = code.clone();
        let closed = CancellationToken::new();
        let closed_ = closed.clone();
        let accept = tokio::spawn(async move {
            while let Ok((sock, _)) = listener.accept().await {
                if members.load(Ordering::SeqCst) >= MAX_MEMBERS {
                    continue; // dropped: the room is full
                }
                let id = next_id.fetch_add(1, Ordering::SeqCst);
                let stop = closed_.clone();
                let m = member(sock, id, code_.clone(), hub.clone(), members.clone());
                tokio::spawn(async move {
                    tokio::select! {
                        _ = m => {}
                        _ = stop.cancelled() => {}
                    }
                });
            }
        });
        let mut tasks = vec![accept.abort_handle()];
        // answering discovery is best effort: the address can still be typed
        if let Ok(udp) = bind_discovery().await {
            let (c, n) = (code.clone(), name);
            tasks.push(tokio::spawn(answer_finds(udp, c, port, n)).abort_handle());
        }
        Ok(RoomHost { code, port, tasks, closed })
    }

    pub fn stop(&mut self) {
        self.closed.cancel();
        for t in self.tasks.drain(..) {
            t.abort();
        }
    }
}

impl Drop for RoomHost {
    fn drop(&mut self) {
        self.stop();
    }
}

async fn bind_discovery() -> std::io::Result<UdpSocket> {
    let s = socket2::Socket::new(socket2::Domain::IPV4, socket2::Type::DGRAM, Some(socket2::Protocol::UDP))?;
    s.set_reuse_address(true)?;
    s.set_broadcast(true)?;
    s.set_nonblocking(true)?;
    s.bind(&SocketAddr::from((Ipv4Addr::UNSPECIFIED, DISCOVERY_PORT)).into())?;
    UdpSocket::from_std(s.into())
}

async fn answer_finds(udp: UdpSocket, code: String, port: u16, name: String) {
    let mut buf = [0u8; 256];
    let name: String = name.chars().filter(|c| !c.is_control()).take(40).collect();
    while let Ok((n, from)) = udp.recv_from(&mut buf).await {
        let msg = String::from_utf8_lossy(&buf[..n]);
        if msg.trim() == format!("{FIND} {code}") {
            let _ = udp.send_to(format!("{HERE} {code} {port} {name}").as_bytes(), from).await;
        }
    }
}

/// One member's connection: the code first, then lines both ways.
async fn member(sock: TcpStream, id: u64, code: String, hub: broadcast::Sender<(u64, Arc<str>)>, members: Arc<AtomicUsize>) {
    let _ = sock.set_nodelay(true);
    let (rd, mut wr) = sock.into_split();
    let mut lines = BufReader::new(rd);
    let mut first = String::new();
    let ok = tokio::time::timeout(Duration::from_secs(10), read_line(&mut lines, &mut first)).await;
    if !matches!(ok, Ok(Ok(true))) || first.trim() != format!("{HELLO} {code}") {
        let _ = wr.write_all(b"ATV-NO\n").await;
        return;
    }
    if wr.write_all(b"ATV-OK\n").await.is_err() {
        return;
    }
    members.fetch_add(1, Ordering::SeqCst);
    let mut rx = hub.subscribe();
    let writer = tokio::spawn(async move {
        // the member's writer task ends with the connection (see below)
        loop {
            match rx.recv().await {
                Ok((from, line)) if from != id => {
                    if wr.write_all(line.as_bytes()).await.is_err() || wr.write_all(b"\n").await.is_err() {
                        break;
                    }
                }
                Ok(_) => {}
                Err(broadcast::error::RecvError::Lagged(_)) => {}
                Err(_) => break,
            }
        }
    });
    let mut line = String::new();
    loop {
        line.clear();
        match read_line(&mut lines, &mut line).await {
            Ok(true) => {
                let l = line.trim();
                if !l.is_empty() {
                    let _ = hub.send((id, Arc::from(l)));
                }
            }
            _ => break,
        }
    }
    writer.abort();
    members.fetch_sub(1, Ordering::SeqCst);
    // the others learn that this member left
    let _ = hub.send((id, Arc::from(format!(r#"{{"type":"left","conn":{id}}}"#))));
}

/// Reads one line of at most MAX_LINE bytes; false at the end of the stream.
async fn read_line<R: tokio::io::AsyncBufRead + Unpin>(r: &mut R, out: &mut String) -> anyhow::Result<bool> {
    let mut buf = Vec::new();
    loop {
        let chunk = r.fill_buf().await?;
        if chunk.is_empty() {
            // the end of the stream: a last line without "\n" still counts
            if buf.is_empty() {
                return Ok(false);
            }
            out.push_str(&String::from_utf8_lossy(&buf));
            return Ok(true);
        }
        if let Some(i) = chunk.iter().position(|b| *b == b'\n') {
            buf.extend_from_slice(&chunk[..i]);
            r.consume(i + 1);
            anyhow::ensure!(buf.len() <= MAX_LINE, "mensaje demasiado largo");
            out.push_str(&String::from_utf8_lossy(&buf));
            return Ok(true);
        }
        let n = chunk.len();
        buf.extend_from_slice(chunk);
        r.consume(n);
        anyhow::ensure!(buf.len() <= MAX_LINE, "mensaje demasiado largo");
    }
}

/// A host answering for a room code.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    pub addr: String,
    pub name: String,
}

/// Asks the local network who hosts `code`.
pub async fn find(code: &str, wait: Duration) -> anyhow::Result<Option<Found>> {
    let s = socket2::Socket::new(socket2::Domain::IPV4, socket2::Type::DGRAM, Some(socket2::Protocol::UDP))?;
    s.set_broadcast(true)?;
    s.set_nonblocking(true)?;
    s.bind(&SocketAddr::from((Ipv4Addr::UNSPECIFIED, 0)).into())?;
    let udp = UdpSocket::from_std(s.into())?;
    let ask = format!("{FIND} {code}");
    let targets = [SocketAddr::from((Ipv4Addr::BROADCAST, DISCOVERY_PORT)), SocketAddr::from((Ipv4Addr::LOCALHOST, DISCOVERY_PORT))];
    let deadline = tokio::time::Instant::now() + wait;
    let mut buf = [0u8; 256];
    let mut next_ask = tokio::time::Instant::now();
    loop {
        let now = tokio::time::Instant::now();
        if now >= deadline {
            return Ok(None);
        }
        if now >= next_ask {
            for t in targets {
                let _ = udp.send_to(ask.as_bytes(), t).await;
            }
            next_ask = now + Duration::from_millis(700);
        }
        let until = deadline.min(next_ask);
        if let Ok(Ok((n, from))) = tokio::time::timeout_at(until, udp.recv_from(&mut buf)).await {
            let msg = String::from_utf8_lossy(&buf[..n]).to_string();
            let mut parts = msg.splitn(4, ' ');
            if parts.next() == Some(HERE) && parts.next() == Some(code) {
                if let Some(port) = parts.next().and_then(|p| p.trim().parse::<u16>().ok()) {
                    let name = parts.next().unwrap_or("").trim().to_string();
                    return Ok(Some(Found { addr: SocketAddr::new(from.ip(), port).to_string(), name }));
                }
            }
        }
    }
}

/// This app's connection to a room (its own or someone else's).
pub struct RoomClient {
    tx: mpsc::UnboundedSender<String>,
    task: AbortHandle,
}

impl RoomClient {
    /// Connects and sends the code. Every line from the others goes to
    /// `on_msg`; `on_close` runs once when the connection ends.
    pub async fn connect(
        addr: &str,
        code: &str,
        on_msg: impl Fn(String) + Send + Sync + 'static,
        on_close: impl FnOnce() + Send + 'static,
    ) -> anyhow::Result<RoomClient> {
        let sock = tokio::time::timeout(Duration::from_secs(6), TcpStream::connect(addr))
            .await
            .map_err(|_| anyhow::anyhow!("la sala no responde"))?
            .map_err(|e| anyhow::anyhow!("no se pudo entrar en la sala: {e}"))?;
        let _ = sock.set_nodelay(true);
        let (rd, mut wr) = sock.into_split();
        let mut lines = BufReader::new(rd);
        wr.write_all(format!("{HELLO} {code}\n").as_bytes()).await?;
        let mut answer = String::new();
        let ok = tokio::time::timeout(Duration::from_secs(6), read_line(&mut lines, &mut answer)).await;
        if !matches!(ok, Ok(Ok(true))) || answer.trim() != "ATV-OK" {
            anyhow::bail!("código de sala incorrecto o sala llena");
        }
        let (tx, mut rx) = mpsc::unbounded_channel::<String>();
        let task = tokio::spawn(async move {
            let reader = async {
                let mut line = String::new();
                loop {
                    line.clear();
                    match read_line(&mut lines, &mut line).await {
                        Ok(true) => on_msg(line.trim().to_string()),
                        _ => break,
                    }
                }
            };
            let writer = async {
                while let Some(m) = rx.recv().await {
                    let m = m.replace('\n', " ");
                    if wr.write_all(m.as_bytes()).await.is_err() || wr.write_all(b"\n").await.is_err() {
                        break;
                    }
                }
            };
            tokio::select! {
                _ = reader => {}
                _ = writer => {}
            }
            on_close();
        });
        Ok(RoomClient { tx, task: task.abort_handle() })
    }

    pub fn send(&self, msg: String) -> anyhow::Result<()> {
        anyhow::ensure!(msg.len() <= MAX_LINE, "mensaje demasiado largo");
        self.tx.send(msg).map_err(|_| anyhow::anyhow!("ya no estás en la sala"))
    }
}

impl Drop for RoomClient {
    fn drop(&mut self) {
        self.task.abort();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    #[test]
    fn codes() {
        let c = new_code();
        assert_eq!(c.len(), 6);
        assert_eq!(normalize_code(&c.to_lowercase()).as_deref(), Some(c.as_str()));
        assert_eq!(normalize_code("abc-234").as_deref(), Some("ABC234"));
        assert_eq!(normalize_code("ABC10O"), None, "0, 1 and O are not used");
        assert_eq!(normalize_code("ABCDE"), None);
    }

    #[tokio::test]
    async fn relays_between_members() {
        let host = RoomHost::start("ABC234".into(), "Sala de prueba".into()).await.unwrap();
        let addr = format!("127.0.0.1:{}", host.port);
        // discovery: the host answers for its code, nobody for another one
        let found = find("ABC234", Duration::from_secs(2)).await.unwrap().expect("room found");
        assert!(found.addr.ends_with(&format!(":{}", host.port)), "{found:?}");
        assert_eq!(found.name, "Sala de prueba");
        assert!(find("ZZZ999", Duration::from_millis(800)).await.unwrap().is_none());
        let got_a = Arc::new(Mutex::new(Vec::<String>::new()));
        let got_b = Arc::new(Mutex::new(Vec::<String>::new()));
        let closed_b = Arc::new(AtomicUsize::new(0));
        let (ga, gb, cb) = (got_a.clone(), got_b.clone(), closed_b.clone());
        let a = RoomClient::connect(&addr, "ABC234", move |m| ga.lock().unwrap().push(m), || {}).await.unwrap();
        let b = RoomClient::connect(&addr, "ABC234", move |m| gb.lock().unwrap().push(m), move || {
            cb.fetch_add(1, Ordering::SeqCst);
        })
        .await
        .unwrap();
        assert!(RoomClient::connect(&addr, "ZZZ999", |_| {}, || {}).await.is_err(), "wrong code");

        a.send(r#"{"type":"chat","text":"hola"}"#.into()).unwrap();
        b.send(r#"{"type":"chat","text":"hey"}"#.into()).unwrap();
        tokio::time::sleep(Duration::from_millis(200)).await;
        assert_eq!(got_b.lock().unwrap().as_slice(), [r#"{"type":"chat","text":"hola"}"#], "b gets a's line, not its own");
        assert_eq!(got_a.lock().unwrap().as_slice(), [r#"{"type":"chat","text":"hey"}"#]);

        drop(a);
        tokio::time::sleep(Duration::from_millis(200)).await;
        assert!(got_b.lock().unwrap().iter().any(|m| m.contains(r#""type":"left""#)), "b learns a left");

        drop(host);
        tokio::time::sleep(Duration::from_millis(300)).await;
        assert_eq!(closed_b.load(Ordering::SeqCst), 1, "closing the room ends the members' connections");
        assert!(b.send("{}".into()).is_err());
    }
}
