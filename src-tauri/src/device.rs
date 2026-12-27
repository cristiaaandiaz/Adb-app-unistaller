//! Información del dispositivo Android y detección de marca.

use regex::Regex;
use serde::Serialize;

use crate::state::AppState;

#[derive(Clone, Serialize, Debug)]
pub struct UserInfo {
    pub id: i32,
    pub name: String,
    pub running: bool,
}

#[derive(Clone, Serialize, Debug)]
pub struct DeviceInfo {
    pub serial: String,
    pub manufacturer: String,
    pub brand: String,
    pub model: String,
    pub marketing_name: String,
    pub android_version: String,
    pub sdk: i32,
    pub abi: String,
    pub build_id: String,
    /// Marca normalizada: samsung, xiaomi, motorola, huawei, ... o "generic".
    pub brand_key: String,
    pub current_user: i32,
    pub users: Vec<UserInfo>,
    pub is_miui: bool,
    pub is_hyperos: bool,
    pub is_oneui: bool,
    pub is_coloros: bool,
    pub is_emui: bool,
    pub is_originos: bool,
    pub is_wireless: bool,
}

const PROPS: &[&str] = &[
    "ro.product.manufacturer",
    "ro.product.brand",
    "ro.product.model",
    "ro.product.marketname",
    "ro.build.version.release",
    "ro.build.version.sdk",
    "ro.product.cpu.abi",
    "ro.build.display.id",
    "ro.miui.ui.version.name",
    "ro.mi.os.version.name",
    "ro.build.version.oplusrom",
    "ro.build.version.emui",
    "ro.build.version.oneui",
    "ro.build.characteristics",
];

const PROP_MANUFACTURER: usize = 0;
const PROP_BRAND: usize = 1;
const PROP_MODEL: usize = 2;
const PROP_MARKETING: usize = 3;
const PROP_ANDROID: usize = 4;
const PROP_SDK: usize = 5;
const PROP_ABI: usize = 6;
const PROP_BUILD: usize = 7;
const PROP_MIUI: usize = 8;
const PROP_HYPEROS: usize = 9;
const PROP_COLOROS: usize = 10;
const PROP_EMUI: usize = 11;
const PROP_ONEUI: usize = 12;
const PROP_CHARACTERISTICS: usize = 13;

/// Convierte errores crudos de adb en mensajes claros en español.
pub fn friendly_adb_error(raw: &str) -> String {
    let lower = raw.to_lowercase();
    if lower.contains("unauthorized") {
        "El dispositivo no ha autorizado la depuración USB. Desbloquéalo y acepta el aviso «¿Permitir depuración USB?».".to_string()
    } else if lower.contains("offline") {
        "El dispositivo aparece desconectado (offline). Reconecta el cable USB o reinicia la depuración USB.".to_string()
    } else if lower.contains("not found") || lower.contains("no devices") {
        "El dispositivo ya no está conectado. Revisa el cable USB.".to_string()
    } else if lower.contains("closed") {
        "Se perdió la conexión con el dispositivo.".to_string()
    } else {
        format!("Error de ADB: {}", raw.trim())
    }
}

/// Normaliza la marca a una clave usada por la base de datos y la UI.
pub fn brand_key(manufacturer: &str, brand: &str, model: &str) -> String {
    let hay = format!("{} {} {}", manufacturer, brand, model).to_lowercase();
    let rules: &[(&str, &str)] = &[
        ("samsung", "samsung"),
        ("xiaomi", "xiaomi"),
        ("redmi", "xiaomi"),
        ("poco", "xiaomi"),
        ("blackshark", "xiaomi"),
        ("google", "google"),
        ("motorola", "motorola"),
        ("huawei", "huawei"),
        ("honor", "honor"),
        ("hihonor", "honor"),
        ("oneplus", "oneplus"),
        ("oppo", "oppo"),
        ("realme", "realme"),
        ("vivo", "vivo"),
        ("iqoo", "vivo"),
        ("hmd global", "nokia"),
        ("nokia", "nokia"),
        ("lge", "lg"),
        ("lg electronics", "lg"),
        ("sony", "sony"),
        ("zte", "zte"),
        ("tcl", "tcl"),
        ("alcatel", "tcl"),
        ("asus", "asus"),
        ("lenovo", "lenovo"),
        ("tecno", "tecno"),
        ("infinix", "infinix"),
        ("itel", "itel"),
        ("wiko", "wiko"),
        ("nothing", "nothing"),
        ("fairphone", "fairphone"),
        ("amazon", "amazon"),
        ("meizu", "meizu"),
    ];
    for (needle, key) in rules {
        if hay.contains(needle) {
            return key.to_string();
        }
    }
    "generic".to_string()
}

fn parse_users(text: &str) -> Vec<UserInfo> {
    let re = Regex::new(r"UserInfo\{(\d+):([^:}]*)(?::[^}]*)?\}\s*(running)?").unwrap();
    let mut users = Vec::new();
    for cap in re.captures_iter(text) {
        let id: i32 = cap[1].parse().unwrap_or(0);
        let name = cap[2].trim().to_string();
        let running = cap.get(3).is_some();
        users.push(UserInfo { id, name, running });
    }
    users
}

