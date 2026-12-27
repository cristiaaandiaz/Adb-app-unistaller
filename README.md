# ADB Debloater

Aplicación de escritorio (Tauri 2: Rust + HTML/CSS/JS) para **desinstalar o desactivar bloatware de cualquier Android vía ADB**, sin root, con cobertura por marca y cien por ciento reversible.

![icono](src-tauri/app-icon.png)

## Qué hace

- **Conexión universal por ADB** (USB o inalámbrico en Android 11+). Incluye su propio `adb` (platform-tools 37) para no depender del que tengas instalado.
- **Inventario de apps** del usuario actual, con estado (activa/desactivada), si está en segundo plano (`dumpsys activity services`), ruta del APK y si es app de sistema o de usuario.
- **Clasificación automática** de cada app:
  - 🟢 **Removible** — bloatware conocido, seguro de desinstalar.
  - 🟡 **Precaución** — se puede quitar, pero puede perder funciones que uses.
  - 🟠 **Solo desactivar** — mejor desactivar (`pm disable-user`) que desinstalar (p. ej. Knox).
  - ⚪ **Sin catalogar** — app de sistema que no está en el catálogo; se puede gestionar a mano.
  - 🔵 **Usuario** — app instalada por ti, no es bloatware.
  - ⛔ **Protegida** — componentes críticos que nunca se pueden seleccionar.
- **Catálogo curado** (`src-tauri/resources/bloatware.json`, 266 entradas) con soporte para:
  `samsung`, `xiaomi` (Redmi/POCO/MIUI/HyperOS), `huawei`, `honor`, `motorola`, `oppo`, `realme`, `oneplus`, `vivo`, `sony`, `google` y apps preinstaladas globales (Google, Facebook/Meta, Amazon, Microsoft, operadores, juegos…). El catálogo admite coincidencias exactas, por prefijo y por expresión regular.
- **Acciones sin root**:
  - Desinstalar para el usuario actual: `pm uninstall --user <id> <paquete>`
  - Desactivar: `pm disable-user --user <id> <paquete>`
  - Deshacer: `cmd package install-existing --user <id> <paquete>` / `pm enable --user <id> <paquete>`
- **Seguridad**: lista fija de componentes críticos (SystemUI, Ajustes, teléfono, Play services, launchers…), confirmación explícita para apps con advertencia o sin catalogar, y validación de todo en el backend (no solo en la interfaz).
- **Historial persistente** para restaurar lo desinstalado/desactivado con un clic mientras el dispositivo esté conectado y analizado.
- **Guías paso a paso** para activar la depuración USB en cada marca (incluida la opción «Depuración USB (ajustes de seguridad)» de MIUI/HyperOS).

## Limitación importante

Sin root **no se puede borrar físicamente el APK de la partición de sistema**. «Desinstalar» aquí significa `pm uninstall --user <id>`: la app desaparece para el usuario actual (libera almacenamiento de datos, RAM y lanzador) y puede restaurarse. Si el dispositivo rechaza la desinstalación (políticas de empresa, Knox…), la app lo indica y sugiere desactivarla.

## Desarrollo

Requisitos: Node 18+, Rust (stable, MSVC en Windows), WebView2 (viene con Windows 10/11), NSIS (lo descarga Tauri automáticamente al empaquetar).

```powershell
npm install            # instala @tauri-apps/cli
npm run dev            # lanza la app en modo desarrollo
npm run tauri build    # genera el instalador NSIS y el .exe en src-tauri/target/release
```

Tests del motor de clasificación:

```powershell
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

## Estructura

```
src/                         Frontend estático (index.html, styles.css, app.js)
src-tauri/
  src/
    lib.rs                   Comandos Tauri (list_devices, get_inventory, run_actions, ...)
    adb.rs                   Ejecución de procesos adb y parseo de `adb devices -l`
    device.rs                Info del dispositivo (getprop), marca normalizada, usuarios
    packages.rs              Inventario (`pm list packages -f -U`), paquetes en segundo plano
    classifier.rs            Catálogo + lista crítica + heurísticas
    actions.rs               uninstall/disable/enable/restore con salvaguardas
    history.rs               Historial JSON en la carpeta de datos de la app
    state.rs                 Rutas de recursos/datos, adb empaquetado, ajustes
  resources/
    bloatware.json           Catálogo curado de paquetes
    adb/                     adb.exe + AdbWinApi.dll + AdbWinUsbApi.dll (platform-tools)
  tauri.conf.json            Configuración Tauri (recursos, instalador NSIS, iconos)
```

Los datos de usuario (historial y ajustes) se guardan en `%APPDATA%\com.dange.adbdebloater` (se pueden abrir desde Ajustes → «Abrir carpeta de datos»).

## Añadir entradas al catálogo

Edita `src-tauri/resources/bloatware.json`:

```json
{ "package": "com.marca.app", "brands": ["marca"], "name": "Nombre visible", "category": "Categoría", "level": "removable", "note": "Descripción corta." }
```

- `match`: `exact` (por defecto), `prefix` o `regex`.
- `brands`: vacío u omitido = cualquier marca; si se indica, solo aplica a esas claves de marca.
- `level`: `removable` | `warning` | `disable_only` | `protected`.

## Aviso

Usa la app bajo tu responsabilidad. Aunque las acciones son reversibles y los componentes críticos están protegidos, desinstalar apps del sistema puede afectar funciones concretas de tu modelo.
