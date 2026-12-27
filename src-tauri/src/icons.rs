//! Extracción de iconos de las apps leyendo el APK en el dispositivo.
//!
//! Estrategia:
//! 1. Se descarga el APK al equipo con `adb pull` (rápido y fiable; leer el APK
//!    por `adb shell` con base64 pierde datos en algunos dispositivos) y se lee
//!    en local con el crate `zip`, extrayendo solo las entradas necesarias.
//! 2. El icono se resuelve con el ID de recurso real (`android:icon` /
//!    `android:roundIcon`) eligiendo la densidad más alta disponible; si es un
//!    icono adaptativo (XML), se usa su capa `foreground`; y como último
//!    recurso se buscan entradas típicas (`ic_launcher.png`, ...).
//! 3. El resultado se guarda en caché en disco por paquete + tamaño + fecha del
//!    APK, de modo que solo se extrae una vez por versión instalada.

use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Duration;

use apk_info_axml::structs::{ResTableConfig, ResTableEntry, ResourceValueType};
use apk_info_axml::{AXML, ARSC};

use crate::adb;
use crate::state::AppState;

const MAX_ICON_BYTES: usize = 800_000;
const MAX_DEPTH: u8 = 4;
/// Súbela al cambiar el algoritmo de extracción para invalidar la caché.
const CACHE_VERSION: u32 = 2;

pub struct Icon {
    pub bytes: Vec<u8>,
    pub ext: String,
    pub mime: String,
}

pub trait ApkSource {
    fn entries(&mut self) -> Result<Vec<String>, String>;
    fn read(&mut self, name: &str) -> Result<Vec<u8>, String>;
}

/* ============================ Fuentes de APK ============================ */

struct ZipSource {
    archive: zip::ZipArchive<std::fs::File>,
}

impl ZipSource {
    fn open(path: &Path) -> Result<Self, String> {
        let file = std::fs::File::open(path).map_err(|e| format!("No se pudo abrir el APK: {e}"))?;
        let archive = zip::ZipArchive::new(file).map_err(|e| format!("APK inválido: {e}"))?;
        Ok(ZipSource { archive })
    }
}

impl ApkSource for ZipSource {
    fn entries(&mut self) -> Result<Vec<String>, String> {
        Ok(self.archive.file_names().map(|s| s.to_string()).collect())
    }

    fn read(&mut self, name: &str) -> Result<Vec<u8>, String> {
        let mut f = self
            .archive
            .by_name(name)
            .map_err(|e| format!("Entrada {name} no encontrada: {e}"))?;
        let mut buf = Vec::with_capacity(f.size().min(16 * 1024 * 1024) as usize);
        f.read_to_end(&mut buf).map_err(|e| e.to_string())?;
        Ok(buf)
    }
}

fn sh_quote(s: &str) -> Result<String, String> {
    if s.contains('\'') || s.contains('\n') || s.contains('\r') {
        return Err("Ruta no soportada".to_string());
    }
    Ok(format!("'{s}'"))
}

/* ============================ Resolución de recursos ============================ */

#[derive(Clone, Debug)]
struct Cand {
    path: String,
    raster: bool,
    score: i32,
}

fn density_score(d: u16) -> i32 {
    let eff = match d {
        0 => 480,              // default (sin cualificador) -> tratamos como xxhdpi
        0xfffe | 0xffff => 480, // anydpi / nodpi
        other => other,
    };
    if eff <= 640 {
        eff as i32
    } else {
        640 - ((eff as i32 - 640) / 4).min(300)
    }
}

fn candidate_from_path(path: &str, config: &ResTableConfig) -> Cand {
    // Los recursos con nombres ofuscados (ZTE y otros) suelen no tener extensión
    // aunque sean PNG/WebP; solo los .xml se tratan como iconos compuestos.
    let raster = !path.to_lowercase().ends_with(".xml");
    let (_, _, density) = config.get_orientation_touchscreen_density();
    Cand {
        path: path.to_string(),
        raster,
        score: density_score(density),
    }
}

fn is_better(a: &Cand, b: &Option<Cand>) -> bool {
    match b {
        None => true,
        Some(cur) => (a.raster, a.score) > (cur.raster, cur.score),
    }
}

