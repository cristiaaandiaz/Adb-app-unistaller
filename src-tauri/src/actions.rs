//! Acciones sobre paquetes: desinstalar (--user), desactivar, reactivar y
//! restaurar. Sin root y con comprobaciones de seguridad.

use serde::Serialize;

use crate::classifier::Classifier;
use crate::device::friendly_adb_error;
use crate::state::AppState;

#[derive(Clone, Serialize, Debug)]
pub struct ActionResult {
    pub package: String,
    pub action: String,
    pub ok: bool,
    pub message: String,
    /// Nivel con el que se clasificó la app (para que la UI lo actualice).
    pub level: String,
}

fn valid_package(p: &str) -> bool {
    !p.is_empty()
        && p.len() <= 255
        && !p.starts_with('.')
        && p.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_')
}

fn result(package: &str, action: &str, level: &str, ok: bool, message: impl Into<String>) -> ActionResult {
    ActionResult {
        package: package.to_string(),
        action: action.to_string(),
        ok,
        message: message.into(),
        level: level.to_string(),
    }
}

fn short(text: &str) -> String {
    let t = text.trim();
    if t.chars().count() > 160 {
        let cut: String = t.chars().take(157).collect();
        format!("{cut}...")
    } else {
        t.to_string()
    }
}

fn parse_uninstall(out: &crate::adb::CmdOutput) -> (bool, String) {
    let text = out.combined();
    let lower = text.to_lowercase();
    if lower.contains("success") {
        return (true, "Desinstalada para este usuario".to_string());
    }
    let msg = if lower.contains("device_policy_manager") {
        "Bloqueada por un administrador de dispositivo (política empresarial / Knox). Prueba a desactivarla.".to_string()
    } else if lower.contains("owner_blocked") {
        "Bloqueada por el propietario del dispositivo. Prueba a desactivarla.".to_string()
    } else if lower.contains("not installed") {
        "La app no está instalada para este usuario.".to_string()
    } else if lower.contains("securityexception") || lower.contains("permission denial") {
        "El dispositivo denegó el permiso (puede requerir «Depuración USB (ajustes de seguridad)» en Xiaomi). Prueba a desactivarla.".to_string()
    } else if lower.contains("failure") || lower.contains("exception") {
        "El dispositivo rechazó la desinstalación. Prueba a desactivarla.".to_string()
    } else if text.trim().is_empty() {
        "El dispositivo no respondió.".to_string()
    } else {
        format!("No se pudo desinstalar: {}", short(&text))
    };
    (false, msg)
}

fn parse_disable(out: &crate::adb::CmdOutput) -> (bool, String) {
    let text = out.combined();
    let lower = text.to_lowercase();
    if lower.contains("new state: disabled") {
        return (true, "Desactivada para este usuario".to_string());
    }
    let msg = if lower.contains("not installed") {
        "La app no está instalada para este usuario.".to_string()
    } else if lower.contains("securityexception") || lower.contains("permission denial") {
        "El dispositivo denegó el permiso. Prueba a desinstalarla o revisa la depuración USB (ajustes de seguridad).".to_string()
    } else if text.trim().is_empty() {
        "El dispositivo no respondió.".to_string()
    } else {
        format!("No se pudo desactivar: {}", short(&text))
    };
    (false, msg)
}

fn parse_enable(out: &crate::adb::CmdOutput) -> (bool, String) {
    let text = out.combined();
    let lower = text.to_lowercase();
    if lower.contains("new state: enabled") {
        return (true, "Reactivada".to_string());
    }
    if text.trim().is_empty()
        || lower.contains("new state:")
            && !lower.contains("disabled")
    {
        return (true, "Reactivada".to_string());
    }
    (false, format!("No se pudo reactivar: {}", short(&text)))
}

fn parse_restore(out: &crate::adb::CmdOutput) -> (bool, String) {
    let text = out.combined();
    let lower = text.to_lowercase();
    if lower.contains("installed for user") || lower.contains("success") {
        return (true, "Restaurada para este usuario".to_string());
    }
    if lower.contains("unknown") || lower.contains("can't find service") || lower.contains("does not exist") {
        return (false, "FALLBACK".to_string());
    }
    let msg = if lower.contains("not installed") || lower.contains("unable to find") {
        "El dispositivo no encuentra el paquete original (quizá no se puede restaurar en esta ROM).".to_string()
    } else if text.trim().is_empty() {
        "El dispositivo no respondió.".to_string()
    } else {
        format!("No se pudo restaurar: {}", short(&text))
    };
    (false, msg)
}

