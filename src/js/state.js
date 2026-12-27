// Estado global compartido por toda la UI.
export const state = {
  view: 'device',
  devices: [],
  activeSerial: null,
  info: null,
  packages: [],
  dbInfo: null,
  adb: null,
  filter: { level: 'recommended', search: '', category: '', runningOnly: false },
  selected: new Set(),
  /** package -> data URL del icono (o null si no se pudo obtener) */
  icons: new Map(),
  /** paquetes cuyo icono aún se está extrayendo */
  iconsPending: new Set(),
  busy: false,
  history: [],
  devicesJson: '',
  modalClosable: true,
  progress: null,
};