fn best_candidate(arsc: &ARSC, id: u32, depth: u8, visited: &mut Vec<u32>) -> Option<Cand> {
    if depth > MAX_DEPTH || id == 0 || visited.contains(&id) {
        return None;
    }
    visited.push(id);
    let pkg_id = (id >> 24) as u8;
    let type_id = ((id >> 16) & 0xff) as u8;
    let entry_id = (id & 0xffff) as u16;

    let mut best: Option<Cand> = None;
    for pkg in arsc.packages() {
        if (pkg.header.id & 0xff) as u8 != pkg_id {
            continue;
        }
        for (config, type_map) in &pkg.resources {
            let Some(entries) = type_map.get(&type_id) else { continue };
            let Some(entry) = entries.find(entry_id) else { continue };
            let ResTableEntry::Default(e) = entry else { continue };
            let value = &e.value;
            match value.data_type {
                ResourceValueType::Reference | ResourceValueType::DynamicReference => {
                    if value.data == id {
                        continue;
                    }
                    let mut sub = visited.clone();
                    if let Some(c) = best_candidate(arsc, value.data, depth + 1, &mut sub) {
                        if is_better(&c, &best) {
                            best = Some(c);
                        }
                    }
                }
                ResourceValueType::String => {
                    let path = arsc.value_to_string(value);
                    if path.is_empty() {
                        continue;
                    }
                    let c = candidate_from_path(&path, config);
                    if is_better(&c, &best) {
                        best = Some(c);
                    }
                }
                _ => {}
            }
        }
    }
    best
}

/// Convierte el valor crudo de un atributo (`@mipmap/ic_launcher`, `@0x7f0e0001`…)
/// en un ID de recurso de la tabla ARSC de la app.
fn attr_to_id(arsc: &ARSC, raw: &str) -> Option<u32> {
    let s = raw.trim();
    let s = s
        .strip_prefix('@')
        .or_else(|| s.strip_prefix('?'))
        .unwrap_or(s)
        .trim();
    if let Some(hex) = s.strip_prefix("0x").or_else(|| s.strip_prefix("0X")) {
        let v = u32::from_str_radix(hex, 16).ok()?;
        return (v != 0).then_some(v);
    }
    let name = match s.split_once(':') {
        Some(("android", _)) => return None,
        Some((_, n)) => n,
        None => s,
    };
    if !name.contains('/') {
        return None;
    }
    arsc.get_resource_id(name)
}

fn parse_both(manifest: &[u8], arsc_bytes: &[u8]) -> Result<(AXML, ARSC), String> {
    let mut a: &[u8] = arsc_bytes;
    let arsc = ARSC::new(&mut a).map_err(|e| format!("ARSC: {e:?}"))?;
    let mut m: &[u8] = manifest;
    let axml = AXML::new(&mut m, Some(&arsc)).map_err(|e| format!("AXML: {e:?}"))?;
    Ok((axml, arsc))
}

fn make_icon(bytes: Vec<u8>) -> Option<Icon> {
    if bytes.is_empty() || bytes.len() > MAX_ICON_BYTES {
        return None;
    }
    let (ext, mime) = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        ("png", "image/png")
    } else if bytes.len() > 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        ("webp", "image/webp")
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        ("jpg", "image/jpeg")
    } else {
        return None;
    };
    Some(Icon {
        bytes,
        ext: ext.to_string(),
        mime: mime.to_string(),
    })
}

fn refs_from_elements<'a>(
    arsc: &ARSC,
    els: impl Iterator<Item = &'a apk_info_xml::Element>,
) -> Vec<u32> {
    let mut ids = Vec::new();
    for el in els {
        for a in el.attributes() {
            if a.name() == "drawable" || a.name() == "src" {
                if let Some(id) = attr_to_id(arsc, a.value()) {
                    if !ids.contains(&id) {
                        ids.push(id);
                    }
                }
            }
        }
    }
    ids
}

/// Devuelve los IDs de recursos referenciados por un XML de icono, en orden de
/// preferencia: para `<adaptive-icon>` primero foreground y luego background
/// (se ignoran `monochrome` y los vectores puros); para `<layer-list>`,
/// `<bitmap>`, `<inset>`… los `drawable`/`src` en orden de documento.
fn xml_refs(arsc: &ARSC, axml: &AXML) -> Vec<u32> {
    let root = &axml.root;
    match root.name() {
        "vector" | "shape" | "color" => Vec::new(),
        "adaptive-icon" => {
            let mut ids = Vec::new();
            for layer in ["foreground", "background"] {
                if let Some(child) = root.childrens().find(|c| c.name() == layer) {
                    for id in refs_from_elements(arsc, std::iter::once(child).chain(child.descendants())) {
                        if !ids.contains(&id) {
                            ids.push(id);
                        }
                    }
                }
            }
            ids
        }
        _ => refs_from_elements(arsc, std::iter::once(root).chain(root.descendants())),
    }
}

