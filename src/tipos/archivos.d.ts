// El selector para guardar un archivo (File System Access). Lo tienen Chrome y Edge; Firefox no,
// así que se pregunta antes de usarlo.

interface OpcionesGuardarArchivo {
  suggestedName?: string;
  types?: { description?: string; accept: Record<string, string[]> }[];
}

interface Window {
  showSaveFilePicker?(opciones?: OpcionesGuardarArchivo): Promise<FileSystemFileHandle>;
}
