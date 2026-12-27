//! Ejecución de procesos adb y parseo de `adb devices`.

use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[derive(Clone, Debug)]
pub struct CmdOutput {
    pub success: bool,
    pub stdout: String,
    pub stderr: String,
}

impl CmdOutput {
    /// Texto combinado (stdout + stderr) normalizado.
    pub fn combined(&self) -> String {
        let mut s = String::new();
        if !self.stdout.trim().is_empty() {
            s.push_str(self.stdout.trim());
        }
        if !self.stderr.trim().is_empty() {
            if !s.is_empty() {
                s.push('\n');
            }
            s.push_str(self.stderr.trim());
        }
        s
    }
}

/// Ejecuta un proceso leyendo stdout/stderr en hilos (evita deadlocks por
/// buffers llenos) con un tiempo máximo de espera.
pub fn run(exe: &Path, args: &[&str], timeout: Duration) -> Result<CmdOutput, String> {
    let mut cmd = Command::new(exe);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("No se pudo ejecutar '{}': {e}", exe.display()))?;

    let mut out_pipe = child.stdout.take();
    let mut err_pipe = child.stderr.take();
    let out_thread = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(ref mut p) = out_pipe {
            let _ = p.read_to_end(&mut buf);
        }
        buf
    });
    let err_thread = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(ref mut p) = err_pipe {
            let _ = p.read_to_end(&mut buf);
        }
        buf
    });

    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(st)) => break st,
            Ok(None) => {
                if start.elapsed() > timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    let _ = out_thread.join();
                    let _ = err_thread.join();
                    return Err("Tiempo de espera agotado al ejecutar adb".to_string());
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            Err(e) => return Err(format!("Error esperando a adb: {e}")),
        }
    };

    let stdout = out_thread.join().unwrap_or_default();
    let stderr = err_thread.join().unwrap_or_default();
    Ok(CmdOutput {
        success: status.success(),
        stdout: String::from_utf8_lossy(&stdout).replace("\r\n", "\n"),
        stderr: String::from_utf8_lossy(&stderr).replace("\r\n", "\n"),
    })
}

/// Ejecuta `adb -s <serial> shell <cmd>`.
pub fn shell(exe: &Path, serial: &str, cmd: &str, timeout: Duration) -> Result<CmdOutput, String> {
    run(exe, &["-s", serial, "shell", cmd], timeout)
}

/// Primera línea de `adb version`.
pub fn version(exe: &Path) -> Result<String, String> {
    let out = run(exe, &["version"], Duration::from_secs(15))?;
    if !out.success {
        return Err(format!("adb no respondió correctamente: {}", out.combined()));
    }
    Ok(out
        .stdout
        .lines()
        .next()
        .unwrap_or("adb")
        .trim()
        .to_string())
}

#[derive(Clone, serde::Serialize, Debug)]
pub struct Device {
    pub serial: String,
    /// device | unauthorized | offline | authorizing | recovery | sideload | bootloader | no_permissions | unknown
    pub state: String,
    pub model: Option<String>,
    pub product: Option<String>,
    pub device: Option<String>,
    pub is_wireless: bool,
}

fn normalize_state(raw: &str) -> String {
    match raw {
        "device" => "device",
        "unauthorized" => "unauthorized",
        "offline" => "offline",
        "authorizing" => "authorizing",
        "recovery" => "recovery",
        "sideload" => "sideload",
        "bootloader" => "bootloader",
        "host" => "host",
        other => other,
    }
    .to_string()
}

/// Parsea la salida de `adb devices -l`. Función pura para poder testearla.
pub fn parse_devices(stdout: &str) -> Vec<Device> {
    let mut devices: Vec<Device> = Vec::new();
    for line in stdout.lines() {
        let line = line.trim();
        // Cabecera, líneas del daemon («* daemon not running…») y vacías.
        if line.is_empty() || line.starts_with("List of devices") || line.starts_with('*') {
            continue;
        }
        if line.contains("no permissions") {
            let serial = line.split_whitespace().next().unwrap_or("").to_string();
            if !serial.is_empty() {
                devices.push(Device {
                    serial,
                    state: "no_permissions".into(),
                    model: None,
                    product: None,
                    device: None,
                    is_wireless: false,
                });
            }
            continue;
        }
        let mut parts = line.split_whitespace();
        let serial = match parts.next() {
            Some(s) => s.to_string(),
            None => continue,
        };
        let state_raw = match parts.next() {
            Some(s) => s,
            None => continue,
        };
        let mut model = None;
        let mut product = None;
        let mut device = None;
        for tok in parts {
            if let Some(v) = tok.strip_prefix("model:") {
                model = Some(v.replace('_', " "));
            } else if let Some(v) = tok.strip_prefix("product:") {
                product = Some(v.to_string());
            } else if let Some(v) = tok.strip_prefix("device:") {
                device = Some(v.to_string());
            }
        }
        let is_wireless = serial.contains(':') && !serial.starts_with("emulator-");
        devices.push(Device {
            serial,
            state: normalize_state(state_raw),
            model,
            product,
            device,
            is_wireless,
        });
    }
    devices
}

