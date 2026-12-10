use std::env;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::thread;
use std::time::Duration;

fn main() {
    let port = env::var("PORT").unwrap_or_else(|_| "5412".to_string());
    let listener = TcpListener::bind(format!("127.0.0.1:{port}")).expect("bind");
    println!("catalog-api on http://localhost:{port}");
    for stream in listener.incoming().flatten() {
        thread::spawn(move || handle(stream));
    }
}

fn handle(mut stream: TcpStream) {
    let mut buffer = [0u8; 4096];
    let read = stream.read(&mut buffer).unwrap_or(0);
    let request = String::from_utf8_lossy(&buffer[..read]);
    let path = request.split_whitespace().nth(1).unwrap_or("/");
    let (kind, body) = if path == "/health" {
        ("text/plain", "ok".to_string())
    } else {
        let prices = match env::var("PRICES_URL") {
            Ok(url) if !url.is_empty() => call(&url),
            _ => "\"off\"".to_string(),
        };
        ("application/json", format!("{{\"service\":\"catalog-api\",\"language\":\"Rust\",\"prices\":{prices}}}"))
    };
    let _ = write!(
        stream,
        "HTTP/1.1 200 OK\r\ncontent-type: {kind}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
        body.len()
    );
}

// A plain HTTP/1.0 GET over a socket, so the sample needs no crates.
fn call(url: &str) -> String {
    let fail = |e: String| format!("{{\"url\":{url:?},\"error\":{e:?}}}");
    let Some(rest) = url.strip_prefix("http://") else {
        return fail("only http:// URLs".to_string());
    };
    let (host, path) = match rest.split_once('/') {
        Some((host, path)) => (host, format!("/{path}")),
        None => (rest, "/".to_string()),
    };
    let result = (|| -> std::io::Result<String> {
        let mut stream = TcpStream::connect(host)?;
        stream.set_read_timeout(Some(Duration::from_secs(5)))?;
        write!(stream, "GET {path} HTTP/1.0\r\nhost: {host}\r\n\r\n")?;
        let mut response = String::new();
        stream.read_to_string(&mut response)?;
        Ok(response)
    })();
    match result {
        Ok(response) => {
            let (head, body) = response.split_once("\r\n\r\n").unwrap_or((response.as_str(), ""));
            let status = head.split_whitespace().nth(1).unwrap_or("0");
            let body: String = body.chars().take(200).collect();
            format!("{{\"url\":{url:?},\"status\":{status},\"body\":{body:?}}}")
        }
        Err(e) => fail(e.to_string()),
    }
}
