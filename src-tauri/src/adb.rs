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

/// Lista los dispositivos conectados usando `adb devices -l`.
pub fn list_devices(exe: &Path) -> Result<Vec<Device>, String> {
    let out = run(exe, &["devices", "-l"], Duration::from_secs(40))?;
    if !out.success && out.stdout.trim().is_empty() {
        return Err(format!("No se pudo listar dispositivos: {}", out.combined()));
    }
    let mut devices: Vec<Device> = Vec::new();
    for line in out.stdout.lines() {
        let line = line.trim();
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
    Ok(devices)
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
