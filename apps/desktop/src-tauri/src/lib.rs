//! Powłoka AvenMail na komputer. Cała poczta działa na serwerze AvenMail (ADR-0088); aplikacja pokazuje
//! wspólne ekrany z @aven/mail-ui w natywnym oknie z podpisanymi aktualizacjami (ADR-0082, ADR-0089).
//!
//! Logowanie kontem Monorise (ADR-0022, RFC 8252): aplikacja otwiera ekran logowania MonoriseCore
//! w przeglądarce systemowej, a przeglądarka wraca na `http://127.0.0.1:<port>/oauth/callback`, gdzie
//! aplikacja nasłuchuje tylko na czas jednego logowania. W systemowym sejfie trzyma token odświeżania,
//! a krótkie tokeny dostępu tylko w pamięci okna.
//!
//! Pobrany załącznik trafia do folderu „Pobrane” oznaczony jako plik z internetu, więc system ostrzega przed
//! otwarciem nieznanego programu tak samo jak po pobraniu w przeglądarce.

use std::fs::{File, OpenOptions};
use std::io::{ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tauri::ipc::{InvokeBody, Request};
use tauri::Manager;

const KEYRING_SERVICE: &str = "studio.monorise.avenmail";
const KEYRING_ACCOUNT: &str = "monorise-tokens";
const CALLBACK_PATH: &str = "/oauth/callback";
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(300);

const DONE_PAGE: &str = "<!doctype html><html lang=\"pl\"><head><meta charset=\"utf-8\"><title>AvenMail</title></head>\
<body style=\"margin:0;height:100vh;display:grid;place-items:center;font-family:system-ui;background:#18181b;color:#fafafa\">\
<p>Zalogowano do AvenMail. Możesz zamknąć tę kartę i wrócić do aplikacji.</p></body></html>";

/// Nasłuch na powrót z logowania, otwarty przez `oauth_listen` i odebrany przez `oauth_wait`.
#[derive(Default)]
struct PendingSignIn {
    /// Numer logowania i jego nasłuch.
    listener: Mutex<Option<(u64, TcpListener)>>,
    /// Numer bieżącego logowania. Zmienia go nowe logowanie i `oauth_cancel`, a starsze przestaje wtedy czekać.
    current: Arc<AtomicU64>,
}

/// Otwiera nasłuch na 127.0.0.1 na wolnym porcie i zwraca ten port (adres powrotu dla Core).
#[tauri::command]
fn oauth_listen(pending: tauri::State<'_, PendingSignIn>) -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let id = pending.current.fetch_add(1, Ordering::SeqCst) + 1;
    *pending.listener.lock().map_err(|e| e.to_string())? = Some((id, listener));
    Ok(port)
}

/// Kończy czekanie na powrót z Core, np. gdy osoba zamknęła kartę z logowaniem.
#[tauri::command]
fn oauth_cancel(pending: tauri::State<'_, PendingSignIn>) {
    pending.current.fetch_add(1, Ordering::SeqCst);
}

/// Czeka na powrót z Core i zwraca ścieżkę z parametrami (kod, stan i wystawcę) albo nic, gdy osoba
/// anulowała logowanie albo nie dokończyła go przez 5 minut.
#[tauri::command]
async fn oauth_wait(pending: tauri::State<'_, PendingSignIn>) -> Result<Option<String>, String> {
    let (id, listener) = pending
        .listener
        .lock()
        .map_err(|e| e.to_string())?
        .take()
        .ok_or_else(|| "Logowanie nie zostało rozpoczęte".to_string())?;
    let current = pending.current.clone();
    tauri::async_runtime::spawn_blocking(move || {
        wait_for_callback(listener, SIGN_IN_TIMEOUT, || current.load(Ordering::SeqCst) != id)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn wait_for_callback(
    listener: TcpListener,
    timeout: Duration,
    cancelled: impl Fn() -> bool,
) -> Result<Option<String>, String> {
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let deadline = Instant::now() + timeout;
    loop {
        match listener.accept() {
            Ok((stream, _)) => {
                if let Some(target) = answer(stream) {
                    return Ok(Some(target));
                }
            }
            Err(e) if e.kind() == ErrorKind::WouldBlock => {
                if cancelled() || Instant::now() >= deadline {
                    return Ok(None);
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(e) => return Err(e.to_string()),
        }
    }
}

/// Odpowiada na jedno żądanie przeglądarki. Powrót z Core kończy logowanie, inne żądania (np. ikona
/// strony) dostają 404 i czekamy dalej.
fn answer(mut stream: TcpStream) -> Option<String> {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut buffer = [0u8; 8192];
    let mut read = 0;
    while read < buffer.len() {
        match stream.read(&mut buffer[read..]) {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                read += n;
                if buffer[..read].windows(4).any(|window| window == b"\r\n\r\n") {
                    break;
                }
            }
        }
    }
    let target = callback_target(&String::from_utf8_lossy(&buffer[..read]));
    let (status, body) = if target.is_some() { ("200 OK", DONE_PAGE) } else { ("404 Not Found", "") };
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
    target
}

/// Ścieżka z parametrami z pierwszej linii żądania `GET /oauth/callback?… HTTP/1.1`.
fn callback_target(request: &str) -> Option<String> {
    let mut parts = request.lines().next()?.split_whitespace();
    if parts.next()? != "GET" {
        return None;
    }
    let target = parts.next()?;
    (target.split('?').next()? == CALLBACK_PATH).then(|| target.to_string())
}

fn keychain_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_ACCOUNT).map_err(|e| e.to_string())
}

/// Token odświeżania z Core zapisany w systemowym sejfie albo nic.
#[tauri::command]
fn tokens_get() -> Result<Option<String>, String> {
    match keychain_entry()?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn tokens_set(value: String) -> Result<(), String> {
    keychain_entry()?.set_password(&value).map_err(|e| e.to_string())
}

#[tauri::command]
fn tokens_delete() -> Result<(), String> {
    match keychain_entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/// Zapisuje pobrany załącznik w folderze „Pobrane” i zwraca nazwę, pod którą go zapisał. Treść przychodzi jako
/// surowe bajty, a nazwa w nagłówku `x-file-name` (kodowanie procentowe).
#[tauri::command]
async fn save_download(app: tauri::AppHandle, request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(content) = request.body() else {
        return Err("Brak treści pliku".to_string());
    };
    let header = request
        .headers()
        .get("x-file-name")
        .map(|value| value.as_bytes())
        .unwrap_or_default();
    let name = safe_file_name(&percent_encoding::percent_decode(header).decode_utf8_lossy());
    let folder = app.path().download_dir().map_err(|e| e.to_string())?;
    let saved = write_new_file(&folder, &name, content).map_err(|e| e.to_string())?;
    mark_from_internet(&saved);
    Ok(saved
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned())
}

/// Nazwa od nadawcy jako zwykła nazwa pliku na każdym systemie: bez folderów, znaków sterujących i ukrywających
/// rozszerzenie, znaków zabronionych w Windows, kropki na początku oraz nazw urządzeń (`CON`, `COM1`).
fn safe_file_name(name: &str) -> String {
    let last = name.rsplit(['/', '\\']).next().unwrap_or_default();
    let clean: String = last
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}'))
        .map(|c| if matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*') { '_' } else { c })
        .collect();
    let clean = clean.trim_matches(|c: char| c == '.' || c.is_whitespace());
    if clean.is_empty() {
        return "załącznik".to_string();
    }
    let (stem, extension) = split_extension(clean);
    let device = stem
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    let reserved = matches!(device.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (device.len() == 4
            && (device.starts_with("COM") || device.starts_with("LPT"))
            && device.ends_with(|c: char| c.is_ascii_digit()));
    // Systemy plików mieszczą 255 bajtów; zapas zostaje na „ (12)”
    let mut end = stem.len().min(200);
    while !stem.is_char_boundary(end) {
        end -= 1;
    }
    format!(
        "{}{}{extension}",
        if reserved { "_" } else { "" },
        &stem[..end]
    )
}

/// Dzieli nazwę na część główną i rozszerzenie z kropką; bardzo długie „rozszerzenie” to część nazwy.
fn split_extension(name: &str) -> (&str, &str) {
    match name.rfind('.') {
        Some(dot) if dot > 0 && name.len() - dot <= 20 => name.split_at(dot),
        _ => (name, ""),
    }
}

/// Zapisuje plik bez nadpisywania: przy zajętej nazwie dopisuje „ (1)”, „ (2)” i tak dalej.
fn write_new_file(folder: &Path, name: &str, content: &[u8]) -> std::io::Result<PathBuf> {
    let (stem, extension) = split_extension(name);
    for number in 0..1000 {
        let path = folder.join(if number == 0 {
            name.to_string()
        } else {
            format!("{stem} ({number}){extension}")
        });
        let mut file: File = match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(file) => file,
            Err(e) if e.kind() == ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        };
        if let Err(e) = file.write_all(content) {
            drop(file);
            let _ = std::fs::remove_file(&path);
            return Err(e);
        }
        return Ok(path);
    }
    Err(ErrorKind::AlreadyExists.into())
}

/// Windows: znacznik pliku z internetu, na podstawie którego ostrzega SmartScreen i Office. Na macOS robi to
/// system (`LSFileQuarantineEnabled` w `Info.plist`), a Linux nie ma takiego znacznika.
fn mark_from_internet(path: &Path) {
    if cfg!(windows) {
        let mut stream = path.as_os_str().to_owned();
        stream.push(":Zone.Identifier");
        let _ = std::fs::write(stream, "[ZoneTransfer]\r\nZoneId=3\r\n");
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_http::init())
        .manage(PendingSignIn::default())
        .invoke_handler(tauri::generate_handler![
            oauth_listen,
            oauth_wait,
            oauth_cancel,
            save_download,
            tokens_get,
            tokens_set,
            tokens_delete
        ])
        .run(tauri::generate_context!())
        .expect("nie udało się uruchomić AvenMail");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rozpoznaje_tylko_powrot_z_logowania() {
        assert_eq!(
            callback_target("GET /oauth/callback?code=k&state=s HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"),
            Some("/oauth/callback?code=k&state=s".to_string())
        );
        assert_eq!(callback_target("GET /favicon.ico HTTP/1.1\r\n\r\n"), None);
        assert_eq!(callback_target("POST /oauth/callback HTTP/1.1\r\n\r\n"), None);
        assert_eq!(callback_target("GET /oauth/callback/../inne HTTP/1.1\r\n\r\n"), None);
    }

    #[test]
    fn czeka_na_powrot_i_pomija_inne_zadania() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let browser = std::thread::spawn(move || {
            for request in ["GET /favicon.ico HTTP/1.1\r\n\r\n", "GET /oauth/callback?code=k&state=s HTTP/1.1\r\n\r\n"] {
                let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
                stream.write_all(request.as_bytes()).unwrap();
                let mut response = String::new();
                stream.read_to_string(&mut response).unwrap();
                assert!(response.starts_with("HTTP/1.1"));
            }
        });
        let target = wait_for_callback(listener, Duration::from_secs(10), || false).unwrap();
        browser.join().unwrap();
        assert_eq!(target.as_deref(), Some("/oauth/callback?code=k&state=s"));
    }

    #[test]
    fn robi_z_nazwy_od_nadawcy_zwykla_nazwe_pliku() {
        assert_eq!(
            safe_file_name("Faktura żółta (1).pdf"),
            "Faktura żółta (1).pdf"
        );
        assert_eq!(safe_file_name("../../.ssh/config"), "config");
        assert_eq!(safe_file_name("C:\\Windows\\plan?.txt"), "plan_.txt");
        assert_eq!(safe_file_name(".bashrc"), "bashrc");
        assert_eq!(safe_file_name("faktura\u{202e}fdp.exe\n"), "fakturafdp.exe");
        assert_eq!(safe_file_name("con.txt"), "_con.txt");
        assert_eq!(safe_file_name("COM1"), "_COM1");
        assert_eq!(safe_file_name(" .. "), "załącznik");
        let long = safe_file_name(&format!("{}.pdf", "ż".repeat(400)));
        assert!(long.len() <= 204 && long.ends_with("ż.pdf"));
    }

    #[test]
    fn zapisuje_obok_istniejacego_pliku() {
        let folder = std::env::temp_dir().join(format!("avenmail-test-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let names: Vec<PathBuf> = ["raz", "dwa"]
            .iter()
            .map(|text| write_new_file(&folder, "umowa.pdf", text.as_bytes()).unwrap())
            .collect();
        assert_eq!(
            names,
            [folder.join("umowa.pdf"), folder.join("umowa (1).pdf")]
        );
        assert_eq!(std::fs::read(&names[0]).unwrap(), b"raz");
        assert_eq!(std::fs::read(&names[1]).unwrap(), b"dwa");
        assert!(write_new_file(&folder.join("brak"), "umowa.pdf", b"x").is_err());
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn konczy_czekanie_po_czasie() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        assert_eq!(wait_for_callback(listener, Duration::from_millis(200), || false), Ok(None));
    }

    #[test]
    fn konczy_czekanie_po_anulowaniu() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let start = Instant::now();
        assert_eq!(wait_for_callback(listener, Duration::from_secs(10), || true), Ok(None));
        assert!(start.elapsed() < Duration::from_secs(5));
    }
}
