import { copyTextToClipboard } from '@scriptor/portal'
import { copyTextToClipboard as nativeCopyTextToClipboard } from '../bridge/commands'
import { isNativeBridgeAvailable } from '../bridge/platform'

/** Copy plain text via web clipboard or Tauri native command. */
export async function writeClipboardText(text: string): Promise<void> {
  await copyTextToClipboard(text, isNativeBridgeAvailable() ? nativeCopyTextToClipboard : undefined)
}