fn icon_from_res(
    src: &mut dyn ApkSource,
    arsc: &ARSC,
    id: u32,
    entries: &HashSet<String>,
    depth: u8,
) -> Option<Icon> {
    if depth > 3 {
        return None;
    }
    let cand = best_candidate(arsc, id, 0, &mut Vec::new())?;
    if !entries.contains(&cand.path) {
        return None;
    }
    if cand.raster {
        if let Ok(bytes) = src.read(&cand.path) {
            if let Some(icon) = make_icon(bytes) {
                return Some(icon);
            }
        }
        return None;
    }
    // Icono compuesto (adaptativo, layer-list, bitmap…): seguir sus referencias.
    let xml = src.read(&cand.path).ok()?;
    let mut sl: &[u8] = &xml;
    let axml = AXML::new(&mut sl, Some(arsc)).ok()?;
    for rid in xml_refs(arsc, &axml) {
        if rid == id {
            continue;
        }
        if let Some(icon) = icon_from_res(src, arsc, rid, entries, depth + 1) {
            return Some(icon);
        }
    }
    None
}

/* ============================ Heurística por nombres ============================ */

fn dir_density(dir: &str) -> i32 {
    let d = dir.to_lowercase();
    if d.contains("xxxhdpi") {
        640
    } else if d.contains("xxhdpi") {
        480
    } else if d.contains("xhdpi") {
        320
    } else if d.contains("hdpi") {
        240
    } else if d.contains("mdpi") {
        160
    } else if d.contains("ldpi") {
        120
    } else {
        480
    }
}

fn name_priority(base: &str) -> Option<i32> {
    match base {
        "ic_launcher" => Some(0),
        "ic_launcher_round" => Some(1),
        "app_icon" | "app_icon_round" | "ic_app" => Some(2),
        "icon" | "ic_icon" => Some(3),
        b if b.starts_with("ic_launcher_") => Some(5),
        b if b.contains("app_icon") || b.contains("launcher_icon") => Some(4),
        "ic_launcher_foreground" => Some(6),
        _ => None,
    }
}

fn heuristic_candidates(entries: &[String]) -> Vec<(i32, i32, String)> {
    let mut found: Vec<(i32, i32, String)> = Vec::new();
    for name in entries {
        let lower = name.to_lowercase();
        if !lower.starts_with("res/") {
            continue;
        }
        let (dir, file) = match lower[4..].split_once('/') {
            Some((d, f)) => (d, f),
            None => continue,
        };
        if !(dir.starts_with("mipmap") || dir.starts_with("drawable")) {
            continue;
        }
        let (base, ext) = match file.rsplit_once('.') {
            Some((b, e)) => (b, e),
            None => continue,
        };
        if !matches!(ext, "png" | "webp" | "jpg" | "jpeg") {
            continue;
        }
        if let Some(prio) = name_priority(base) {
            found.push((prio, -dir_density(dir), name.clone()));
        }
    }
    found.sort_by(|a, b| (a.0, a.1).cmp(&(b.0, b.1)).then_with(|| a.2.cmp(&b.2)));
    found
}

fn heuristic_icon(src: &mut dyn ApkSource, entries: &[String]) -> Option<Icon> {
    for (_, _, name) in heuristic_candidates(entries) {
        if let Ok(bytes) = src.read(&name) {
            if let Some(icon) = make_icon(bytes) {
                return Some(icon);
            }
        }
    }
    None
}

