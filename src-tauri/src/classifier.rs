//! Motor de clasificación: componentes críticos + base de datos curada +
//! heurísticas para apps no catalogadas.

use std::collections::HashMap;
use std::path::Path;

use regex::Regex;
use serde::{Deserialize, Serialize};

#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct DbEntry {
    pub package: String,
    #[serde(rename = "match", default)]
    pub match_kind: Option<String>,
    #[serde(default)]
    pub brands: Vec<String>,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub category: String,
    pub level: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Deserialize)]
struct DbFile {
    #[serde(default)]
    version: String,
    #[serde(default)]
    updated: String,
    entries: Vec<DbEntry>,
}

#[derive(Clone, Serialize, Debug)]
pub struct Classification {
    /// removable | warning | disable_only | protected | unknown | user
    pub level: String,
    pub name: String,
    pub category: String,
    pub note: String,
    /// db | critical | heuristic
    pub source: String,
    pub in_db: bool,
    /// uninstall | disable | none
    pub suggested_action: String,
}

pub struct Classifier {
    pub version: String,
    pub updated: String,
    pub total_entries: usize,
    pub brands: Vec<String>,
    entries: Vec<DbEntry>,
    exact: HashMap<String, Vec<usize>>,
    prefixes: Vec<(String, usize)>,
    regexes: Vec<(Regex, usize)>,
}

fn is_valid_level(level: &str) -> bool {
    matches!(level, "removable" | "warning" | "disable_only" | "protected")
}

impl Classifier {
    pub fn load(path: &Path) -> Result<Classifier, String> {
        let text = std::fs::read_to_string(path)
            .map_err(|e| format!("No se pudo leer la base de datos de bloatware ({}): {e}", path.display()))?;
        let file: DbFile = serde_json::from_str(&text)
            .map_err(|e| format!("La base de datos de bloatware tiene un formato inválido: {e}"))?;

        let mut entries = Vec::new();
        let mut exact: HashMap<String, Vec<usize>> = HashMap::new();
        let mut prefixes: Vec<(String, usize)> = Vec::new();
        let mut regexes: Vec<(Regex, usize)> = Vec::new();
        let mut brands: Vec<String> = Vec::new();

        for raw in file.entries {
            if !is_valid_level(&raw.level) || raw.package.trim().is_empty() {
                continue;
            }
            let kind = raw.match_kind.clone().unwrap_or_else(|| "exact".to_string());
            let idx = entries.len();
            match kind.as_str() {
                "prefix" => prefixes.push((raw.package.clone(), idx)),
                "regex" => match Regex::new(&raw.package) {
                    Ok(re) => regexes.push((re, idx)),
                    Err(_) => continue,
                },
                _ => exact.entry(raw.package.clone()).or_default().push(idx),
            }
            for b in &raw.brands {
                if !brands.contains(b) {
                    brands.push(b.clone());
                }
            }
            entries.push(raw);
        }
        // Los prefijos más largos (más específicos) primero.
        prefixes.sort_by(|a, b| b.0.len().cmp(&a.0.len()));
        brands.sort();

        Ok(Classifier {
            version: file.version,
            updated: file.updated,
            total_entries: entries.len(),
            brands,
            entries,
            exact,
            prefixes,
            regexes,
        })
    }

    fn brand_ok(entry: &DbEntry, brand_key: &str) -> bool {
        entry.brands.is_empty() || entry.brands.iter().any(|b| b == brand_key)
    }

    fn pick<'a>(&'a self, idxs: &[usize], brand_key: &str) -> Option<&'a DbEntry> {
        // Preferimos la entrada con marca específica sobre la genérica.
        let mut fallback = None;
        for &i in idxs {
            let e = &self.entries[i];
            if Self::brand_ok(e, brand_key) {
                if !e.brands.is_empty() {
                    return Some(e);
                }
                if fallback.is_none() {
                    fallback = Some(e);
                }
            }
        }
        fallback
    }

    fn match_entry(&self, package: &str, brand_key: &str) -> Option<&DbEntry> {
        if let Some(idxs) = self.exact.get(package) {
            if let Some(e) = self.pick(idxs, brand_key) {
                return Some(e);
            }
        }
        for (prefix, idx) in &self.prefixes {
            if package.starts_with(prefix.as_str()) && Self::brand_ok(&self.entries[*idx], brand_key) {
                return Some(&self.entries[*idx]);
            }
        }
        for (re, idx) in &self.regexes {
            if re.is_match(package) && Self::brand_ok(&self.entries[*idx], brand_key) {
                return Some(&self.entries[*idx]);
            }
        }
        None
    }

    /// Classifica un paquete: crítico -> base de datos -> heurística.
    pub fn classify(&self, package: &str, system: bool, brand_key: &str) -> Classification {
        if let Some(reason) = critical_reason(package, brand_key) {
            return Classification {
                level: "protected".into(),
                name: "Componente crítico del sistema".into(),
                category: "Sistema".into(),
                note: reason.into(),
                source: "critical".into(),
                in_db: false,
                suggested_action: "none".into(),
            };
        }
        if let Some(entry) = self.match_entry(package, brand_key) {
            let suggested = match entry.level.as_str() {
                "removable" | "warning" => "uninstall",
                "disable_only" => "disable",
                _ => "none",
            };
            return Classification {
                level: entry.level.clone(),
                name: entry.name.clone(),
                category: if entry.category.is_empty() {
                    "Sin categoría".into()
                } else {
                    entry.category.clone()
                },
                note: entry.note.clone(),
                source: "db".into(),
                in_db: true,
                suggested_action: suggested.into(),
            };
        }
        if !system {
            Classification {
                level: "user".into(),
                name: String::new(),
                category: "Usuario".into(),
                note: "App instalada por el usuario. No es bloatware; puedes desinstalarla si ya no la quieres."
                    .into(),
                source: "heuristic".into(),
                in_db: false,
                suggested_action: "uninstall".into(),
            }
        } else {
            Classification {
                level: "unknown".into(),
                name: String::new(),
                category: "Sin catalogar".into(),
                note: "App de sistema no catalogada para esta marca. Puedes desactivarla o desinstalarla para tu usuario, pero investiga antes: podría ser necesaria en tu modelo."
                    .into(),
                source: "heuristic".into(),
                in_db: false,
                suggested_action: "none".into(),
            }
        }
    }
}

