export async function copyTextToClipboard(text: string, nativeCopy?: (text: string) => Promise<void>): Promise<void> {
  try {
    // Embedded browsers may deny access when the property itself is read.
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
    if (clipboard?.writeText) {
      await clipboard.writeText(text)
      return
    }
  } catch (error) {
    if (!nativeCopy) throw error
  }
  if (nativeCopy) return nativeCopy(text)
  throw new Error('Clipboard API is unavailable')
}