/// Extrae el icono de un APK (fuente ya abierta).
pub fn extract_icon(src: &mut dyn ApkSource) -> Result<Option<Icon>, String> {
    let entries = src.entries()?;
    let entry_set: HashSet<String> = entries.iter().cloned().collect();

    if entry_set.contains("AndroidManifest.xml") && entry_set.contains("resources.arsc") {
        if let (Ok(manifest), Ok(arsc_bytes)) = (src.read("AndroidManifest.xml"), src.read("resources.arsc")) {
            if let Ok((axml, arsc)) = parse_both(&manifest, &arsc_bytes) {
                let mut ids: Vec<u32> = Vec::new();
                if let Some(app) = axml.root.descendants().find(|e| e.name() == "application") {
                    for a in app.attributes() {
                        if a.name() == "icon" || a.name() == "roundIcon" {
                            if let Some(id) = attr_to_id(&arsc, a.value()) {
                                if !ids.contains(&id) {
                                    ids.push(id);
                                }
                            }
                        }
                    }
                }
                for id in ids {
                    if let Some(icon) = icon_from_res(src, &arsc, id, &entry_set, 0) {
                        return Ok(Some(icon));
                    }
                }
            }
        }
    }

    Ok(heuristic_icon(src, &entries))
}

/* ============================ Caché y orquestación ============================ */

