/// <reference types="vite/client" />

interface ElectronAPI {
    getAppPath: () => Promise<string>;
    onToggleWebviewDevTools: (callback: () => void) => void;
    // Port configuration APIs
    restartBackend: () => Promise<{ success: boolean; error?: string }>;
    getPorts: () => Promise<{ apiPort: number; proxyPort: number }>;
    savePorts: (ports: { apiPort: number; proxyPort: number }) => Promise<boolean>;
    updateCSPHeaders: (apiPort: number, proxyPort: number) => Promise<void>;
    reloadMainWindow: () => Promise<void>;
}

declare global {
    interface Window {
        electronAPI: ElectronAPI;
    }
}

export { };