/// Lista los dispositivos conectados usando `adb devices -l`.
pub fn list_devices(exe: &Path) -> Result<Vec<Device>, String> {
    let out = run(exe, &["devices", "-l"], Duration::from_secs(40))?;
    if !out.success && out.stdout.trim().is_empty() {
        return Err(format!("No se pudo listar dispositivos: {}", out.combined()));
    }
    Ok(parse_devices(&out.stdout))
}

/// Empareja con un dispositivo por ADB inalámbrico (Android 11+).
pub fn pair(exe: &Path, addr: &str, code: &str) -> Result<String, String> {
    let out = run(exe, &["pair", addr, code], Duration::from_secs(40))?;
    let text = out.combined();
    if text.contains("Successfully paired") {
        Ok(text)
    } else {
        Err(if text.is_empty() {
            "No se pudo emparejar el dispositivo".to_string()
        } else {
            text
        })
    }
}

pub fn connect(exe: &Path, addr: &str) -> Result<String, String> {
    let out = run(exe, &["connect", addr], Duration::from_secs(25))?;
    let text = out.combined();
    if text.contains("connected to") && !text.contains("cannot") && !text.contains("failed") {
        Ok(text)
    } else {
        Err(if text.is_empty() {
            "No se pudo conectar".to_string()
        } else {
            text
        })
    }
}

pub fn disconnect(exe: &Path, addr: &str) -> Result<String, String> {
    let out = run(exe, &["disconnect", addr], Duration::from_secs(15))?;
    Ok(out.combined())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_empty_and_header_only() {
        assert!(parse_devices("").is_empty());
        assert!(parse_devices("List of devices attached\n").is_empty());
        // Líneas del daemon y avisos assorted que no son dispositivos.
        assert!(parse_devices(
            "* daemon not running; starting now at tcp:5037\n* daemon started successfully\nList of devices attached\n"
        )
        .is_empty());
    }

    #[test]
    fn parses_usb_device_with_props() {
        let out = "\
List of devices attached
RFCN80QHXXX               device product:SM_A525F model:SM_A525F device:a52x transport_id:1
";
        let devs = parse_devices(out);
        assert_eq!(devs.len(), 1);
        let d = &devs[0];
        assert_eq!(d.serial, "RFCN80QHXXX");
        assert_eq!(d.state, "device");
        assert_eq!(d.model.as_deref(), Some("SM A525F")); // guiones bajos -> espacios
        assert_eq!(d.product.as_deref(), Some("SM_A525F"));
        assert_eq!(d.device.as_deref(), Some("a52x"));
        assert!(!d.is_wireless);
    }

    #[test]
    fn parses_unauthorized_offline_and_emulator() {
        let out = "\
List of devices attached
emulator-5554          offline
192.168.1.50:40001     unauthorized
emulator-5556          device product:sdk_gphone64_x86_64 model:sdk_gphone64_x86_64 device:emu64xa
";
        let devs = parse_devices(out);
        assert_eq!(devs.len(), 3);
        assert_eq!(devs[0].state, "offline");
        assert_eq!(devs[0].serial, "emulator-5554");
        assert_eq!(devs[1].state, "unauthorized");
        // Emuladores no son inalámbricos aunque lleven un puerto; los
        // seriales IP:puerto sí.
        assert!(!devs[0].is_wireless && !devs[2].is_wireless);
        assert!(devs[1].is_wireless);
        assert_eq!(devs[2].model.as_deref(), Some("sdk gphone64 x86 64"));
    }

    #[test]
    fn wireless_serial_is_flagged() {
        let out = "192.168.0.15:34951               device product:raven model:Pixel_6_Pro device:raven transport_id:3\n";
        let devs = parse_devices(out);
        assert_eq!(devs.len(), 1);
        assert!(devs[0].is_wireless);
        assert_eq!(devs[0].state, "device");
    }

    #[test]
    fn parses_no_permissions_line() {
        let out = "\
List of devices attached
0a1b2c3d               no permissions (verify that the USB cable is connected properly; see also [udevinfo]); for android 11+ see https://developer.android.com/studio/run/device#devguide
";
        let devs = parse_devices(out);
        assert_eq!(devs.len(), 1);
        assert_eq!(devs[0].serial, "0a1b2c3d");
        assert_eq!(devs[0].state, "no_permissions");
    }

    #[test]
    fn parses_malformed_lines_without_panicking() {
        // Líneas sin estado o vacías se ignoran.
        let out = "\nonlyserial\nserial1 device\n";
        let devs = parse_devices(out);
        assert_eq!(devs.len(), 1);
        assert_eq!(devs[0].serial, "serial1");
    }
}