/// Lista fija de componentes que NUNCA deben tocarse (romperían el arranque o
/// funciones básicas). Se aplica siempre, incluso si la base de datos falla.
const CRITICAL_EXACT: &[&str] = &[
    "android",
    "com.android.systemui",
    "com.android.settings",
    "com.android.phone",
    "com.android.server.telecom",
    "com.android.shell",
    "com.android.packageinstaller",
    "com.google.android.packageinstaller",
    "com.android.permissioncontroller",
    "com.google.android.permissioncontroller",
    "com.android.providers.settings",
    "com.android.providers.telephony",
    "com.android.providers.media",
    "com.android.providers.media.module",
    "com.android.providers.contacts",
    "com.android.providers.blockednumber",
    "com.android.providers.userdictionary",
    "com.android.providers.downloads",
    "com.android.externalstorage",
    "com.android.mtp",
    "com.android.documentsui",
    "com.android.bluetooth",
    "com.android.keychain",
    "com.android.certinstaller",
    "com.android.localtransport",
    "com.android.webview",
    "com.google.android.webview",
    "com.android.inputmethod.latin",
    "com.google.android.inputmethod.latin",
    "com.android.launcher3",
    "com.android.launcher",
    "com.google.android.apps.nexuslauncher",
    "com.android.dialer",
    "com.google.android.dialer",
    "com.android.contacts",
    "com.google.android.contacts",
    "com.android.mms.service",
    "com.android.cellbroadcastreceiver",
    "com.android.cellbroadcastservice",
    "com.google.android.cellbroadcastreceiver",
    "com.android.emergency",
    "com.android.se",
    "com.android.dynsystem",
    "com.android.ons",
    "com.android.managedprovisioning",
    "com.android.captiveportallogin",
    "com.android.vpndialogs",
    "com.android.sdksandbox",
    "com.android.rkpdapp",
    "com.android.wallpaperbackup",
    "com.android.sharedstoragebackup",
    "com.android.calllogbackup",
    "com.android.backupconfirm",
    "com.android.proxyhandler",
    "com.android.pacprocessor",
    "com.android.wifi.resources",
    "com.android.camera2",
    "com.android.camera",
    "com.google.android.gms",
    "com.google.android.gsf",
    "com.android.vending",
    "com.google.android.ext.services",
    "com.google.android.ext.shared",
    "com.google.android.modulemetadata",
    "com.google.android.providers.gsf",
    "com.google.android.setupwizard",
    "com.android.setupwizard",
];

const CRITICAL_PREFIXES: &[&str] = &["com.android.providers.", "com.android.internal."];

/// Críticos propios de cada OEM (launcher, teléfono, teclado, permisos...).
fn oem_critical(package: &str, brand_key: &str) -> bool {
    let list: &[&str] = match brand_key {
        "samsung" => &[
            "com.sec.android.app.launcher",
            "com.samsung.android.dialer",
            "com.samsung.android.incallui",
            "com.samsung.android.app.telephonyui",
            "com.samsung.android.honeyboard",
            "com.sec.android.app.SecSetupWizard",
        ],
        "xiaomi" => &[
            "com.miui.home",
            "com.miui.securitycenter",
            "com.miui.securitycore",
            "com.lbe.security.miui",
        ],
        "huawei" => &[
            "com.huawei.android.launcher",
            "com.huawei.systemmanager",
            "com.huawei.camera",
            "com.huawei.hms",
            "com.huawei.hwid",
            "com.huawei.phone",
        ],
        "honor" => &[
            "com.hihonor.android.launcher",
            "com.hihonor.systemmanager",
            "com.hihonor.id",
            "com.hihonor.hms",
        ],
        "oppo" | "realme" | "oneplus" => &[
            "com.oppo.launcher",
            "com.coloros.safecenter",
            "com.coloros.phonemanager",
            "com.oplus.safecenter",
            "com.oplus.securitypermission",
            "com.oplus.launcher",
        ],
        "vivo" => &["com.bbk.launcher2", "com.iqoo.secure", "com.vivo.abe"],
        "motorola" => &["com.motorola.launcher3", "com.motorola.launcher"],
        "lg" => &["com.lge.launcher3"],
        "sony" => &["com.sonyericsson.home"],
        "nokia" => &["com.hmdglobal.app.launcher"],
        "asus" => &["com.asus.launcher3"],
        _ => &[],
    };
    list.contains(&package)
}