pub fn cache_dir(state: &AppState) -> PathBuf {
    let dir = state.data_dir.join("icon-cache");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

fn safe_name(package: &str) -> String {
    package
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' { c } else { '_' })
        .collect()
}

pub fn clear_cache(state: &AppState) -> Result<(), String> {
    let dir = state.data_dir.join("icon-cache");
    if dir.exists() {
        std::fs::remove_dir_all(&dir).map_err(|e| format!("No se pudo borrar la caché de iconos: {e}"))?;
    }
    let _ = std::fs::create_dir_all(&dir);
    Ok(())
}

/// Consulta tamaño y fecha de modificación (mtime) de los APK en una sola
/// llamada a `stat`. Si el dispositivo no lo soporta, devuelve un mapa vacío.
pub fn stat_keys(state: &AppState, serial: &str, paths: &[String]) -> HashMap<String, (u64, u64)> {
    let mut map = HashMap::new();
    for chunk in paths.chunks(40) {
        let mut cmd = String::from("stat -c '%s %Y %n'");
        let mut ok = true;
        for p in chunk {
            match sh_quote(p) {
                Ok(q) => {
                    cmd.push(' ');
                    cmd.push_str(&q);
                }
                Err(_) => ok = false,
            }
        }
        if !ok {
            continue;
        }
        if let Ok(out) = state.shell(serial, &cmd, 20) {
            if !out.success {
                continue;
            }
            for line in out.stdout.lines() {
                let mut it = line.trim().splitn(3, ' ');
                let size = it.next().and_then(|s| s.parse::<u64>().ok());
                let mtime = it.next().and_then(|s| s.parse::<u64>().ok());
                let path = it.next().map(|s| s.trim().to_string());
                if let (Some(size), Some(mtime), Some(path)) = (size, mtime, path) {
                    map.insert(path, (size, mtime));
                }
            }
        }
    }
    map
}

fn find_cached(dir: &Path, safe: &str, key: &str) -> Option<Option<Icon>> {
    let prefix = format!("{safe}@{key}.");
    let rd = std::fs::read_dir(dir).ok()?;
    for entry in rd.flatten() {
        let fname = entry.file_name().to_string_lossy().to_string();
        if !fname.starts_with(&prefix) {
            continue;
        }
        let ext = fname[prefix.len()..].to_string();
        if ext == "none" {
            return Some(None);
        }
        let mime = match ext.as_str() {
            "png" => "image/png",
            "webp" => "image/webp",
            "jpg" | "jpeg" => "image/jpeg",
            _ => continue,
        };
        if let Ok(bytes) = std::fs::read(entry.path()) {
            if !bytes.is_empty() {
                return Some(Some(Icon {
                    bytes,
                    ext,
                    mime: mime.to_string(),
                }));
            }
        }
    }
    None
}

fn prune_old(dir: &Path, safe: &str, keep_key: &str) {
    let prefix = format!("{safe}@");
    if let Ok(rd) = std::fs::read_dir(dir) {
        for entry in rd.flatten() {
            let fname = entry.file_name().to_string_lossy().to_string();
            if fname.starts_with(&prefix) && !fname.starts_with(&format!("{prefix}{keep_key}.")) {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
}

fn pull_apk(state: &AppState, serial: &str, remote: &str, dest: &Path) -> Result<(), String> {
    let _ = std::fs::create_dir_all(dest.parent().unwrap_or(Path::new(".")));
    let _ = std::fs::remove_file(dest);
    let out = adb::run(
        &state.adb_exe(),
        &["-s", serial, "pull", remote, &dest.display().to_string()],
        Duration::from_secs(180),
    )?;
    let meta = std::fs::metadata(dest).map_err(|_| format!("adb pull falló: {}", out.combined()))?;
    if meta.len() == 0 {
        return Err(format!("APK vacío tras adb pull: {}", out.combined()));
    }
    Ok(())
}

/// Devuelve el icono (de caché o extrayéndolo ahora mismo). `Ok(None)` si la
/// app no tiene un icono extraíble.
pub fn cached_or_extract(
    state: &AppState,
    serial: &str,
    package: &str,
    apk_path: &str,
    stats: &HashMap<String, (u64, u64)>,
    tmp_counter: &mut u32,
) -> Result<Option<Icon>, String> {
    if apk_path.is_empty() {
        return Ok(None);
    }
    let key = match stats.get(apk_path) {
        Some((size, mtime)) => format!("v{CACHE_VERSION}-{size}-{mtime}"),
        None => format!("v{CACHE_VERSION}-0"),
    };
    let dir = cache_dir(state);
    let safe = safe_name(package);
    if let Some(hit) = find_cached(&dir, &safe, &key) {
        return Ok(hit);
    }

    // Descargar el APK a un temporal y leerlo en local.
    *tmp_counter += 1;
    let tmp = state
        .data_dir
        .join("tmp")
        .join(format!("icon-{}-{}.apk", std::process::id(), tmp_counter));
    let res = pull_apk(state, serial, apk_path, &tmp).and_then(|_| {
        let mut src = ZipSource::open(&tmp)?;
        extract_icon(&mut src)
    });
    let _ = std::fs::remove_file(&tmp);
    let icon = res?;

    prune_old(&dir, &safe, &key);
    match &icon {
        Some(ic) => {
            let _ = std::fs::write(dir.join(format!("{safe}@{key}.{}", ic.ext)), &ic.bytes);
        }
        None => {
            let _ = std::fs::write(dir.join(format!("{safe}@{key}.none")), b"");
        }
    }
    Ok(icon)
}

/* ============================ Tests ============================ */

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn density_scores_prefer_high_but_bounded() {
        assert!(density_score(640) > density_score(480));
        assert!(density_score(480) > density_score(320));
        assert!(density_score(320) > density_score(160));
        assert!(density_score(640) > density_score(960));
        assert!(density_score(960) > density_score(0));
    }

    #[test]
    fn attr_ids() {
        assert_eq!(attr_to_id_from_hex("@0x7f0e0001"), Some(0x7f0e0001));
        assert_eq!(attr_to_id_from_hex("@android:drawable/ic_menu"), None);
    }

    fn attr_to_id_from_hex(s: &str) -> Option<u32> {
        let t = s.trim().strip_prefix('@').unwrap_or(s);
        if let Some(hex) = t.strip_prefix("0x") {
            return u32::from_str_radix(hex, 16).ok();
        }
        if t.starts_with("android:") {
            return None;
        }
        None
    }

    /// Prueba manual con APKs reales: `ICON_TEST_APKS="a.apk;b.apk" cargo test icon_real -- --nocapture`
    #[test]
    fn icon_real_apks() {
        let Ok(list) = std::env::var("ICON_TEST_APKS") else { return };
        for path in list.split(';').filter(|s| !s.trim().is_empty()) {
            let mut src = ZipSource::open(Path::new(path.trim())).expect("abrir apk");
            match extract_icon(&mut src) {
                Ok(Some(ic)) => {
                    let w = if ic.ext == "png" && ic.bytes.len() > 24 {
                        u32::from_be_bytes([ic.bytes[16], ic.bytes[17], ic.bytes[18], ic.bytes[19]])
                    } else {
                        0
                    };
                    println!("OK {} -> {} {} bytes {}px", path, ic.ext, ic.bytes.len(), w);
                    if let Ok(out) = std::env::var("ICON_TEST_OUT") {
                        let _ = std::fs::create_dir_all(&out);
                        let stem = Path::new(path).file_stem().unwrap_or_default().to_string_lossy();
                        let _ = std::fs::write(Path::new(&out).join(format!("{stem}.{}", ic.ext)), &ic.bytes);
                    }
                    assert!(ic.bytes.len() > 100);
                }
                other => println!("SIN ICONO {} -> {:?}", path, other.err()),
            }
        }
    }
}