/// Ejecuta una acción con todas las salvaguardas. `force` indica que el usuario
/// confirmó explícitamente apps con advertencia o sin catalogar.
pub fn perform(
    state: &AppState,
    serial: &str,
    user: i32,
    force: bool,
    brand_key: &str,
    classifier: &Classifier,
    package: &str,
    action: &str,
) -> ActionResult {
    let cls = classifier.classify(package, true, brand_key);
    let level = cls.level.as_str();

    if !valid_package(package) {
        return result(package, action, level, false, "Nombre de paquete inválido.");
    }
    if user < 0 {
        return result(package, action, level, false, "Usuario inválido.");
    }

    match action {
        "uninstall" => {
            if level == "protected" {
                return result(
                    package,
                    action,
                    level,
                    false,
                    "Protegida: es un componente crítico y no se puede desinstalar desde esta app.",
                );
            }
            if level == "disable_only" {
                return result(
                    package,
                    action,
                    level,
                    false,
                    "Marcada como «solo desactivar»: desactívala en lugar de desinstalarla.",
                );
            }
            if (level == "warning" || level == "unknown") && !force {
                return result(
                    package,
                    action,
                    level,
                    false,
                    "Requiere confirmación explícita antes de desinstalar.",
                );
            }
            let cmd = format!("pm uninstall --user {user} {package}");
            match state.shell(serial, &cmd, 90) {
                Ok(out) => {
                    let (ok, msg) = parse_uninstall(&out);
                    if !ok && out.combined().to_lowercase().contains("unauthorized") {
                        result(package, action, level, false, friendly_adb_error(&out.combined()))
                    } else {
                        result(package, action, level, ok, msg)
                    }
                }
                Err(e) => result(package, action, level, false, friendly_adb_error(&e)),
            }
        }
        "disable" => {
            if level == "protected" {
                return result(
                    package,
                    action,
                    level,
                    false,
                    "Protegida: es un componente crítico y no se puede desactivar desde esta app.",
                );
            }
            let cmd = format!("pm disable-user --user {user} {package}");
            match state.shell(serial, &cmd, 60) {
                Ok(out) => {
                    let (ok, msg) = parse_disable(&out);
                    result(package, action, level, ok, msg)
                }
                Err(e) => result(package, action, level, false, friendly_adb_error(&e)),
            }
        }
        "enable" => {
            let cmd = format!("pm enable --user {user} {package}");
            match state.shell(serial, &cmd, 60) {
                Ok(out) => {
                    let (ok, msg) = parse_enable(&out);
                    result(package, action, level, ok, msg)
                }
                Err(e) => result(package, action, level, false, friendly_adb_error(&e)),
            }
        }
        "restore" => {
            let cmd = format!("cmd package install-existing --user {user} {package}");
            let first = state.shell(serial, &cmd, 90);
            let out = match first {
                Ok(o) => {
                    let (ok, msg) = parse_restore(&o);
                    if ok {
                        return result(package, action, level, true, msg);
                    }
                    if msg == "FALLBACK" {
                        let cmd2 = format!("pm install-existing --user {user} {package}");
                        match state.shell(serial, &cmd2, 90) {
                            Ok(o2) => {
                                let (ok2, msg2) = parse_restore(&o2);
                                if !ok2 && msg2 == "FALLBACK" {
                                    result(package, action, level, false, "El dispositivo no soporta restaurar desde aquí.")
                                } else {
                                    result(package, action, level, ok2, msg2)
                                }
                            }
                            Err(e) => result(package, action, level, false, friendly_adb_error(&e)),
                        }
                    } else {
                        result(package, action, level, false, msg)
                    }
                }
                Err(e) => result(package, action, level, false, friendly_adb_error(&e)),
            };
            out
        }
        other => result(
            package,
            other,
            level,
            false,
            format!("Acción desconocida: {other}"),
        ),
    }
}
