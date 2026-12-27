# ADB Debloater

[![Release](https://img.shields.io/github/v/release/cristiaaandiaz/Adb-app-unistaller?label=release)](https://github.com/cristiaaandiaz/Adb-app-unistaller/releases/latest)
[![Descargas](https://img.shields.io/github/downloads/cristiaaandiaz/Adb-app-unistaller/total)](https://github.com/cristiaaandiaz/Adb-app-unistaller/releases)
[![CI](https://github.com/cristiaaandiaz/Adb-app-unistaller/actions/workflows/ci.yml/badge.svg)](https://github.com/cristiaaandiaz/Adb-app-unistaller/actions/workflows/ci.yml)
![Plataforma](https://img.shields.io/badge/Windows-10%2F11%20x64-0078D6)

Aplicación de escritorio (Tauri 2: Rust + HTML/CSS/JS) para **desinstalar o desactivar bloatware de cualquier Android vía ADB**, sin root, con cobertura por marca y cien por ciento reversible.

![icono](src-tauri/app-icon.png)

## Capturas

| Inventario con clasificación e iconos reales | Historial reversible |
| --- | --- |
| ![Inventario de apps clasificadas](screenshots/01-dispositivos.png) | ![Historial de acciones](screenshots/02-historial.png) |

| Ajustes y catálogo de bloatware |
| --- |
| ![Ajustes](screenshots/03-ajustes.png) |

## Descargar

Descarga el instalador desde **[Releases](https://github.com/cristiaaandiaz/Adb-app-unistaller/releases/latest)**:

- **`ADB-Debloater_0.3.0_x64-setup.exe`** (Windows 10/11 x64, instalación por usuario, sin administrador).
- El instalador no está firmado con certificado de código: si SmartScreen avisa, pulsa *Más información → Ejecutar de todas formas*.
- SHA-256 del instalador v0.3.0: `214f363efe710f1d358366aa1abca536bc7101c3a70749b4fcc4517a29532c1d`

### Novedades de v0.3.0

- **Catálogo de bloatware actualizable sin nueva versión**: copia un `bloatware.json` actualizado en la carpeta de datos de la app (Ajustes → «Abrir carpeta de datos») y se usará en el próximo análisis. Ajustes muestra el catálogo activo y permite volver al incluido con un clic.
- Cobertura de tests del motor (clasificación, acciones y parseo de ADB/dispositivo) ejecutados en CI.
- Frontend reorganizado en módulos ES y CI/CD con GitHub Actions (tests, build del instalador y release en tag).

### Novedades de v0.2.0

- **Iconos reales de las apps**: se leen del propio APK en el teléfono (manifiesto, tabla de recursos e icono, incluidas capas adaptativas) y se guardan en caché. Si una app solo tiene un icono vectorial puro o no tiene icono extraíble, se muestra su inicial.
- **Corregido** el inventario en Android 11+ con apps de usuario instaladas en `/data/app/~~…==/…`: antes su nombre de paquete y ruta se leían mal.
- Nuevas apps de usuario y filtros bajo demanda: los iconos se cargan de forma progresiva solo para lo que estás viendo.

## Qué hace

- **Conexión universal por ADB** (USB o inalámbrico en Android 11+). Incluye su propio `adb` (platform-tools 37) para no depender del que tengas instalado.
- **Inventario de apps** del usuario actual, con estado (activa/desactivada), si está en segundo plano (`dumpsys activity services`), ruta del APK y si es app de sistema o de usuario.
- **Iconos de las apps** extraídos del propio APK (incluidos iconos adaptativos y recursos con nombres ofuscados), con caché en disco y carga progresiva.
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

Tests del motor (clasificación, acciones, parsing de adb/dispositivo):

```powershell
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

### CI / CD

- **CI** (`.github/workflows/ci.yml`): en cada push/PR a `main` ejecuta los tests del
  motor y compila el instalador NSIS en Windows, subiendo el `.exe` como artefacto.
- **Release** (`.github/workflows/release.yml`): al empujar un tag `v*` compila el
  instalador y crea una release de GitHub en borrador con el binario adjunto
  (usa el `GITHUB_TOKEN` del repo; no requiere configuración extra).

## Estructura

```
src/                         Frontend estático (ES modules)
  index.html                 Página única
  styles.css                 Estilos
  js/
    app.js                   Punto de entrada (navegación e init)
    state.js                 Estado global compartido
    dom.js                   Selectores, toasts y modales
    constants.js             Niveles, marcas y guías por marca
    tauri.js                 Acceso a la API de Tauri
    devices.js               adb, detección de dispositivos y vista de conexión
    inventory.js             Inventario, filtros y selección
    actions.js               Planes, confirmación y ejecución
    history.js               Historial y restauración
    icons.js                 Carga progresiva de iconos desde los APK
    settings.js              Ventana de ajustes
src-tauri/
  src/
    lib.rs                   Comandos Tauri (list_devices, get_inventory, run_actions, ...)
    adb.rs                   Ejecución de procesos adb y parseo de `adb devices -l`
    device.rs                Info del dispositivo (getprop), marca normalizada, usuarios
    packages.rs              Inventario (`pm list packages -f -U`), paquetes en segundo plano
    classifier.rs            Catálogo + lista crítica + heurísticas
    actions.rs               uninstall/disable/enable/restore con salvaguardas
    history.rs               Historial JSON en la carpeta de datos de la app
    icons.rs                 Extracción y caché de iconos desde los APK (AXML/ARSC + zip)
    state.rs                 Rutas de recursos/datos, adb empaquetado, ajustes
  resources/
    bloatware.json           Catálogo curado de paquetes
    adb/                     adb.exe + AdbWinApi.dll + AdbWinUsbApi.dll (platform-tools)
  tauri.conf.json            Configuración Tauri (recursos, instalador NSIS, iconos)
```

Los datos de usuario (historial y ajustes) y la caché de iconos se guardan en `%APPDATA%\com.dange.adbdebloater` (se pueden abrir o vaciar desde Ajustes).

## Añadir entradas al catálogo

### Catálogo personalizado sin recompilar

El catálogo activo puede sustituirse sin esperar una nueva versión: copia un
`bloatware.json` actualizado en la **carpeta de datos de la app**
(`%APPDATA%\com.dange.adbdebloater`, accesible desde Ajustes → «Abrir carpeta de
datos»). La app lo usará en el próximo análisis (Ajustes → «Catálogo de
bloatware» muestra el origen activo y permite volver al incluido). Las entradas
inválidas se descartan sin romper la app, y los componentes críticos siguen
protegidos siempre, pase lo que pase en el catálogo.

### Entradas del catálogo incluido

Edita `src-tauri/resources/bloatware.json`:

```json
{ "package": "com.marca.app", "brands": ["marca"], "name": "Nombre visible", "category": "Categoría", "level": "removable", "note": "Descripción corta." }
```

- `match`: `exact` (por defecto), `prefix` o `regex`.
- `brands`: vacío u omitido = cualquier marca; si se indica, solo aplica a esas claves de marca.
- `level`: `removable` | `warning` | `disable_only` | `protected`.

## Aviso

Usa la app bajo tu responsabilidad. Aunque las acciones son reversibles y los componentes críticos están protegidos, desinstalar apps del sistema puede afectar funciones concretas de tu modelo.
