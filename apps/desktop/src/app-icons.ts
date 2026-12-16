/** Native app artwork shared by shell windows and notifications. */
import { join } from 'node:path'
import { app } from 'electron'

/** @returns The multi-size Windows taskbar and window icon. */
export function windowsApplicationIconPath(): string {
  return app.isPackaged ? join(process.resourcesPath, 'app.ico') : join(app.getAppPath(), 'resources', 'icon-windows.ico')
}

/**
 * @param platform - Platform whose artwork is being presented.
 * @returns The application graphic for About and Windows notifications.
 */
export function applicationIconPngPath(platform: string = process.platform): string {
  return app.isPackaged ? join(process.resourcesPath, 'icon.png')
    : join(app.getAppPath(), 'resources', platform === 'darwin' ? 'icon-macos.png' : 'icon-windows.png')
}