/// Devuelve el motivo si el paquete es un componente crítico que nunca debe
/// tocarse.
pub fn critical_reason(package: &str, brand_key: &str) -> Option<&'static str> {
    if CRITICAL_EXACT.contains(&package) {
        return Some("Componente esencial de Android (SystemUI, Ajustes, teléfono, Play services...). No debe tocarse.");
    }
    if CRITICAL_PREFIXES.iter().any(|p| package.starts_with(p)) {
        return Some("Proveedor interno de Android. No debe tocarse.");
    }
    if oem_critical(package, brand_key) {
        return Some("Componente esencial de tu marca (launcher, teléfono, teclado o gestor de permisos). No debe tocarse.");
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn load() -> Classifier {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("bloatware.json");
        Classifier::load(&path).expect("la base de datos debe cargar")
    }

    #[test]
    fn db_loads_with_entries() {
        let c = load();
        assert!(c.total_entries > 200, "entradas: {}", c.total_entries);
    }

    #[test]
    fn critical_components_are_always_protected() {
        let c = load();
        for pkg in ["com.android.systemui", "com.android.settings", "com.google.android.gms", "com.android.vending"] {
            assert_eq!(c.classify(pkg, true, "generic").level, "protected", "{pkg}");
        }
        assert_eq!(c.classify("com.sec.android.app.launcher", true, "samsung").level, "protected");
        assert_eq!(c.classify("com.miui.securitycenter", true, "xiaomi").level, "protected");
        assert_eq!(c.classify("com.sec.android.app.launcher", true, "xiaomi").level, "unknown");
    }

    #[test]
    fn curated_entries_match() {
        let c = load();
        let bixby = c.classify("com.samsung.android.bixby.agent", true, "samsung");
        assert_eq!(bixby.level, "removable");
        assert_eq!(bixby.suggested_action, "uninstall");

        assert_eq!(c.classify("com.facebook.katana", true, "motorola").level, "removable");

        let msa = c.classify("com.miui.msa.global", true, "xiaomi");
        assert_eq!(msa.level, "removable");
        // Entrada con marca específica no aplica a otra marca
        assert_eq!(c.classify("com.miui.msa.global", true, "samsung").level, "unknown");
    }

    #[test]
    fn prefix_regex_and_suggestion() {
        let c = load();
        let knox = c.classify("com.samsung.android.knox.containercore", true, "samsung");
        assert_eq!(knox.level, "disable_only");
        assert_eq!(knox.suggested_action, "disable");

        assert_eq!(c.classify("com.vodafone.android", true, "generic").level, "warning");
        assert_eq!(c.classify("com.mcafee.security.safefamily", true, "generic").level, "removable");
        assert_eq!(c.classify("com.motorola.ccc.ota", true, "motorola").level, "protected");
    }

    #[test]
    fn heuristics_for_unlisted_packages() {
        let c = load();
        let sys = c.classify("com.fabricante.appdesconocida", true, "generic");
        assert_eq!(sys.level, "unknown");
        assert_eq!(sys.suggested_action, "none");
        let usr = c.classify("org.ejemplo.miapp", false, "generic");
        assert_eq!(usr.level, "user");
    }

    #[test]
    fn user_catalog_overrides_and_skips_invalid_entries() {
        // Un catálogo personalizado (bloatware.json en la carpeta de datos) debe
        // cargar igual que el incluido y descartar entradas inválidas sin romperse.
        let dir = std::env::temp_dir().join("adb-debloater-test-catalog");
        let _ = std::fs::create_dir_all(&dir);
        let path = dir.join("bloatware.json");
        let json = r#"{
            "version": "test-1",
            "updated": "2026-01-01",
            "entries": [
                { "package": "com.ejemplo.miapp", "level": "removable", "name": "Mi app", "category": "Test" },
                { "package": "com.ejemplo.invalida", "level": "nivel-inventado" },
                { "package": "", "level": "removable" },
                { "package": "(regex-invalido[", "level": "removable", "match": "regex" }
            ]
        }"#;
        std::fs::write(&path, json).expect("escribir catálogo de prueba");
        let c = Classifier::load(&path).expect("el catálogo de prueba debe cargar");
        assert_eq!(c.version, "test-1");
        assert_eq!(c.total_entries, 1, "las entradas inválidas se descartan");
        let cls = c.classify("com.ejemplo.miapp", false, "generic");
        assert_eq!(cls.level, "removable");
        assert_eq!(cls.name, "Mi app");
        let _ = std::fs::remove_file(&path);
    }
}
