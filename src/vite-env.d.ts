/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the optional OMR service used to scan sheet music (see omr-service/README.md). */
  readonly VITE_OMR_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
