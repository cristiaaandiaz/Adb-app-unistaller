// Constantes de la UI: niveles, estadísticas, marcas y guías de depuración USB.

export const LEVELS = {
  removable: { icon: '🟢', label: 'Removible' },
  warning: { icon: '🟡', label: 'Precaución' },
  disable_only: { icon: '🟠', label: 'Solo desactivar' },
  unknown: { icon: '⚪', label: 'Sin catalogar' },
  user: { icon: '🔵', label: 'Usuario' },
  protected: { icon: '⛔', label: 'Protegida' },
};

export const STAT_DEFS = [
  { key: 'recommended', label: 'Recomendadas', icon: '✨', match: (p) => ['removable', 'warning', 'disable_only'].includes(p.level) },
  { key: 'removable', label: 'Removibles', icon: '🟢', match: (p) => p.level === 'removable' },
  { key: 'warning', label: 'Precaución', icon: '🟡', match: (p) => p.level === 'warning' },
  { key: 'disable_only', label: 'Solo desactivar', icon: '🟠', match: (p) => p.level === 'disable_only' },
  { key: 'unknown', label: 'Sin catalogar', icon: '⚪', match: (p) => p.level === 'unknown' },
  { key: 'user', label: 'Usuario', icon: '🔵', match: (p) => p.level === 'user' },
  { key: 'protected', label: 'Protegidas', icon: '⛔', match: (p) => p.level === 'protected' },
  { key: 'all', label: 'Todas', icon: '📦', match: () => true },
];

export const BRAND_LABELS = {
  samsung: 'Samsung', xiaomi: 'Xiaomi / Redmi / POCO', google: 'Google Pixel', motorola: 'Motorola',
  huawei: 'Huawei', honor: 'Honor', oneplus: 'OnePlus', oppo: 'OPPO', realme: 'realme', vivo: 'vivo / iQOO',
  nokia: 'Nokia', lg: 'LG', sony: 'Sony', zte: 'ZTE', tcl: 'TCL / Alcatel', asus: 'ASUS', lenovo: 'Lenovo',
  tecno: 'Tecno', infinix: 'Infinix', itel: 'itel', wiko: 'Wiko', nothing: 'Nothing', fairphone: 'Fairphone',
  amazon: 'Amazon', meizu: 'Meizu', generic: 'Genérico',
};

export const GUIDE_LIST = [
  ['generic', 'Genérico / cualquier Android'],
  ['samsung', 'Samsung (One UI)'],
  ['xiaomi', 'Xiaomi / Redmi / POCO (MIUI / HyperOS)'],
  ['huawei', 'Huawei (EMUI)'],
  ['honor', 'Honor (MagicOS)'],
  ['motorola', 'Motorola (My UX)'],
  ['oppo', 'OPPO / Realme / OnePlus (ColorOS / OxygenOS)'],
  ['vivo', 'vivo / iQOO (Funtouch OS / OriginOS)'],
  ['google', 'Google Pixel'],
  ['sony', 'Sony Xperia'],
];

export const GUIDES = {
  generic: {
    steps: [
      'Ajustes → Acerca del teléfono.',
      'Pulsa 7 veces «Número de compilación» hasta que diga «Ya eres desarrollador».',
      'Ajustes → Sistema (o Ajustes adicionales) → Opciones de desarrollador.',
      'Activa «Depuración USB».',
      'Conecta el cable al PC y, cuando aparezca «¿Permitir depuración USB?», marca «Siempre permitir» y pulsa Permitir.',
    ],
    note: '',
  },
  samsung: {
    steps: [
      'Ajustes → Acerca del teléfono → Información del software.',
      'Pulsa 7 veces «Número de compilación» (te pedirá el PIN o patrón).',
      'Ajustes → Opciones de desarrollador → activa «Depuración USB».',
      'Conecta el cable y acepta «¿Permitir depuración USB?» (marca «Siempre permitir»).',
    ],
    note: 'Si el teléfono es de empresa o tiene Knox activo, algunas apps estarán bloqueadas por política: solo podrás desactivarlas.',
  },
  xiaomi: {
    steps: [
      'Ajustes → Sobre el teléfono → pulsa 7 veces «Versión de MIUI / HyperOS».',
      'Ajustes → Ajustes adicionales → Opciones de desarrollador.',
      'Activa «Depuración USB» y también «Depuración USB (Ajustes de seguridad)» (pide cuenta Mi e internet).',
      'Conecta el cable y acepta el aviso de depuración USB.',
    ],
    note: 'Sin «Depuración USB (Ajustes de seguridad)» MIUI/HyperOS bloquea la desinstalación de apps del sistema por ADB. Para quitar anuncios, desinstala MSA, Anuncios del sistema MIUI y Carrusel de fondos.',
  },
  huawei: {
    steps: [
      'Ajustes → Acerca del teléfono → pulsa 7 veces «Número de compilación».',
      'Ajustes → Sistema y actualizaciones → Opciones de desarrollador → activa «Depuración USB».',
      'Conecta el cable y acepta «¿Permitir depuración USB?».',
    ],
    note: 'En equipos sin servicios de Google no desinstales HMS (Huawei Mobile Services): muchas apps dependen de él. La app lo marca como protegido.',
  },
  honor: {
    steps: [
      'Ajustes → Acerca del teléfono → pulsa 7 veces «Número de compilación».',
      'Ajustes → Sistema y actualizaciones → Opciones de desarrollador → activa «Depuración USB».',
      'Conecta el cable y acepta «¿Permitir depuración USB?».',
    ],
    note: '',
  },
  motorola: {
    steps: [
      'Ajustes → Acerca del teléfono → pulsa 7 veces «Número de compilación».',
      'Ajustes → Sistema → Opciones de desarrollador → activa «Depuración USB».',
      'Conecta el cable, elige «Transferir archivos» si lo pide, y acepta «¿Permitir depuración USB?».',
    ],
    note: '',
  },
  oppo: {
    steps: [
      'Ajustes → Acerca del dispositivo → Versión (o «Número de compilación») → pulsa 7 veces.',
      'Ajustes → Sistema (o Ajustes adicionales) → Opciones de desarrollador → activa «Depuración USB».',
      'Conecta el cable y acepta «¿Permitir depuración USB?».',
    ],
    note: '',
  },
  vivo: {
    steps: [
      'Ajustes → Información del teléfono → Versión de software → pulsa 7 veces.',
      'Ajustes → Sistema → Opciones de desarrollador → activa «Depuración USB».',
      'Conecta el cable y acepta «¿Permitir depuración USB?».',
    ],
    note: '',
  },
  google: {
    steps: [
      'Ajustes → Acerca del teléfono → pulsa 7 veces «Número de compilación».',
      'Ajustes → Sistema → Opciones de desarrollador → activa «Depuración USB».',
      'Conecta el cable y acepta «¿Permitir depuración USB?».',
    ],
    note: '',
  },
  sony: {
    steps: [
      'Ajustes → Acerca del teléfono → pulsa 7 veces «Número de compilación».',
      'Ajustes → Sistema → Opciones de desarrollador → activa «Depuración USB».',
      'Conecta el cable y acepta «¿Permitir depuración USB?».',
    ],
    note: '',
  },
};

export function guideKeyFor(brandKey) {
  if (['samsung', 'xiaomi', 'huawei', 'honor', 'motorola', 'vivo', 'google', 'sony'].includes(brandKey)) return brandKey;
  if (['oppo', 'realme', 'oneplus'].includes(brandKey)) return 'oppo';
  return 'generic';
}
