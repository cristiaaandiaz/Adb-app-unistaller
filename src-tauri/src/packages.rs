//! Inventario de paquetes instalados y activos en segundo plano.

use std::collections::HashSet;

use regex::Regex;

use crate::state::AppState;

#[derive(Clone, Debug)]
pub struct RawPkg {
    pub package: String,
    pub path: String,
    pub uid: Option<u32>,
    pub system: bool,
    pub disabled: bool,
}

fn is_system_path(path: &str) -> bool {
    !path.starts_with("/data/app")
}

fn parse_with_uid(stdout: &str) -> Vec<(String, String, Option<u32>)> {
    let mut out = Vec::new();
    for line in stdout.lines() {
        let line = line.trim();
        let rest = match line.strip_prefix("package:") {
            Some(r) => r,
            None => continue,
        };
        // El separador es el ÚLTIMO '=': desde Android 11 las rutas de apps de
        // usuario incluyen '==' (p. ej. /data/app/~~hash==/pkg-hash==/base.apk=com.pkg).
        let (path, right) = match rest.rsplit_once('=') {
            Some((p, r)) => (p.trim().to_string(), r.trim()),
            None => continue,
        };
        let mut parts = right.split_whitespace();
        let package = match parts.next() {
            Some(p) if !p.is_empty() => p.to_string(),
            _ => continue,
        };
        let mut uid = None;
        for tok in parts {
            if let Some(v) = tok.strip_prefix("uid:") {
                uid = v.parse::<u32>().ok();
            }
        }
        out.push((package, path, uid));
    }
    out
}

/// Lista los paquetes instalados para el usuario indicado.
pub fn list(state: &AppState, serial: &str, user: i32) -> Result<Vec<RawPkg>, String> {
    // De más moderno a más compatible: con UID (Android 7+), sin UID y sin --user.
    let attempts = [
        format!("pm list packages -f -U --user {user}"),
        format!("pm list packages -f --user {user}"),
        "pm list packages -f".to_string(),
    ];
    let mut parsed = Vec::new();
    let mut last_err = String::new();
    for cmd in &attempts {
        match state.shell(serial, cmd, 60) {
            Ok(o) => {
                let items = parse_with_uid(&o.stdout);
                if !items.is_empty() {
                    parsed = items;
                    break;
                }
                let combined = o.combined();
                if combined.to_lowercase().contains("unauthorized") {
                    return Err(crate::device::friendly_adb_error(&combined));
                }
                last_err = combined;
            }
            Err(e) => last_err = e,
        }
    }
    if parsed.is_empty() {
        return Err(if last_err.trim().is_empty() {
            "El dispositivo no devolvió ninguna app instalada.".to_string()
        } else {
            format!("No se pudieron listar las apps: {}", last_err.trim())
        });
    }

    let disabled = disabled_packages(state, serial, user);

    let mut pkgs: Vec<RawPkg> = parsed
        .into_iter()
        .map(|(package, path, uid)| RawPkg {
            system: is_system_path(&path),
            disabled: disabled.contains(&package),
            package,
            path,
            uid,
        })
        .collect();
    pkgs.sort_by(|a, b| a.package.cmp(&b.package));
    pkgs.dedup_by(|a, b| a.package == b.package);
    Ok(pkgs)
}

fn disabled_packages(state: &AppState, serial: &str, user: i32) -> HashSet<String> {
    let mut set = HashSet::new();
    for cmd in [
        format!("pm list packages -d --user {user}"),
        "pm list packages -d".to_string(),
    ] {
        if let Ok(o) = state.shell(serial, &cmd, 30) {
            for line in o.stdout.lines() {
                if let Some(p) = line.trim().strip_prefix("package:") {
                    set.insert(p.trim().to_string());
                }
            }
            if !set.is_empty() {
                break;
            }
        }
    }
    set
}

/// Paquetes que tienen servicios/actividad viva en segundo plano según
/// `dumpsys activity services`.
pub fn running_packages(state: &AppState, serial: &str) -> HashSet<String> {
    let mut set = HashSet::new();
    let out = match state.shell(serial, "dumpsys activity services", 25) {
        Ok(o) => o.stdout,
        Err(_) => return set,
    };
    let re = Regex::new(r"(?:ServiceRecord\{[^}]*? |ProcessRecord\{[^}]*? )([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+)/").unwrap();
    for cap in re.captures_iter(&out) {
        set.insert(cap[1].to_string());
    }
    set
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_user_app_paths_with_equals() {
        let sample = "\
package:/data/app/~~jM7y8fEdHhaQlRojwP5LUA==/com.android.vending-9A-Yx0vUvM6ZxOG57URfFw==/base.apk=com.android.vending uid:10296
package:/system/priv-app/ZSwitchPlatService/ZSwitchPlatService.apk=com.zte.zbackup.platservice uid:1000
";
        let items = parse_with_uid(sample);
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].0, "com.android.vending");
        assert_eq!(items[0].1, "/data/app/~~jM7y8fEdHhaQlRojwP5LUA==/com.android.vending-9A-Yx0vUvM6ZxOG57URfFw==/base.apk");
        assert_eq!(items[0].2, Some(10296));
        assert_eq!(items[1].0, "com.zte.zbackup.platservice");
        assert_eq!(items[1].2, Some(1000));
    }
}
