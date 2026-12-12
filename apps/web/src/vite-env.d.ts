/// <reference types="vite/client" />

declare const __NEXORA_DEMO__: boolean;

interface ImportMetaEnv {
  readonly VITE_NEXORA_API_ORIGIN?: string;
  readonly VITE_NEXORA_REALTIME_ORIGIN?: string;
}