/// Lee toda la información del dispositivo con las mínimas llamadas adb.
pub fn info(state: &AppState, serial: &str) -> Result<DeviceInfo, String> {
    let cmd = PROPS
        .iter()
        .map(|p| format!("getprop {p}"))
        .collect::<Vec<_>>()
        .join("; ");
    let out = state.shell(serial, &cmd, 30)?;
    if !out.success && out.stdout.trim().is_empty() {
        return Err(friendly_adb_error(&out.combined()));
    }
    let lines: Vec<String> = out.stdout.lines().map(|l| l.trim().to_string()).collect();
    let get = |i: usize| lines.get(i).cloned().unwrap_or_default();

    let manufacturer = get(PROP_MANUFACTURER);
    let brand = get(PROP_BRAND);
    let model = get(PROP_MODEL);
    let marketing_name = get(PROP_MARKETING);
    let android_version = get(PROP_ANDROID);
    let sdk: i32 = get(PROP_SDK).parse().unwrap_or(0);
    let abi = get(PROP_ABI);
    let build_id = get(PROP_BUILD);
    let miui = get(PROP_MIUI);
    let hyperos = get(PROP_HYPEROS);
    let coloros = get(PROP_COLOROS);
    let emui = get(PROP_EMUI);
    let oneui = get(PROP_ONEUI);
    let characteristics = get(PROP_CHARACTERISTICS);

    let brand_key = brand_key(&manufacturer, &brand, &model);

    // Usuario actual
    let current_user = state
        .shell(serial, "am get-current-user", 15)
        .ok()
        .and_then(|o| o.stdout.trim().parse::<i32>().ok())
        .unwrap_or(0);

    // Lista de usuarios (perfiles, segundo espacio, carpeta segura...)
    let users = state
        .shell(serial, "pm list users", 15)
        .ok()
        .map(|o| parse_users(&o.stdout))
        .filter(|u| !u.is_empty())
        .unwrap_or_else(|| {
            vec![UserInfo {
                id: current_user,
                name: "Principal".to_string(),
                running: true,
            }]
        });

    let is_miui = !miui.is_empty() || brand_key == "xiaomi";
    let is_hyperos = !hyperos.is_empty();
    let is_oneui = !oneui.is_empty() || brand_key == "samsung";
    let is_coloros = !coloros.is_empty()
        || matches!(brand_key.as_str(), "oppo" | "realme" | "oneplus");
    let is_emui = !emui.is_empty() || brand_key == "huawei";
    let is_originos = brand_key == "vivo";
    let _ = characteristics;

    Ok(DeviceInfo {
        serial: serial.to_string(),
        manufacturer,
        brand,
        model,
        marketing_name,
        android_version,
        sdk,
        abi,
        build_id,
        brand_key,
        current_user,
        users,
        is_miui,
        is_hyperos,
        is_oneui,
        is_coloros,
        is_emui,
        is_originos,
        is_wireless: serial.contains(':') && !serial.starts_with("emulator-"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn brand_key_normalizes_oem_names() {
        assert_eq!(brand_key("Samsung", "samsung", "SM-A525F"), "samsung");
        assert_eq!(brand_key("Xiaomi", "Redmi", "2201117PY"), "xiaomi");
        assert_eq!(brand_key("Google", "google", "Pixel 6"), "google");
        assert_eq!(brand_key("HMD GLOBAL", "NOKIA", "NR_2"), "nokia");
        assert_eq!(brand_key("UnknownBrand", "xyz", "abc"), "generic");
    }

    #[test]
    fn friendly_adb_error_maps_known_cases() {
        assert!(friendly_adb_error("adb: device unauthorized").contains("no ha autorizado"));
        assert!(friendly_adb_error("device offline").contains("desconectado"));
        assert!(friendly_adb_error("error: no devices/emulators found").contains("ya no está conectado"));
        assert!(friendly_adb_error("connection closed").contains("perdió la conexión"));
        // Caso desconocido: incluye el texto original para depuración.
        let msg = friendly_adb_error("weird error xyz");
        assert!(msg.starts_with("Error de ADB:"));
        assert!(msg.contains("weird error xyz"));
    }

    #[test]
    fn parses_pm_list_users() {
        // Formato real de `pm list users`: « running» va fuera de las llaves.
        let sample = "\
Users:
UserInfo{0:Principal:13} running
UserInfo{10:Segundo espacio:14}
UserInfo{11:Invitado:12}
";
        let users = parse_users(sample);
        assert_eq!(users.len(), 3);
        assert_eq!(users[0].id, 0);
        assert_eq!(users[0].name, "Principal");
        assert!(users[0].running);
        assert_eq!(users[1].id, 10);
        assert!(!users[1].running);
        assert_eq!(users[2].name, "Invitado");
    }

    #[test]
    fn parses_users_without_running_flag() {
        let users = parse_users("UserInfo{0:Principal:0}\n");
        assert_eq!(users.len(), 1);
        assert!(!users[0].running);
    }
}

